# 管理后台直播统计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台新增「统计」页，按去重身份统计直播间 UV，支持按日期区间查看累计 UV，并永久保留每轮正式直播的观看、弹幕、收入和时长记录。

**Architecture:** 新建 `server/src/liveStats.js`，把日期 UV、进行中场次和历史场次写入 `data/liveStats.json`。观看页 WebSocket、正式开停播、弹幕发送和扣款成功分别写入这份统计。已登录管理员通过 `GET /api/admin/stats` 查询。后台新增统计标签页展示区间 UV、进行中场次和历史场次。现有用户页和直播间查询页不改口径。

**Tech Stack:** 现有 Node 直播服务、`readJson`/`writeJsonAtomic`、`zonedParts`、管理页 TypeScript、`node:test`。

## Global Constraints

- 只统计正式直播间：立即开播、排期开播、临时开播。角色卡直播测试不计入。
- 虚拟在线人数不计入 UV，也不写入场次观看人数。
- UV 身份：已登录按 Funloom 玩家 ID，未登录按 IP。IP 识别规则与现有观众在线去重相同。
- 同一身份在同一统计范围内重复进出只算 1。
- 观众进入观看页并连上直播间后计入当天 UV，无论当时是否正在直播。若当时正在正式直播，同时计入本场 UV。开播时已经连着的观众，在开播时计入本场 UV。
- 日期按直播排期时区切日，默认 `Asia/Shanghai`。跨夜观看分别记入两天。
- 日期区间含开始日和结束日。区间天数按含首尾的自然日计算；开始和结束是同一天时，天数为 1。
- 日期区间累计 UV：把区间内各天出现过的身份合并去重。同一人多天来看，整段区间仍只算 1。
- 每轮记录全部保留，不自动删除，也不再受现有查询页 20 场上限影响。
- 总收入只统计本场实际扣款成功的付费弹幕和礼物。退回或失败的弹幕不计入收入。
- 弹幕数量统计本场成功发出的观众评论，含普通弹幕和蓝、绿、黄、红付费弹幕。之后被退回的弹幕不回减数量。
- 「直播间设置 → 查询」里现有会话信息和最近场次保持不变。
- 统计文件放在 `data/liveStats.json`。该目录不进 git。
- `GET /api/admin/stats?from=YYYY-MM-DD&to=YYYY-MM-DD` 需要有效管理后台会话。未登录返回 401。`from`、`to` 缺省时都按排期时区的当天。日期格式必须是 `YYYY-MM-DD`。`to` 早于 `from` 时返回 400。
- 管理接口只返回人数和汇总，不返回身份列表。
- 用户未要求时不提交 git。

---

### Task 1: 直播统计存储

**Files:**
- Create: `server/src/liveStats.js`
- Test: `server/test/liveStats.test.js`

**Interfaces:**
- Consumes: `readJson(file, fallback)`、`writeJsonAtomic(file, value)` from `server/src/atomicJson.js`；`zonedParts(date, timeZone)` from `server/src/broadcastSchedule.js`；`normalizeIp(value)` from `server/src/hub.js`；`addKk(left, right)`、`kkAmount(value)` from `server/src/kkAmount.js`
- Produces: `visitorKey({ playerId, ip })` 返回 `user:<id>`、`ip:<ip>` 或空字符串。`createLiveStats({ file, now, timeZone })` 返回 `{ recordVisit({ playerId, ip }), beginRound({ sessionId, hostName, roleId }), recordDanmaku(tier), recordIncome(amount), finishRound(), recoverUnfinished(), query({ from, to }) }`。`now` 默认 `() => new Date().toISOString()`。`timeZone` 默认 `() => 'Asia/Shanghai'`。`query()` 成功返回 `{ from, to, days, uv, current, rounds }`。非法日期抛出带 `status: 400` 的错误。

- [ ] **Step 1: Write the failing test**

