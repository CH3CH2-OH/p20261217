# 管理后台同步正式开播状态 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任意地方打开管理后台「直播间设置」时，都能看到当前正式直播是否开播，以及开播状态列表；这些信息开播期间临时保存，结束后删除。

**Architecture:** 正式房间进入 `starting`/`live` 或状态列表增加时，把快照写入 `data/liveStatus.json`。`/api/admin/live` 在正式直播期间带上这份快照。后台打开后先读这份状态。房间回到 `idle`、开播失败、或服务启动清掉残留会话后删除快照。Tools 开播不写这份文件。

**Tech Stack:** 现有 Node 直播服务、`readJson`/`writeJsonAtomic`、管理页 TypeScript、`node:test`。

## Global Constraints

- 正式直播包括直播间设置里的立即开播、排期自动开播和临时开播。
- Tools 开播不写入这份快照，也不靠这份快照显示正式开播状态。
- 正式开播一开始就写入临时快照。内容包括是否开播、主播名和开播状态列表。
- 之后每出现一条新状态就更新快照。
- 任意管理后台都读这份快照，显示「正在开播」或「直播中 · 角色名」，下面保留现在这串开播状态列表。
- 直播结束、开播失败，或服务重新启动并清掉残留会话后，删除这份快照。
- 快照删除后，直播间设置恢复「未开播」，状态列表消失。
- 打开后台时先读开播快照，再继续刷新。读不到快照就显示未开播。
- 用户未要求时不提交 git。

---

### Task 1: 开播快照读写

**Files:**
- Create: `server/src/liveStatus.js`
- Create: `server/test/liveStatus.test.js`

**Interfaces:**
- Consumes: `readJson`、`writeJsonAtomic` from `server/src/atomicJson.js`
- Produces: `createLiveStatus({ dataDir })` with `read()`, `save({ status, hostName, stage, stages })`, `clear()`

- [ ] **Step 1: Write the failing test**

创建 `server/test/liveStatus.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveStatus } from '../src/liveStatus.js'

test('official live snapshot is saved, reread, and cleared', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-status-'))
  const store = createLiveStatus({ dataDir })
  assert.equal(store.read(), null)
  store.save({
    status: 'live',
    hostName: 'Aster',
    stage: '真正在开播',
    stages: [{ text: '正在开播' }, { text: '真正在开播' }],
  })
  const file = path.join(dataDir, 'liveStatus.json')
  assert.equal(fs.existsSync(file), true)
  assert.deepEqual(store.read(), {
    status: 'live',
    hostName: 'Aster',
    stage: '真正在开播',
    stages: [{ text: '正在开播' }, { text: '真正在开播' }],
  })
  store.clear()
  assert.equal(store.read(), null)
  assert.equal(fs.existsSync(file), false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveStatus.test.js`
Expected: FAIL，找不到 `../src/liveStatus.js`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/liveStatus.js`：

```javascript
import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

