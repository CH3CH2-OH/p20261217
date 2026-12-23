# 管理后台登录记录 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 账户页显示管理后台登录记录，包含用户名、成功或失败、登录 IP 和登录时间。

**Architecture:** 新建 `server/src/adminLoginLogs.js`，把记录写入 `data/adminLoginLogs.json`，只保留最新 200 条。`POST /api/admin/login` 无论成败都先写入记录。已登录账户通过 `GET /api/admin/login-logs` 读取。账户页在用户列表下方展示这些记录。

**Tech Stack:** 现有 Node 直播服务、`readJson`/`writeJsonAtomic`、管理页 TypeScript、`node:test`。

## Global Constraints

- 只记录管理后台账户登录，不记录观众页或 Funloom 登录。
- 登录成功和登录失败都记录。
- 用户名记下当时填写的内容，保存前去掉首尾空格。账户不存在时也照样记下这个用户名。去掉空格后用户名为空时，仍写入这条记录，用户名显示为空。
- 不记录密码。
- 记录写入 `data/adminLoginLogs.json`。该目录不进 git。服务重启后记录仍在。
- 文件只保留最近 200 条。超过后丢掉最旧的。
- 所有已登录账户都能查看全部登录记录。
- 本版不做筛选、导出或手动清空。
- 直连地址是 `127.0.0.1` 或 `::1`，并且请求带有 `X-Forwarded-For` 时，取该头里的第一个地址。其他情况取直连地址。IPv4 映射地址去掉 `::ffff:` 前缀。
- `POST /api/admin/login` 成功返回 `{ token, username }`。失败返回 401 和「账户或密码不正确」。无论成败都先写入一条登录记录，再返回结果。
- `GET /api/admin/login-logs` 需要有效会话。返回 `{ logs: [...] }`，最多 200 条，最新的在前。未登录返回 401。
- 用户未要求时不提交 git。

---

### Task 1: 登录记录文件

**Files:**
- Create: `server/src/adminLoginLogs.js`
- Test: `server/test/adminLoginLogs.test.js`

**Interfaces:**
- Consumes: `readJson(file, fallback)`、`writeJsonAtomic(file, value)` from `server/src/atomicJson.js`
- Produces: `loginIp(req)` returns a string. `createAdminLoginLogs({ file, now })` returns `{ list(), record({ username, ok, ip, at }) }`. `list()` returns newest first. `record()` returns the saved list. `now` defaults to `() => new Date().toISOString()`.

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminLoginLogs.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminLoginLogs, loginIp } from '../src/adminLoginLogs.js'

function store(now = () => '2026-12-23T03:00:00.000Z') {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-login-logs-')), 'adminLoginLogs.json')
  return { file, logs: createAdminLoginLogs({ file, now }) }
}

test('missing login log file is an empty list', () => {
  const { logs } = store()
  assert.deepEqual(logs.list(), [])
})

test('records keep the typed username, result, ip, and time without the password', () => {
  const { file, logs } = store()
  logs.record({ username: '  bob  ', ok: false, ip: '203.0.113.8', password: 'secret' })
  logs.record({ username: '   ', ok: false, ip: '203.0.113.9' })
  assert.deepEqual(logs.list(), [
    { username: '', ok: false, ip: '203.0.113.9', at: '2026-12-23T03:00:00.000Z' },
    { username: 'bob', ok: false, ip: '203.0.113.8', at: '2026-12-23T03:00:00.000Z' },
  ])
  assert.equal(fs.readFileSync(file, 'utf8').includes('secret'), false)
})

test('a new store reads logs written by the previous store', () => {
  const { file, logs } = store(() => '2026-12-23T03:01:00.000Z')
  logs.record({ username: 'admin', ok: true, ip: '127.0.0.1' })
  const again = createAdminLoginLogs({ file, now: () => '2026-12-23T03:02:00.000Z' })
  assert.deepEqual(again.list(), [
    { username: 'admin', ok: true, ip: '127.0.0.1', at: '2026-12-23T03:01:00.000Z' },
  ])
})

test('login logs keep only the newest 200 records', () => {
  let tick = 0
  const { logs } = store(() => `2026-12-23T03:00:${String(tick).padStart(2, '0')}.000Z`)
  for (let index = 0; index < 201; index += 1) {
    tick = index
    logs.record({ username: `user-${index}`, ok: true, ip: '127.0.0.1' })
  }
  const saved = logs.list()
  assert.equal(saved.length, 200)
  assert.equal(saved[0].username, 'user-200')
  assert.equal(saved.at(-1).username, 'user-1')
  assert.equal(saved.some((item) => item.username === 'user-0'), false)
})