创建 `server/test/liveStats.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveStats, visitorKey } from '../src/liveStats.js'

function store(now = () => '2026-12-31T04:00:00.000Z') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'live-stats-')), 'liveStats.json')
  return {
    file,
    stats: createLiveStats({ file, now, timeZone: () => 'Asia/Shanghai' }),
  }
}

test('visitor keys prefer player id and fall back to ip', () => {
  assert.equal(visitorKey({ playerId: 'user-1', ip: '203.0.113.8' }), 'user:user-1')
  assert.equal(visitorKey({ playerId: '', ip: '::ffff:203.0.113.8' }), 'ip:203.0.113.8')
  assert.equal(visitorKey({ playerId: '', ip: '' }), '')
})

test('missing stats file is empty and same visitor counts once per day', () => {
  const { stats } = store()
  stats.recordVisit({ playerId: 'user-1', ip: '203.0.113.8' })
  stats.recordVisit({ playerId: 'user-1', ip: '198.51.100.2' })
  stats.recordVisit({ playerId: '', ip: '203.0.113.9' })
  const body = stats.query({ from: '2026-12-31', to: '2026-12-31' })
  assert.equal(body.uv, 2)
  assert.equal(body.days, 1)
  assert.equal(body.current, null)
  assert.deepEqual(body.rounds, [])
})

test('range uv unions visitors across days', () => {
  let stamp = '2026-12-30T16:00:00.000Z'
  const { stats } = store(() => stamp)
  stats.recordVisit({ playerId: 'user-1', ip: '' })
  stamp = '2026-12-31T16:00:00.000Z'
  stats.recordVisit({ playerId: 'user-1', ip: '' })
  stats.recordVisit({ playerId: 'user-2', ip: '' })
  assert.equal(stats.query({ from: '2026-12-31', to: '2026-12-31' }).uv, 1)
  assert.equal(stats.query({ from: '2027-01-01', to: '2027-01-01' }).uv, 2)
  const range = stats.query({ from: '2026-12-31', to: '2027-01-01' })
  assert.equal(range.days, 2)
  assert.equal(range.uv, 2)
})

test('a finished round keeps unique viewers, danmaku, income and duration', () => {
  let stamp = '2026-12-31T04:00:00.000Z'
  const { stats } = store(() => stamp)
  stats.beginRound({ sessionId: 'sess-1', hostName: '主播小晚', roleId: 'role-a' })
  stats.recordVisit({ playerId: 'user-1', ip: '203.0.113.8' })
  stats.recordVisit({ playerId: 'user-1', ip: '203.0.113.8' })
  stats.recordVisit({ playerId: '', ip: '203.0.113.9' })
  stats.recordDanmaku('')
  stats.recordDanmaku('green')
  stats.recordDanmaku('green')
  stats.recordIncome(100)
  stats.recordIncome(20)
  stamp = '2026-12-31T04:02:00.000Z'
  const finished = stats.finishRound()
  assert.equal(finished.uniqueViewers, 2)
  assert.equal(finished.danmakuTotal, 3)
  assert.deepEqual(finished.danmaku, { plain: 1, blue: 0, green: 2, yellow: 0, red: 0 })
  assert.equal(finished.income, 120)
  assert.equal(finished.seconds, 120)
  assert.equal(finished.hostName, '主播小晚')
  const body = stats.query({ from: '2026-12-31', to: '2026-12-31' })
  assert.equal(body.current, null)
  assert.equal(body.rounds.length, 1)
  assert.equal(body.rounds[0].sessionId, 'sess-1')
  assert.equal(JSON.stringify(body).includes('user:user-1'), false)
})

test('rounds are kept after more than 20 lives and survive reload', () => {
  const { file, stats } = store()
  for (let index = 0; index < 21; index += 1) {
    stats.beginRound({ sessionId: `sess-${index}`, hostName: '主播', roleId: 'role-a' })
    stats.finishRound()
  }
  const again = createLiveStats({ file, now: () => '2026-12-31T05:00:00.000Z', timeZone: () => 'Asia/Shanghai' })
  assert.equal(again.query({ from: '2026-12-31', to: '2026-12-31' }).rounds.length, 21)
})

test('unfinished current round is recovered on startup', () => {
  const { file, stats } = store(() => '2026-12-31T04:00:00.000Z')
  stats.beginRound({ sessionId: 'sess-open', hostName: '主播', roleId: 'role-a' })
  stats.recordVisit({ playerId: 'user-1', ip: '' })
  const again = createLiveStats({ file, now: () => '2026-12-31T04:10:00.000Z', timeZone: () => 'Asia/Shanghai' })
  again.recoverUnfinished()
  const body = again.query({ from: '2026-12-31', to: '2026-12-31' })
  assert.equal(body.current, null)
  assert.equal(body.rounds[0].sessionId, 'sess-open')
  assert.equal(body.rounds[0].uniqueViewers, 1)
  assert.equal(body.rounds[0].endedAt, '2026-12-31T04:10:00.000Z')
})

test('invalid date range throws 400', () => {
  const { stats } = store()
  assert.throws(() => stats.query({ from: '2026-13-01', to: '2026-12-31' }), (error) => error.status === 400)
  assert.throws(() => stats.query({ from: '2026-12-31', to: '2026-12-30' }), (error) => error.status === 400)
})

test('corrupt stats file is treated as empty', () => {
  const { file } = store()
  fs.writeFileSync(file, '{bad')
  const stats = createLiveStats({ file, now: () => '2026-12-31T04:00:00.000Z', timeZone: () => 'Asia/Shanghai' })
  assert.equal(stats.query({}).uv, 0)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveStats.test.js`