export function createLiveStatus({ dataDir }) {
  const file = path.join(dataDir, 'liveStatus.json')

  function cleanStages(stages) {
    return (Array.isArray(stages) ? stages : [])
      .map((item) => ({ text: String(item?.text || '').trim() }))
      .filter((item) => item.text)
  }

  return {
    read() {
      if (!fs.existsSync(file)) return null
      const value = readJson(file, null)
      if (!value || (value.status !== 'starting' && value.status !== 'live')) return null
      const stages = cleanStages(value.stages)
      return {
        status: value.status,
        hostName: typeof value.hostName === 'string' ? value.hostName : '',
        stage: typeof value.stage === 'string' && value.stage ? value.stage : (stages.at(-1)?.text || ''),
        stages,
      }
    },
    save({ status, hostName, stage, stages }) {
      if (status !== 'starting' && status !== 'live') return this.read()
      const nextStages = cleanStages(stages)
      writeJsonAtomic(file, {
        status,
        hostName: typeof hostName === 'string' ? hostName : '',
        stage: typeof stage === 'string' && stage ? stage : (nextStages.at(-1)?.text || ''),
        stages: nextStages,
      })
      return this.read()
    },
    clear() {
      fs.rmSync(file, { force: true })
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveStatus.test.js`
Expected: PASS

---

### Task 2: 正式开播写入并在结束时删除快照

**Files:**
- Modify: `server/src/index.js`
- Modify: `server/src/http.js`
- Modify: `server/test/liveHttp.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `createLiveStatus({ dataDir })` 的 `read()`、`save()`、`clear()`
- Produces: 正式房间 `live.state` 同步快照；`GET /api/admin/live` 在正式直播期间返回快照里的 `status`、`hostName`、`stage`、`stages`

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 末尾加入：

```javascript
test('official live writes a status snapshot that another admin read can see, then deletes it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const liveStatus = createLiveStatus({ dataDir })
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onProgress?.('正在创建会话')
      config.onEvent?.({ type: 'session.ready' })
      return { sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
    },
  })
  room.subscribe((event) => {
    if (event.type !== 'live.state' || store.liveSource() === 'tools') return
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({
        status: event.status,
        hostName: '正式主播',
        stage: event.stage || '',
        stages: event.stages || [],
      })
      return
    }
    if (event.status === 'idle') liveStatus.clear()
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], liveStatus,
  })
  const base = await listen(server)
  try {
    const started = await fetch(base + '/api/admin/temp-live', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'role', roleId, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
    })
    assert.equal(started.status, 200)
    const live = await fetch(base + '/api/admin/live').then((response) => response.json())
    assert.equal(live.status, 'live')
    assert.equal(live.hostName, '正式主播')
    assert.equal((live.stages || []).some((item) => item.text === '正在创建会话'), true)
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), true)
    const stopped = await fetch(base + '/api/live', { method: 'DELETE' })
    assert.equal(stopped.status, 200)
    const idle = await fetch(base + '/api/admin/live').then((response) => response.json())
    assert.equal(idle.status, 'idle')
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), false)
  } finally {
    server.close()
  }
})

test('tools live does not write the official status snapshot', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret', testApiKey: 'gw_test_secret' })
  store.saveToolsGuhwoo({
    apiKey: 'gw_test_secret', hostName: '测试主播', image: 'https://example.com/tools.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const liveStatus = createLiveStatus({ dataDir })
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onEvent?.({ type: 'session.ready' })
      return { sessionId: 'sess-tools', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
    },
  })
  room.subscribe((event) => {
    if (event.type !== 'live.state' || store.liveSource() === 'tools') return
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({ status: event.status, hostName: '测试主播', stage: event.stage || '', stages: event.stages || [] })
      return
    }
    if (event.status === 'idle') liveStatus.clear()
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], liveStatus,
  })
  const base = await listen(server)
  try {
    const started = await fetch(base + '/api/admin/temp-live', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'tools', startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
    })
    assert.equal(started.status, 200)
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), false)
  } finally {
    await fetch(base + '/api/live', { method: 'DELETE' }).catch(() => {})
    server.close()
  }
})
```

在 `server/test/liveHttp.test.js` 顶部补上：

```javascript
import { createLiveStatus } from '../src/liveStatus.js'
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveHttp.test.js --test-name-pattern "status snapshot|tools live does not write"`
Expected: FAIL，`createApp` 还不认识 `liveStatus`，或 `/api/admin/live` 没有 `hostName`

- [ ] **Step 3: Write minimal implementation**

`server/src/http.js` 的 `createApp` 参数增加 `liveStatus = null`。把 `/api/admin/live` 改成：

```javascript
if (req.method === 'GET' && url.pathname === '/api/admin/live') {
  const source = store.liveSource?.() === 'tools' ? 'tools' : 'role'
  const state = await room.adminState()
  const snapshot = source === 'role' ? liveStatus?.read?.() : null
  if (snapshot) {
    return send(res, 200, {
      ...state,
      status: snapshot.status,
      hostName: snapshot.hostName,
      stage: snapshot.stage,
      stages: snapshot.stages,
      source,
    })
  }
  return send(res, 200, { ...state, source })
}
```

`server/src/index.js`：

```javascript
import { createLiveStatus } from './liveStatus.js'
```

在 `createRecordingCatalog` 之后创建：

```javascript
const liveStatus = createLiveStatus({ dataDir: path.join(root, 'data') })
```

在 `closeQueuedSessions` 两次调用之后立刻：

```javascript
liveStatus.clear()
```

把现有 `room.subscribe` 扩成同时写快照：

```javascript
room.subscribe((event) => {
  if (event.type === 'session.closed') store.holdLiveAfterLimit(event.reason)
  if (event.type !== 'live.state') return
  if (store.liveSource() !== 'tools') {
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({
        status: event.status,
        hostName: store.publicGuhwoo().hostName || '',
        stage: event.stage || '',
        stages: event.stages || [],
      })
    } else if (event.status === 'idle') {
      liveStatus.clear()
    }
  }
  if (event.status === 'live' && !broadcastOpen) {
    broadcastOpen = true
    broadcastStartedAt = Date.now()
    resetSessionStats()
    store.beginBroadcast(new Date())
    capturePeak()
  }
  if (event.status === 'idle' && broadcastOpen) {
    broadcastOpen = false
    store.finishBroadcast(new Date(), sessionStats())
    resetSessionStats()
    const streamKey = store.loadGuhwoo().streamKey
    const roleId = store.liveSource() === 'tools' ? '' : store.activeRoleId()
    catalog.archiveFinished({ streamKey, roleId, since: broadcastStartedAt })
    convertFinishedFlvs({ recordDir, catalog })
    markFinishedRecordings({ recordDir, catalog })
    broadcastStartedAt = 0
  }
})
```

`createApp({...})` 增加 `liveStatus`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveStatus.test.js server/test/liveHttp.test.js`
Expected: PASS

---

### Task 3: 后台打开时先读开播快照

**Files:**
- Modify: `client/src/admin.ts`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `GET /api/admin/live` 返回的 `status`、`hostName`、`stage`、`stages`、`source`
- Produces: 页面启动时先 `refreshLive()`，正式直播时用快照里的主播名和状态列表绘制直播间设置卡片

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 的 `clicking room start shows SDK stages like the role test` 之后加入：

```javascript
test('admin room panel reads the live snapshot as soon as the page opens', () => {
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const boot = script.slice(script.indexOf("showConfig('roles')"))
  assert.match(boot, /refreshLive\(\)/)
  assert.equal(boot.indexOf('refreshLive()') < boot.indexOf('load()'), true)
  assert.match(script, /state\.hostName/)
  assert.match(script, /liveHostName = state\.hostName \|\| publicLive\.hostName/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js --test-name-pattern "live snapshot"`
Expected: FAIL，启动时仍是 `load().then(refreshLive)`

- [ ] **Step 3: Write minimal implementation**

`client/src/admin.ts` 的 `refreshLive` 改为：

```javascript
async function refreshLive() {
  const state = await client().liveAdmin().catch(() => fetch('/api/live').then((response) => response.json()))
  const publicLive = await fetch('/api/live').then((response) => response.json()).catch(() => ({}))
  liveHostName = state.hostName || publicLive.hostName || ''
  const labels: Record<string, string> = { idle: '未开播', starting: '正在开播', live: '直播中', closing: '正在结束' }
  roomLiveStatus = state.status || 'idle'
  roomLiveSource = state.source === 'tools' ? 'tools' : 'role'
  roomLiveStages = Array.isArray(state.stages) ? state.stages : (Array.isArray(publicLive.stages) ? publicLive.stages : [])
  roomLiveStage = state.stage || publicLive.stage || roomLiveStages.at(-1)?.text || ''
  roomSchedule = await client().getSchedule().catch(() => roomSchedule)
  paintRoomLive()
  if ((roomLiveStatus === 'starting' || roomLiveStatus === 'live') && roomLiveSource !== 'tools') {
    if (!roomStagePoll) pollRoomLiveStages().catch(() => {})
  } else if (roomActionPending !== 'start') {
    stopRoomLiveStagePoll()
  }
  liveStatus.textContent = labels[state.status] || state.status
  start.disabled = state.status === 'starting' || state.status === 'closing'
  stop.disabled = state.status === 'idle'
  controlFields.disabled = state.status !== 'live'
  const lines = []
  if (state.billedSeconds != null) lines.push(`已计费 ${state.billedSeconds} 秒`)
  if (state.image) lines.push(`当前画面 ${state.image}`)
  if (state.warning) lines.push(state.warning)
  for (const item of state.rtmp || []) lines.push(`推流 ${item.host || ''} ${item.state || ''}${item.error ? ` ${item.error}` : ''}`)
  liveDetail.textContent = lines.join(' · ')
  if (state.status === 'live' && state.playbackUrl) {
    if (preview.dataset.url !== state.playbackUrl) {
      stopPreview?.()
      preview.hidden = false
      preview.dataset.url = state.playbackUrl
      const playback = playPlatformStream(preview, state.playbackUrl, {
        onPlaying() {
          void openLiveSound(preview).then((opened: boolean) => {
            if (opened) previewSound.disarm()
            else previewSound.arm()
          })
        },
      })
      stopPreview = () => playback.stop()
      if (!playback.supported) liveDetail.textContent = [liveDetail.textContent, '当前浏览器不能播放平台转发的直播流'].filter(Boolean).join(' · ')
    }
  } else if (preview.dataset.url) {
    stopPreview?.()
    stopPreview = null
    preview.hidden = true
    previewSound.disarm()
    preview.muted = true
    delete preview.dataset.url
  }
  await refreshLibrary().catch(() => {})
}
```

页面启动改成：

```javascript
showConfig('roles')
refreshLive().catch(() => {})
load().then(refreshLive).catch(showError)
```

`paintRoomLive` 和 `paintRoomLiveProgress` 保持现有标题和状态列表结构。读不到快照时 `/api/admin/live` 仍返回房间的 `idle`，页面显示「● 未开播」并隐藏列表。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

Run: `node --test server/test/liveStatus.test.js server/test/liveHttp.test.js`
Expected: PASS

- [ ] **Step 5: Restart the live server and verify in the browser**

重启 `PORT=3010` 的直播服务。打开 `http://localhost:5173/admin.html`，进入「直播间设置」。若当前没有正式直播，先按现有流程开一场正式临时直播。确认标题为「直播中」且状态列表出现后，再开另一个浏览器窗口打开同一后台，两边都能看到是否开播和完整状态列表。停播后两边都回到「未开播」，状态列表消失，`data/liveStatus.json` 不存在。