test('login ip uses the first forwarded address only from localhost', () => {
  assert.equal(loginIp({
    socket: { remoteAddress: '::ffff:127.0.0.1' },
    headers: { 'x-forwarded-for': ' 203.0.113.8 , 10.0.0.1' },
  }), '203.0.113.8')
  assert.equal(loginIp({
    socket: { remoteAddress: '::1' },
    headers: { 'x-forwarded-for': '198.51.100.4' },
  }), '198.51.100.4')
  assert.equal(loginIp({
    socket: { remoteAddress: '::ffff:192.0.2.10' },
    headers: { 'x-forwarded-for': '203.0.113.8' },
  }), '192.0.2.10')
  assert.equal(loginIp({ socket: { remoteAddress: '::ffff:192.0.2.10' }, headers: {} }), '192.0.2.10')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/adminLoginLogs.test.js`

Expected: FAIL because `server/src/adminLoginLogs.js` does not exist.

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/adminLoginLogs.js`：

```javascript
import { readJson, writeJsonAtomic } from './atomicJson.js'

const LIMIT = 200

function normalizeIp(value) {
  const ip = String(value || '').trim()
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip
}

export function loginIp(req) {
  const remote = normalizeIp(req.socket?.remoteAddress)
  const forwarded = typeof req.headers?.['x-forwarded-for'] === 'string'
    ? normalizeIp(req.headers['x-forwarded-for'].split(',')[0])
    : ''
  if (forwarded && (remote === '127.0.0.1' || remote === '::1')) return forwarded
  return remote
}

export function createAdminLoginLogs({ file, now = () => new Date().toISOString() }) {
  function read() {
    const raw = readJson(file, [])
    return Array.isArray(raw) ? raw : []
  }
  return {
    list() {
      return read()
    },
    record({ username, ok, ip, at }) {
      const logs = [{
        username: String(username || '').trim(),
        ok: Boolean(ok),
        ip: String(ip || ''),
        at: at || now(),
      }, ...read()].slice(0, LIMIT)
      writeJsonAtomic(file, logs)
      return logs
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/adminLoginLogs.test.js`

Expected: PASS, 5 tests.

---

### Task 2: 登录接口写入记录，并提供读取接口

**Files:**
- Modify: `server/src/http.js` (`createApp` 参数和 `POST /api/admin/login`)
- Modify: `server/src/index.js`（创建并传入登录记录）
- Test: `server/test/adminLoginLogsHttp.test.js`

**Interfaces:**
- Consumes: `createAdminLoginLogs({ file, now })`、`loginIp(req)`、`createAdminUsers({ file })`、`adminLogin(base, username, password)`
- Produces: `createApp({ adminLoginLogs })`. `POST /api/admin/login` records before responding. `GET /api/admin/login-logs` returns `{ logs }` for a logged-in admin.

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminLoginLogsHttp.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminLoginLogs } from '../src/adminLoginLogs.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const file = path.join(root, 'data', 'adminLoginLogs.json')
  let tick = 0
  const adminLoginLogs = createAdminLoginLogs({
    file,
    now: () => `2026-12-23T03:00:${String(tick++).padStart(2, '0')}.000Z`,
  })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminLoginLogs,
  })
  return { base: await listen(server), file }
}