Expected: FAIL with cannot find module `../src/liveStats.js` or `createLiveStats` is not a function.

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/liveStats.js`：

```javascript
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { zonedParts } from './broadcastSchedule.js'
import { normalizeIp } from './hub.js'
import { addKk, kkAmount } from './kkAmount.js'

const TIERS = ['plain', 'blue', 'green', 'yellow', 'red']
const DAY = /^\d{4}-\d{2}-\d{2}$/

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function emptyDanmaku() {
  return { plain: 0, blue: 0, green: 0, yellow: 0, red: 0 }
}

function emptyData() {
  return { days: {}, rounds: [], current: null }
}

export function visitorKey({ playerId, ip } = {}) {
  const id = String(playerId || '').trim()
  if (id) return `user:${id}`
  const value = normalizeIp(ip)
  return value ? `ip:${value}` : ''
}

function tierKey(tier) {
  return TIERS.includes(tier) ? tier : 'plain'
}

function dayCount(from, to) {
  const start = Date.parse(`${from}T00:00:00Z`)
  const end = Date.parse(`${to}T00:00:00Z`)
  return Math.round((end - start) / 86400000) + 1
}

function presentRound(round, nowIso) {
  if (!round) return null
  const endedAt = round.endedAt || nowIso
  const seconds = Number.isInteger(round.seconds)
    ? round.seconds
    : Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(round.startedAt)) / 1000))
  return {
    startedAt: round.startedAt,
    endedAt: round.endedAt || null,
    seconds,
    sessionId: round.sessionId || '',
    hostName: round.hostName || '',
    roleId: round.roleId || '',
    uniqueViewers: Array.isArray(round.visitors) ? round.visitors.length : (Number(round.uniqueViewers) || 0),
    danmakuTotal: Number(round.danmakuTotal) || 0,
    danmaku: { ...emptyDanmaku(), ...(round.danmaku || {}) },
    income: kkAmount(round.income) ?? 0,
  }
}

function overlaps(round, from, to, timeZone) {
  const start = zonedParts(new Date(round.startedAt), timeZone).date
  const end = zonedParts(new Date(round.endedAt || round.startedAt), timeZone).date
  return start <= to && end >= from
}

export function createLiveStats({ file, now = () => new Date().toISOString(), timeZone = () => 'Asia/Shanghai' } = {}) {
  function zone() {
    return timeZone() || 'Asia/Shanghai'
  }

  function today() {
    return zonedParts(new Date(now()), zone()).date
  }

  function read() {
    const value = file ? readJson(file, emptyData()) : emptyData()
    if (!value || typeof value !== 'object') return emptyData()
    return {
      days: value.days && typeof value.days === 'object' ? value.days : {},
      rounds: Array.isArray(value.rounds) ? value.rounds : [],
      current: value.current && typeof value.current === 'object' ? value.current : null,
    }
  }

  function write(data) {
    if (!file) return
    try {
      writeJsonAtomic(file, data)
    } catch {
      // Keep serving the last successful snapshot if a write fails.
    }
  }

  function addVisitor(list, key) {
    if (!key) return list
    return list.includes(key) ? list : [...list, key]
  }

  return {
    recordVisit(visitor) {
      const key = visitorKey(visitor)
      if (!key) return
      const data = read()
      const day = today()
      const currentDay = Array.isArray(data.days[day]) ? data.days[day] : []
      data.days[day] = addVisitor(currentDay, key)
      if (data.current) {
        const visitors = Array.isArray(data.current.visitors) ? data.current.visitors : []
        data.current.visitors = addVisitor(visitors, key)
      }
      write(data)
    },
    beginRound(meta = {}) {
      const data = read()
      if (data.current) return
      data.current = {
        startedAt: now(),
        endedAt: null,
        seconds: 0,
        sessionId: String(meta.sessionId || ''),
        hostName: String(meta.hostName || ''),
        roleId: String(meta.roleId || ''),
        visitors: [],
        danmakuTotal: 0,
        danmaku: emptyDanmaku(),
        income: 0,
      }
      write(data)
    },
    recordDanmaku(tier) {
      const data = read()
      if (!data.current) return
      const key = tierKey(tier)
      data.current.danmaku = { ...emptyDanmaku(), ...(data.current.danmaku || {}) }
      data.current.danmaku[key] += 1
      data.current.danmakuTotal = (Number(data.current.danmakuTotal) || 0) + 1
      write(data)
    },
    recordIncome(amount) {
      const price = kkAmount(amount)
      if (price === null) return
      const data = read()
      if (!data.current) return
      data.current.income = addKk(kkAmount(data.current.income) ?? 0, price) ?? price
      write(data)
    },
    finishRound() {
      const data = read()
      if (!data.current) return null
      const endedAt = now()
      const record = {
        ...presentRound({ ...data.current, endedAt }, endedAt),
        endedAt,
      }
      data.rounds = [record, ...data.rounds]
      data.current = null
      write(data)
      return record
    },
    recoverUnfinished() {
      if (read().current) this.finishRound()
    },
    query({ from, to } = {}) {
      const start = from || today()
      const end = to || today()
      if (!DAY.test(start) || !DAY.test(end) || Number.isNaN(Date.parse(`${start}T00:00:00Z`)) || Number.isNaN(Date.parse(`${end}T00:00:00Z`))) {
        throw httpError(400, '统计日期不正确')
      }
      if (end < start) throw httpError(400, '统计日期不正确')
      const data = read()
      const seen = new Set()
      for (let day = start; day <= end; ) {
        for (const key of Array.isArray(data.days[day]) ? data.days[day] : []) seen.add(key)
        const next = new Date(`${day}T00:00:00Z`)
        next.setUTCDate(next.getUTCDate() + 1)
        day = next.toISOString().slice(0, 10)
      }
      const stamp = now()
      return {
        from: start,
        to: end,
        days: dayCount(start, end),
        uv: seen.size,
        current: data.current ? presentRound(data.current, stamp) : null,
        rounds: data.rounds.filter((round) => round?.startedAt && round?.endedAt && overlaps(round, start, end, zone())).map((round) => presentRound(round, stamp)),
      }
    },
  }
}
```

`presentRound` 对已结束记录使用已保存的 `uniqueViewers`；对 `current` 使用 `visitors.length`。实现里保持这一区分：`finishRound` 写入的记录不再保存 `visitors`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveStats.test.js`

Expected: PASS

- [ ] **Step 5: Keep the working tree uncommitted**

Do not run `git commit`. Leave the new files unstaged unless the user later asks to commit.

---

### Task 2: 管理统计接口

**Files:**
- Modify: `server/src/http.js:208` 和 `server/src/http.js` 中 `/api/admin/viewers` 处理之后
- Test: `server/test/liveStatsHttp.test.js`

**Interfaces:**
- Consumes: Task 1 的 `createLiveStats().query({ from, to })`
- Produces: `createApp({ ..., liveStats = null })`。`GET /api/admin/stats` 在已登录时返回 `liveStats.query({ from, to })`。未登录 401。非法日期 400，错误文案「统计日期不正确」。

- [ ] **Step 1: Write the failing test**