test('failed and successful admin logins are recorded before the response', async () => {
  const { base, file } = await start()
  const missing = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8, 10.0.0.1' },
    body: JSON.stringify({ username: '  nobody  ', password: 'bad-secret' }),
  })
  assert.equal(missing.status, 401)
  assert.equal((await missing.json()).error, '账户或密码不正确')
  const wrong = await adminLogin(base, 'admin', 'wrong-secret')
  assert.equal(wrong.response.status, 401)
  const ok = await adminLogin(base)
  assert.equal(ok.response.status, 200)
  const denied = await fetch(base + '/api/admin/login-logs')
  assert.equal(denied.status, 401)
  const listed = await fetch(base + '/api/admin/login-logs', { headers: ok.headers })
  assert.equal(listed.status, 200)
  assert.deepEqual(await listed.json(), {
    logs: [
      { username: 'admin', ok: true, ip: '127.0.0.1', at: '2026-12-23T03:00:02.000Z' },
      { username: 'admin', ok: false, ip: '127.0.0.1', at: '2026-12-23T03:00:01.000Z' },
      { username: 'nobody', ok: false, ip: '203.0.113.8', at: '2026-12-23T03:00:00.000Z' },
    ],
  })
  const saved = fs.readFileSync(file, 'utf8')
  assert.equal(saved.includes('bad-secret'), false)
  assert.equal(saved.includes('wrong-secret'), false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/adminLoginLogsHttp.test.js`

Expected: FAIL because `GET /api/admin/login-logs` is not implemented. The failed login must still return 401 and「账户或密码不正确」.

- [ ] **Step 3: Write minimal implementation**

In `server/src/http.js`, import `loginIp` from `./adminLoginLogs.js`. Add `adminLoginLogs = null` to the `createApp` parameter list. Replace the login handler with:

```javascript
if (adminUsers && req.method === 'POST' && url.pathname === '/api/admin/login') {
  const body = await readBody(req)
  const username = String(body.username || '').trim()
  const token = sessions.login(body.username, body.password)
  adminLoginLogs?.record({ username, ok: Boolean(token), ip: loginIp(req) })
  if (!token) return send(res, 401, { error: '账户或密码不正确' })
  return send(res, 200, { token, username })
}
if (adminLoginLogs && req.method === 'GET' && url.pathname === '/api/admin/login-logs') {
  if (!requireAdmin(req, res)) return
  return send(res, 200, { logs: adminLoginLogs.list() })
}
```

Place the GET handler immediately after the login handler and before the generic `/api/admin/` protection.

In `server/src/index.js`, import `createAdminLoginLogs` and create:

```javascript
const adminLoginLogs = createAdminLoginLogs({ file: path.join(root, 'data', 'adminLoginLogs.json') })
```

Pass `adminLoginLogs` in the `createApp({ ... })` call next to `adminUsers`.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/adminLoginLogsHttp.test.js server/test/adminAccounts.test.js`

Expected: PASS. Existing account add, password change, delete, and public `GET /api/live` behavior stays unchanged.

---

### Task 3: 账户页展示登录记录

**Files:**
- Modify: `client/admin.html`（账户页）
- Modify: `client/src/api.js`（`listLoginLogs`）
- Modify: `client/src/admin.ts`（读取并渲染记录）
- Modify: `client/src/styles.css`（记录列表）
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `GET /api/admin/login-logs` returns `{ logs: [{ username, ok, ip, at }] }`
- Produces: account tab heading「登录记录」, empty copy「暂无登录记录」, and rows showing username,「成功」or「失败」, IP, and `Date#toLocaleString()` time.

- [ ] **Step 1: Write the failing test**

Add this test to `client/test/watchMarkup.test.js`:

```javascript
test('admin accounts tab lists login records', () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const api = fs.readFileSync(new URL('../src/api.js', import.meta.url), 'utf8')
  const panel = html.slice(html.indexOf('id="panel-accounts"'), html.indexOf('id="room-dialog"'))
  assert.match(panel, /登录记录/)
  assert.match(panel, /id="login-log-empty"/)
  assert.match(panel, /暂无登录记录/)
  assert.match(panel, /id="login-log-rows"/)
  assert.match(api, /\/api\/admin\/login-logs/)
  assert.match(script, /listLoginLogs/)
  assert.match(script, /toLocaleString/)
  assert.match(script, /成功/)
  assert.match(script, /失败/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js --test-name-pattern "accounts tab lists login records"`

Expected: FAIL because the account panel has no login-record markup.

- [ ] **Step 3: Write minimal implementation**

In `client/admin.html`, inside `#panel-accounts`, after `#account-rows`, add:

```html
<h3>登录记录</h3>
<p id="login-log-empty" hidden>暂无登录记录</p>
<ul id="login-log-rows"></ul>
```

In `client/src/api.js`, next to `listUsers`, add:

```javascript
listLoginLogs: () => request('/api/admin/login-logs'),
```

In `client/src/styles.css`, after the `#account-rows li` rule, add:

```css
#login-log-rows {
  list-style: none;
  padding: 0;
  margin: 16px 0 0;
  display: grid;
  gap: 12px;
}
#login-log-rows li {
  display: grid;
  grid-template-columns: minmax(120px, 1fr) 80px minmax(120px, 1fr) minmax(180px, 1.4fr);
  gap: 8px;
  align-items: center;
  padding: 12px;
  background: white;
  border-radius: 10px;
}
```

In `client/src/admin.ts`, query `#login-log-empty` and `#login-log-rows`. Add:

```typescript
function formatLoginTime(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}

async function loadLoginLogs() {
  const body = await client().listLoginLogs()
  // GET /api/admin/login-logs
  const logs = body.logs || []
  loginLogRows.replaceChildren()
  loginLogEmpty.hidden = logs.length > 0
  for (const log of logs) {
    const row = document.createElement('li')
    const name = document.createElement('strong')
    name.textContent = log.username || ''
    const result = document.createElement('span')
    result.textContent = log.ok ? '成功' : '失败'
    const ip = document.createElement('span')
    ip.textContent = log.ip || ''
    const time = document.createElement('time')
    time.dateTime = log.at || ''
    time.textContent = formatLoginTime(log.at || '')
    row.append(name, result, ip, time)
    loginLogRows.append(row)
  }
}
```

Call `await loadLoginLogs()` at the end of `loadAccounts()`, so opening the account tab refreshes both users and login records. Do not add filters, export, or a clear button.

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/watchMarkup.test.js server/test/adminLoginLogs.test.js server/test/adminLoginLogsHttp.test.js`

Expected: PASS.

- [ ] **Step 5: Verify the account tab in the browser**

Start the local client if it is not already running. Open `http://localhost:5173/admin.html`, log in as `admin` / `admin`, open「账户」, and confirm the successful login appears with username,「成功」, IP, and time. Log out, submit a wrong password, log in again, and confirm the failed attempt shows the typed username and「失败」above the older success. Confirm the user list still adds, changes, and deletes accounts as before.

---