创建 `server/test/liveStatsHttp.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createLiveStats } from '../src/liveStats.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

test('admin can query live stats by date range', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const liveStats = createLiveStats({
    file: path.join(root, 'data', 'liveStats.json'),
    now: () => '2026-12-31T04:00:00.000Z',
    timeZone: () => 'Asia/Shanghai',
  })
  liveStats.recordVisit({ playerId: 'user-1', ip: '' })
  liveStats.beginRound({ sessionId: 'sess-1', hostName: '主播小晚', roleId: 'role-a' })
  liveStats.recordVisit({ playerId: 'user-1', ip: '' })
  liveStats.recordDanmaku('blue')
  liveStats.recordIncome(30)
  liveStats.finishRound()
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    liveStats,
  })
  const base = await listen(server)
  const denied = await fetch(base + '/api/admin/stats?from=2026-12-31&to=2026-12-31')
  assert.equal(denied.status, 401)
  const { headers } = await adminLogin(base)
  const listed = await fetch(base + '/api/admin/stats?from=2026-12-31&to=2026-12-31', { headers })
  assert.equal(listed.status, 200)
  const body = await listed.json()
  assert.equal(body.uv, 1)
  assert.equal(body.days, 1)
  assert.equal(body.rounds[0].uniqueViewers, 1)
  assert.equal(body.rounds[0].danmaku.blue, 1)
  assert.equal(body.rounds[0].income, 30)
  const bad = await fetch(base + '/api/admin/stats?from=2026-12-31&to=2026-12-30', { headers })
  assert.equal(bad.status, 400)
  assert.equal((await bad.json()).error, '统计日期不正确')
  server.close()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveStatsHttp.test.js`

Expected: FAIL，已登录请求 `/api/admin/stats` 不是 200。

- [ ] **Step 3: Write minimal implementation**

把 `createApp` 参数列表末尾的 `adminLockout = null` 改成 `adminLockout = null, liveStats = null`。

在 `GET /api/admin/viewers/:id` 处理之后加入：

```javascript
      if (liveStats && req.method === 'GET' && url.pathname === '/api/admin/stats') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, liveStats.query({
          from: url.searchParams.get('from') || '',
          to: url.searchParams.get('to') || '',
        }))
      }
```

`query()` 在 `from`/`to` 为空字符串时按当天处理。`createApp` 现有 `catch` 会把 `status: 400` 的错误返回给客户端。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveStatsHttp.test.js server/test/liveStats.test.js`

Expected: PASS

- [ ] **Step 5: Keep the working tree uncommitted**

Do not run `git commit`.

---

### Task 3: 采集观看、场次、弹幕和收入

**Files:**
- Modify: `server/src/hub.js:90`、`server/src/hub.js:217-238`、`server/src/hub.js:323-324`、`server/src/hub.js:431-447`
- Modify: `server/src/index.js:34`、`server/src/index.js:43`、`server/src/index.js:157-165`、`server/src/index.js:201-226`、`server/src/index.js:252`、`server/src/index.js:277-288`
- Test: `server/test/liveStatsCollect.test.js`

**Interfaces:**
- Consumes: Task 1 的 `recordVisit`、`beginRound`、`recordDanmaku`、`recordIncome`、`finishRound`、`recoverUnfinished`；`hub.watchingVisitors()`
- Produces: `attachHub(..., { onWatch, onDanmaku })`。`onWatch({ playerId, ip })` 在 `watch` 和 `hello` 成功进入观看后调用。`onDanmaku(tier)` 在正式直播中评论发送成功后调用，普通弹幕 `tier` 为 `''`。`watchingVisitors()` 返回当前正在观看的 `{ playerId, ip }[]`，同一身份可重复出现，由 `recordVisit` 去重。正式开播时 `beginRound` 后把当时观众全部 `recordVisit`。正式停播时 `finishRound`。`onContribution` 在原有贡献累计之外调用 `recordIncome(entry.amount)`。服务启动时调用 `recoverUnfinished()`。角色测试不接入这些回调。

- [ ] **Step 1: Write the failing test**

创建 `server/test/liveStatsCollect.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'
import { attachHub } from '../src/hub.js'
import { createLiveStats } from '../src/liveStats.js'
import { adminUsersFor } from './adminAuth.js'

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('watch visits, live round stats, danmaku and charged income are collected', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const liveStats = createLiveStats({
    file: path.join(root, 'data', 'liveStats.json'),
    now: () => new Date().toISOString(),
    timeZone: () => 'Asia/Shanghai',
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root), liveStats,
  })
  const hub = attachHub(server, {
    room,
    allowedOrigins: ['http://localhost:5173'],
    viewer: (token) => token === 'tok-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null,
    onWatch: (visitor) => liveStats.recordVisit(visitor),
    onDanmaku: (tier) => liveStats.recordDanmaku(tier),
  })
  const base = await listen(server)
  const guest = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: 'http://localhost:5173' } })
  await new Promise((resolve) => guest.on('open', resolve))
  guest.send(JSON.stringify({ type: 'watch' }))
  await wait(50)
  liveStats.beginRound({ sessionId: 'sess_1', hostName: '主播', roleId: 'role-a' })
  for (const visitor of hub.watchingVisitors()) liveStats.recordVisit(visitor)
  const user = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: 'http://localhost:5173' } })
  await new Promise((resolve) => user.on('open', resolve))
  user.send(JSON.stringify({ type: 'hello', chatToken: 'tok-1' }))
  await wait(50)
  user.send(JSON.stringify({ type: 'hello', chatToken: 'tok-1' }))
  await wait(50)
  await room.start({ apiKey: 'k', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10', streamKey: 'stream' })
  user.send(JSON.stringify({ type: 'chat', text: '你好' }))
  await wait(80)
  liveStats.recordIncome(30)
  const during = liveStats.query({})
  assert.equal(during.uv >= 2, true)
  assert.equal(during.current.uniqueViewers >= 2, true)
  assert.equal(during.current.danmaku.plain, 1)
  assert.equal(during.current.income, 30)
  await room.stop()
  liveStats.finishRound()
  const after = liveStats.query({})
  assert.equal(after.current, null)
  assert.equal(after.rounds[0].danmakuTotal, 1)
  guest.close()
  user.close()
  server.close()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveStatsCollect.test.js`

Expected: FAIL，`hub.watchingVisitors` 不是函数，或 UV / 弹幕仍为 0。

- [ ] **Step 3: Write minimal implementation**

`attachHub` 参数增加 `onWatch = () => {}`、`onDanmaku = () => {}`。

在 `watch` 分支 `publishAudience()` 之后调用：

```javascript
          onWatch({ playerId: '', ip: ws.ip })
```

在 `hello` 分支设置 `ws.player` 并 `publishAudience()` 之后调用：

```javascript
          onWatch({ playerId: player.id, ip: ws.ip })
```

在 `await room.chat(...)` 且 `chatCount += 1` 的同一条件里调用：

```javascript
            if (room.getState?.().status === 'live') {
              chatCount += 1
              onDanmaku(tier)
            }
```

在 hub 返回对象中增加：

```javascript
    watchingVisitors() {
      return [...sockets]
        .filter((socket) => socket.readyState === 1 && socket.watching)
        .map((socket) => ({ playerId: socket.player?.playerId || '', ip: socket.ip }))
    },
```

`server/src/index.js`：

```javascript
import { createLiveStats } from './liveStats.js'
```

在 `viewerActivity` 创建后加入：

```javascript
const liveStats = createLiveStats({
  file: path.join(root, 'data', 'liveStats.json'),
  timeZone: () => store.loadSchedule().timezone || 'Asia/Shanghai',
})
liveStats.recoverUnfinished()
```

把 shop 的 `onContribution` 改成：

```javascript
  onContribution: (entry) => {
    addContribution(entry.playerId, entry.amount)
    try { liveStats.recordIncome(entry.amount) } catch { /* stats must not break charging */ }
  },
```

`createApp({...})` 增加 `liveStats`。

正式开播分支在 `store.beginBroadcast(...)` 之后加入：

```javascript
    try {
      liveStats.beginRound({
        sessionId: currentState.sessionId || '',
        hostName: store.publicGuhwoo().hostName || '',
        roleId: store.activeRoleId() || '',
      })
      for (const visitor of hub.watchingVisitors()) liveStats.recordVisit(visitor)
    } catch { /* stats must not break live */ }
```

注意：这段必须放在 `const hub = attachHub(...)` 之后才能调用 `hub.watchingVisitors()`。当前 `room.subscribe` 在 `attachHub` 之前。把统计开停播写入移到 hub 创建之后，或先声明 `let watchingVisitors = () => []`，在 hub 创建后赋值为 `hub.watchingVisitors`。采用后一种，避免大范围搬动现有开播逻辑：

```javascript
let watchingVisitors = () => []
```

开播时：

```javascript
      for (const visitor of watchingVisitors()) liveStats.recordVisit(visitor)
```

hub 创建后：

```javascript
watchingVisitors = hub.watchingVisitors
```

停播分支在 `store.finishBroadcast(...)` 之后：

```javascript
    try { liveStats.finishRound() } catch { /* stats must not break live */ }
```

`attachHub` 调用增加：

```javascript
  onWatch: (visitor) => {
    try { liveStats.recordVisit(visitor) } catch { /* stats must not break watch */ }
  },
  onDanmaku: (tier) => {
    try { liveStats.recordDanmaku(tier) } catch { /* stats must not break chat */ }
  },
```

角色测试继续使用独立房间，不调用 `liveStats.beginRound`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveStatsCollect.test.js server/test/liveHttp.test.js server/test/funloomShop.test.js`

Expected: PASS

- [ ] **Step 5: Keep the working tree uncommitted**

Do not run `git commit`.

---

### Task 4: 统计标签页

**Files:**
- Modify: `client/admin.html:18-28`、`client/admin.html:481-490`
- Modify: `client/src/api.js:91-92`
- Modify: `client/src/admin.ts:14-33`、`client/src/admin.ts:99-105`、`client/src/admin.ts:635-642`
- Modify: `client/src/styles.css`
- Test: `client/test/api.test.js`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 2 的 `GET /api/admin/stats?from=&to=`
- Produces: `api().getStats(from, to)`。打开「统计」时请求当天数据并渲染累计 UV、进行中场次和历史场次。

- [ ] **Step 1: Write the failing tests**

在 `client/test/api.test.js` 末尾追加：

```javascript
test('stats query uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization])
    return { ok: true, json: async () => ({ uv: 0, rounds: [] }) }
  })
  await client.getStats('2026-12-31', '2026-12-31')
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/stats?from=2026-12-31&to=2026-12-31')
  assert.equal(calls[0][2], 'Bearer secret')
})
```

在 `client/test/watchMarkup.test.js` 的 users tab 测试后追加：

```javascript
test('admin has a stats tab for live uv and round records', () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const api = fs.readFileSync(new URL('../src/api.js', import.meta.url), 'utf8')
  assert.match(html, /id="tab-stats"/)
  assert.match(html, /id="panel-stats"/)
  assert.match(html, />统计</)
  assert.match(html, /id="stats-from"/)
  assert.match(html, /id="stats-to"/)
  assert.match(html, /id="stats-query"/)
  assert.match(html, /id="stats-uv"/)
  assert.match(html, /id="stats-current"/)
  assert.match(html, /id="stats-rounds"/)
  assert.match(html, /这段时间还没有直播记录/)
  assert.match(api, /\/api\/admin\/stats/)
  assert.match(script, /getStats/)
  assert.match(script, /累计 UV/)
  assert.match(script, /去重观看人数/)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test client/test/api.test.js client/test/watchMarkup.test.js --test-name-pattern "stats"`

Expected: FAIL，`getStats` 不存在，页面没有 `tab-stats`。

- [ ] **Step 3: Write minimal implementation**

`client/src/api.js` 在 `listViewers` 旁增加：

```javascript
    getStats: (from, to) => request(`/api/admin/stats?from=${encodeURIComponent(from || '')}&to=${encodeURIComponent(to || '')}`),
```

`client/admin.html` 在「用户」和「管理员」之间加入：

```html
        <button type="button" id="tab-stats" role="tab" aria-selected="false" aria-controls="panel-stats">统计</button>
```

在 `panel-users` 和 `panel-accounts` 之间加入：

```html
      <div id="panel-stats" role="tabpanel" hidden>
        <section class="report-board">
          <div class="role-head">
            <h2>统计</h2>
          </div>
          <form id="stats-form" class="stats-form">
            <label>开始日期 <input id="stats-from" name="from" type="date" required /></label>
            <label>结束日期 <input id="stats-to" name="to" type="date" required /></label>
            <button type="submit" id="stats-query">查询</button>
          </form>
          <p id="stats-error" class="mask" hidden>请重新选择统计日期</p>
          <p>累计 UV <strong id="stats-uv">0</strong> · 区间 <span id="stats-days">1</span> 天</p>
          <section id="stats-current" hidden>
            <h3>进行中的直播</h3>
            <p id="stats-current-body"></p>
          </section>
          <h3>历史场次</h3>
          <p class="mask" id="stats-rounds-empty">这段时间还没有直播记录</p>
          <ul id="stats-rounds" class="room-query-records"></ul>
        </section>
      </div>
```

`client/src/admin.ts` 增加节点和渲染函数：

```typescript
const tabStats = document.querySelector<HTMLButtonElement>('#tab-stats')!
const panelStats = document.querySelector<HTMLElement>('#panel-stats')!
const statsForm = document.querySelector<HTMLFormElement>('#stats-form')!
const statsFrom = document.querySelector<HTMLInputElement>('#stats-from')!
const statsTo = document.querySelector<HTMLInputElement>('#stats-to')!
const statsError = document.querySelector<HTMLElement>('#stats-error')!
const statsUv = document.querySelector<HTMLElement>('#stats-uv')!
const statsDays = document.querySelector<HTMLElement>('#stats-days')!
const statsCurrent = document.querySelector<HTMLElement>('#stats-current')!
const statsCurrentBody = document.querySelector<HTMLElement>('#stats-current-body')!
const statsRounds = document.querySelector<HTMLElement>('#stats-rounds')!
const statsRoundsEmpty = document.querySelector<HTMLElement>('#stats-rounds-empty')!

function statsDanmakuText(counts: Record<string, number> = {}) {
  return `普通弹幕 ${counts.plain || 0} · 蓝色 SC ${counts.blue || 0} · 绿色 SC ${counts.green || 0} · 黄色 SC ${counts.yellow || 0} · 红色 SC ${counts.red || 0}`
}

function statsRoundText(record: { startedAt?: string, endedAt?: string | null, seconds?: number, hostName?: string, uniqueViewers?: number, danmakuTotal?: number, danmaku?: Record<string, number>, income?: number }) {
  const ended = record.endedAt ? formatDateTime(record.endedAt) : '进行中'
  return `${formatDateTime(record.startedAt || '')} ~ ${ended} · 时长 ${formatDuration(record.seconds)} · ${record.hostName || '未命名'} · 去重观看人数 ${record.uniqueViewers || 0} · 弹幕总数 ${record.danmakuTotal || 0} · ${statsDanmakuText(record.danmaku)} · 总收入 ${record.income || 0} KK币`
}

async function loadStats(from = '', to = '') {
  const body = await client().getStats(from, to)
  // GET /api/admin/stats
  statsFrom.value = body.from || from
  statsTo.value = body.to || to
  statsUv.textContent = String(body.uv || 0)
  statsDays.textContent = String(body.days || 1)
  const current = body.current
  statsCurrent.hidden = !current
  statsCurrentBody.textContent = current ? statsRoundText(current) : ''
  const rounds = Array.isArray(body.rounds) ? body.rounds : []
  statsRounds.replaceChildren()
  statsRoundsEmpty.hidden = rounds.length > 0
  for (const record of rounds) {
    const item = document.createElement('li')
    item.textContent = statsRoundText(record)
    statsRounds.append(item)
  }
}

tabStats.addEventListener('click', () => {
  showConfig('stats')
  statsError.hidden = true
  loadStats().catch(showError)
})
statsForm.addEventListener('submit', (event) => {
  event.preventDefault()
  if (!statsFrom.value || !statsTo.value || statsTo.value < statsFrom.value) {
    statsError.hidden = false
    return
  }
  statsError.hidden = true
  loadStats(statsFrom.value, statsTo.value).catch(showError)
})
```

把 `stats` 写入现有 `panels` 和 `tabs` 对象，保证 `showConfig('stats')` 能切换面板。

`client/src/styles.css` 增加：

```css
.stats-form {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  align-items: end;
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/api.test.js client/test/watchMarkup.test.js`

Expected: PASS

- [ ] **Step 5: Verify the stats tab in the browser**

若本地服务未启动，先启动现有直播服务和客户端。打开管理后台并登录。确认顶部在「用户」和「管理员」之间有「统计」。打开后能看到当天累计 UV。选择一段日期后能查出累计 UV。若刚完成一场正式直播，历史场次显示去重观看人数、弹幕分类、收入和时长。确认「用户」页和「直播间设置 → 查询」仍按原样工作。

- [ ] **Step 6: Run the full test suite**

Run: `node --test server/test/*.test.js client/test/*.test.js`

Expected: PASS

- [ ] **Step 7: Keep the working tree uncommitted**

Do not run `git commit`.

---

## Spec coverage

- 正式直播 UV、虚拟人数排除、角色测试排除：Task 1、Task 3
- 玩家 ID / IP 去重、跨日区间合并：Task 1
- 每轮记录字段和永久保留：Task 1
- 收入只计扣款成功的弹幕和礼物：Task 3 通过 `onContribution`
- 管理查询接口和鉴权：Task 2
- 统计页日期查询、进行中场次、历史列表：Task 4
- 现有查询页和用户页不变：Task 4 浏览器核对，且不修改这两页的数据源
