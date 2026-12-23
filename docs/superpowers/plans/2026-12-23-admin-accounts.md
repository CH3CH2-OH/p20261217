# 管理后台账户登录 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台改为账户密码登录。默认 `admin` / `admin`。已登录账户可管理全部用户；`admin` 不能删除。

**Architecture:** 用户写在 `data/adminUsers.json`。登录成功后在进程内存里发会话令牌。除 `POST /api/admin/login` 外，管理接口和后台开停播接口都校验 `Authorization: Bearer <token>`。后台未登录只显示登录页，登录后新增「账户」页签。

**Tech Stack:** 现有 Node 直播服务、`readJson`/`writeJsonAtomic`、管理页 TypeScript、`node:test`。

## Global Constraints

- 打开 `/admin` 时，未登录只看到登录页。
- 登录成功后进入现有后台。同一浏览器标签页刷新后保持登录；关掉标签页后需要重新登录。
- 账户或密码错误时提示「账户或密码不正确」。
- 所有已登录账户权限相同：都能使用现有后台，也都能新增用户、设置新用户密码、查看密码、修改密码、删除用户。
- 用户名不能为空，不能重复。保存前去掉首尾空格。
- 密码不能为空。
- 密码可以查看，因此保存在服务器 `data/` 中。该目录不进 git。
- 本版不提供改用户名。
- `admin` 可以改密码，但不能删除。
- 其他用户可以删除。如果删掉的是当前登录账户，退出到登录页。
- 服务启动时如果还没有用户文件，创建默认账户 `admin` / `admin`。
- 观众页、Funloom 登录、公开的 `GET /api/live` 不需要管理后台登录。
- 用户未要求时不提交 git。

---

### Task 1: 用户文件读写

**Files:**
- Create: `server/src/adminUsers.js`
- Create: `server/test/adminUsers.test.js`

**Interfaces:**
- Consumes: `readJson`、`writeJsonAtomic` from `server/src/atomicJson.js`
- Produces: `createAdminUsers({ file })` with `list()`, `find(username)`, `add({ username, password })`, `setPassword(username, password)`, `remove(username)`, `check(username, password)`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminUsers.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminUsers } from '../src/adminUsers.js'

function store() {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-users-')), 'adminUsers.json')
  return { file, users: createAdminUsers({ file }) }
}

test('missing user file starts with admin admin', () => {
  const { users } = store()
  assert.deepEqual(users.list(), [{ username: 'admin', password: 'admin' }])
  assert.equal(users.check('admin', 'admin'), true)
  assert.equal(users.check('admin', 'nope'), false)
})

test('users can be added, shown, updated, and deleted except admin', () => {
  const { users } = store()
  users.add({ username: '  bob  ', password: 'secret' })
  assert.deepEqual(users.list(), [
    { username: 'admin', password: 'admin' },
    { username: 'bob', password: 'secret' },
  ])
  users.setPassword('bob', 'next')
  assert.equal(users.check('bob', 'next'), true)
  users.remove('bob')
  assert.deepEqual(users.list(), [{ username: 'admin', password: 'admin' }])
  assert.throws(() => users.remove('admin'), /admin 账户不能删除/)
  assert.throws(() => users.add({ username: 'admin', password: 'x' }), /用户名已存在/)
  assert.throws(() => users.add({ username: '  ', password: 'x' }), /请填写用户名/)
  assert.throws(() => users.add({ username: 'cara', password: '' }), /请填写密码/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/adminUsers.test.js`
Expected: FAIL，找不到 `../src/adminUsers.js`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/adminUsers.js`：

```javascript
import { readJson, writeJsonAtomic } from './atomicJson.js'

function text(value) {
  return String(value || '').trim()
}

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 })
}

export function createAdminUsers({ file }) {
  function read() {
    const raw = readJson(file, null)
    if (!Array.isArray(raw) || raw.length === 0) {
      const seeded = [{ username: 'admin', password: 'admin' }]
      writeJsonAtomic(file, seeded)
      return seeded
    }
    return raw.map((item) => ({ username: text(item?.username), password: String(item?.password || '') }))
      .filter((item) => item.username && item.password)
  }
  function write(users) {
    writeJsonAtomic(file, users)
    return users
  }
  if (!readJson(file, null)) write([{ username: 'admin', password: 'admin' }])
  return {
    list() {
      return read()
    },
    find(username) {
      return read().find((item) => item.username === text(username)) || null
    },
    check(username, password) {
      const user = this.find(username)
      return Boolean(user && user.password === String(password || ''))
    },
    add({ username, password }) {
      const name = text(username)
      const pass = String(password || '')
      if (!name) fail('请填写用户名')
      if (!pass) fail('请填写密码')
      const users = read()
      if (users.some((item) => item.username === name)) fail('用户名已存在')
      users.push({ username: name, password: pass })
      return write(users)
    },
    setPassword(username, password) {
      const name = text(username)
      const pass = String(password || '')
      if (!pass) fail('请填写密码')
      const users = read()
      const user = users.find((item) => item.username === name)
      if (!user) fail('没有这个用户')
      user.password = pass
      return write(users)
    },
    remove(username) {
      const name = text(username)
      if (name === 'admin') fail('admin 账户不能删除')
      const users = read()
      if (!users.some((item) => item.username === name)) fail('没有这个用户')
      return write(users.filter((item) => item.username !== name))
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/adminUsers.test.js`
Expected: PASS

---

### Task 2: 登录会话

**Files:**
- Create: `server/src/adminSessions.js`
- Create: `server/test/adminSessions.test.js`

**Interfaces:**
- Consumes: `createAdminUsers().check(username, password)`
- Produces: `createAdminSessions({ users })` with `login(username, password)`, `userFor(token)`, `logout(token)`, `dropUser(username)`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminSessions.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminSessions } from '../src/adminSessions.js'

test('login issues a session and logout or password user drop clears it', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'admin-session-')), 'adminUsers.json')
  const users = createAdminUsers({ file })
  const sessions = createAdminSessions({ users })
  assert.equal(sessions.login('admin', 'bad'), null)
  const token = sessions.login('admin', 'admin')
  assert.equal(typeof token, 'string')
  assert.equal(sessions.userFor(token), 'admin')
  sessions.logout(token)
  assert.equal(sessions.userFor(token), '')
  const again = sessions.login('admin', 'admin')
  sessions.dropUser('admin')
  assert.equal(sessions.userFor(again), '')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/adminSessions.test.js`
Expected: FAIL，找不到 `../src/adminSessions.js`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/adminSessions.js`：

```javascript
import { randomBytes } from 'node:crypto'

export function createAdminSessions({ users }) {
  const sessions = new Map()
  return {
    login(username, password) {
      if (!users.check(username, password)) return null
      const token = randomBytes(18).toString('hex')
      sessions.set(token, String(username || '').trim())
      return token
    },
    userFor(token) {
      return sessions.get(String(token || '')) || ''
    },
    logout(token) {
      sessions.delete(String(token || ''))
    },
    dropUser(username) {
      const name = String(username || '').trim()
      for (const [token, user] of sessions) {
        if (user === name) sessions.delete(token)
      }
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/adminSessions.test.js`
Expected: PASS

---

### Task 3: 登录和用户接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Create: `server/test/adminAccounts.test.js`
- Create: `server/test/adminAuth.js`

**Interfaces:**
- Consumes: `createAdminUsers`, `createAdminSessions`
- Produces: `POST /api/admin/login`、`POST /api/admin/logout`、`GET/POST /api/admin/users`、`PUT/DELETE /api/admin/users/:username`；`createApp` 接收 `adminUsers`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminAuth.js`：

```javascript
export async function adminLogin(base, username = 'admin', password = 'admin') {
  const response = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json()
  return { response, body, headers: { authorization: `Bearer ${body.token}`, 'content-type': 'application/json' } }
}
```

创建 `server/test/adminAccounts.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
  })
  return { base: await listen(server), adminUsers }
}

test('admin login rejects a bad password and returns a session for admin admin', async () => {
  const { base } = await start()
  const bad = await adminLogin(base, 'admin', 'wrong')
  assert.equal(bad.response.status, 401)
  assert.equal(bad.body.error, '账户或密码不正确')
  const ok = await adminLogin(base)
  assert.equal(ok.response.status, 200)
  assert.equal(ok.body.username, 'admin')
  assert.equal(typeof ok.body.token, 'string')
})

test('logged-in admin can add, show, update, and delete users except admin', async () => {
  const { base } = await start()
  const denied = await fetch(base + '/api/admin/users')
  assert.equal(denied.status, 401)
  const { headers } = await adminLogin(base)
  const created = await fetch(base + '/api/admin/users', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: 'bob', password: 'secret' }),
  })
  assert.equal(created.status, 200)
  const listed = await fetch(base + '/api/admin/users', { headers })
  assert.deepEqual(await listed.json(), {
    users: [
      { username: 'admin', password: 'admin' },
      { username: 'bob', password: 'secret' },
    ],
  })
  const changed = await fetch(base + '/api/admin/users/bob', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ password: 'next' }),
  })
  assert.equal(changed.status, 200)
  const bob = await adminLogin(base, 'bob', 'next')
  assert.equal(bob.response.status, 200)
  const blocked = await fetch(base + '/api/admin/users/admin', { method: 'DELETE', headers })
  assert.equal(blocked.status, 400)
  assert.equal((await blocked.json()).error, 'admin 账户不能删除')
  const removed = await fetch(base + '/api/admin/users/bob', { method: 'DELETE', headers })
  assert.equal(removed.status, 200)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/adminAccounts.test.js`
Expected: FAIL，登录接口 404 或 `createApp` 还不接受 `adminUsers`

- [ ] **Step 3: Write minimal implementation**

在 `server/src/http.js` 增加：

```javascript
import { createAdminSessions } from './adminSessions.js'

function bearer(req) {
  const value = String(req.headers.authorization || '')
  return value.startsWith('Bearer ') ? value.slice(7) : ''
}
```

把 `createApp` 签名改为接收 `adminUsers = null`。在 `createApp` 内：

```javascript
const sessions = adminUsers ? createAdminSessions({ users: adminUsers }) : null
function currentAdmin(req) {
  return sessions?.userFor(bearer(req)) || ''
}
function requireAdmin(req, res) {
  if (!sessions) return 'admin'
  const user = currentAdmin(req)
  if (user) return user
  send(res, 401, { error: '请先登录' })
  return ''
}
```

在处理函数开头、静态页之前加入登录和用户路由：

```javascript
if (adminUsers && req.method === 'POST' && url.pathname === '/api/admin/login') {
  const body = await readBody(req)
  const token = sessions.login(body.username, body.password)
  if (!token) return send(res, 401, { error: '账户或密码不正确' })
  return send(res, 200, { token, username: String(body.username || '').trim() })
}
if (adminUsers && req.method === 'POST' && url.pathname === '/api/admin/logout') {
  sessions.logout(bearer(req))
  return send(res, 200, { ok: true })
}
if (adminUsers && url.pathname === '/api/admin/users' && req.method === 'GET') {
  if (!requireAdmin(req, res)) return
  return send(res, 200, { users: adminUsers.list() })
}
if (adminUsers && url.pathname === '/api/admin/users' && req.method === 'POST') {
  if (!requireAdmin(req, res)) return
  return send(res, 200, { users: adminUsers.add(await readBody(req)) })
}
const userPrefix = '/api/admin/users/'
if (adminUsers && url.pathname.startsWith(userPrefix) && req.method === 'PUT') {
  if (!requireAdmin(req, res)) return
  const username = decodeURIComponent(url.pathname.slice(userPrefix.length))
  const body = await readBody(req)
  adminUsers.setPassword(username, body.password)
  sessions.dropUser(username)
  return send(res, 200, { users: adminUsers.list() })
}
if (adminUsers && url.pathname.startsWith(userPrefix) && req.method === 'DELETE') {
  if (!requireAdmin(req, res)) return
  const username = decodeURIComponent(url.pathname.slice(userPrefix.length))
  adminUsers.remove(username)
  sessions.dropUser(username)
  return send(res, 200, { users: adminUsers.list() })
}
```

`http.js` 末尾已有 `send(res, error.status || 400, { error: error.message, ... })`。`createAdminUsers` 抛出的 `{ status: 400 }` 会按这个现有路径返回。

在 `server/src/index.js`：

```javascript
import { createAdminUsers } from './adminUsers.js'
const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
```

并把 `adminUsers` 传给 `createApp`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/adminAccounts.test.js`
Expected: PASS

---

### Task 4: 保护管理接口并更新旧测试

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/test/httpConfig.test.js`
- Modify: `server/test/broadcastSchedule.test.js`
- Modify: `server/test/liveHttp.test.js`
- Modify: `server/test/reportsHttp.test.js`
- Modify: `server/test/recordingCatalog.test.js`
- Modify: `server/test/funloomShop.test.js`
- Modify: `server/test/danmakuPrefHttp.test.js`

**Interfaces:**
- Consumes: `requireAdmin(req, res)`、`adminLogin(base)`
- Produces: 未登录访问 `/api/admin/*`、`POST /api/live`、`DELETE /api/live`、`POST /api/live/control` 返回 401

- [ ] **Step 1: Write the failing test**

在 `server/test/adminAccounts.test.js` 追加：

```javascript
test('admin routes and live start stay closed until login', async () => {
  const { base } = await start()
  assert.equal((await fetch(base + '/api/admin/schedule')).status, 401)
  assert.equal((await fetch(base + '/api/live')).status, 200)
  assert.equal((await fetch(base + '/api/live', { method: 'POST' })).status, 401)
  const { headers } = await adminLogin(base)
  assert.equal((await fetch(base + '/api/admin/schedule', { headers })).status, 200)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/adminAccounts.test.js --test-name-pattern "stay closed"`
Expected: FAIL，`/api/admin/schedule` 仍返回 200

- [ ] **Step 3: Write minimal implementation**

在 `http.js` 请求处理中，登录路由之后、其它 `/api/admin/` 之前：

```javascript
const adminLive = (req.method === 'POST' && url.pathname === '/api/live')
  || (req.method === 'DELETE' && url.pathname === '/api/live')
  || (req.method === 'POST' && url.pathname === '/api/live/control')
if (sessions && (url.pathname.startsWith('/api/admin/') || adminLive)) {
  if (!requireAdmin(req, res)) return
}
```

`POST /api/admin/login` 和 `POST /api/admin/logout` 必须排在这道检查前面。

更新旧测试：凡请求 `/api/admin/` 或后台开停播，先 `adminLogin(base)` 再带 `headers`。`createApp` 调用补上：

```javascript
adminUsers: createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
```

把 `live can start and stop without an admin token` 改成先登录再开停播，并改名为 `live start and stop need an admin session`。

`httpConfig.test.js` 里「without a token」的断言改为未登录 401、登录后 200。

- [ ] **Step 4: Run server tests**

Run: `npm test --prefix server`
Expected: PASS

---

### Task 5: 后台登录页和账户页

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `client/src/styles.css`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `client/test/api.test.js`

**Interfaces:**
- Consumes: 登录和用户接口
- Produces: 未登录登录页；已登录「账户」页签；`sessionStorage` 键 `live.admin.session`

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('admin opens on a login form and has an accounts tab', () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(html, /id="admin-login"/)
  assert.match(html, /id="tab-accounts"/)
  assert.match(html, /id="panel-accounts"/)
  assert.match(html, /账户或密码不正确/)
  assert.match(script, /live\.admin\.session/)
  assert.match(script, /\/api\/admin\/login/)
  assert.match(script, /\/api\/admin\/users/)
  assert.match(script, /admin 账户不能删除/)
})
```

把现有「管理口令」「id=token」相关断言保持不变。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js --test-name-pattern "accounts tab"`
Expected: FAIL，找不到 `id="admin-login"`

- [ ] **Step 3: Write minimal implementation**

`client/admin.html` 在 `.shell` 前增加：

```html
<form id="admin-login" class="admin-login">
  <h1>管理后台登录</h1>
  <label>账户 <input name="username" autocomplete="username" required /></label>
  <label>密码 <input name="password" type="password" autocomplete="current-password" required /></label>
  <p id="admin-login-error" class="mask">账户或密码不正确</p>
  <button type="submit">登录</button>
</form>
```

默认 `#admin-login-error` 先隐藏，登录失败再显示。`.shell` 初始 `hidden`。

页签增加：

```html
<button type="button" id="tab-accounts" role="tab" aria-selected="false" aria-controls="panel-accounts">账户</button>
<button type="button" id="admin-logout">退出登录</button>
```

面板：

```html
<div id="panel-accounts" role="tabpanel" hidden>
  <h2>账户</h2>
  <form id="account-create">
    <label>用户名 <input name="username" required /></label>
    <label>密码 <input name="password" required /></label>
    <button type="submit">新增用户</button>
  </form>
  <ul id="account-rows"></ul>
</div>
```

`client/src/admin.ts`：

- 用 `sessionStorage.getItem('live.admin.session')` 作为 token。
- `client()` 改为 `api('', () => sessionStorage.getItem('live.admin.session') || '')`。
- 启动时若无 token，只显示登录页；有 token 则请求 `/api/admin/users`，401 则回到登录页。
- 登录提交 `POST /api/admin/login`，成功后写入 session 并 `load()`。
- 账户页列出用户名和密码，提供修改密码；非 `admin` 显示删除。
- 删除当前登录用户后清 session 并回到登录页。
- 退出登录调用 `POST /api/admin/logout`。

`client/src/api.js` 增加 `loginAdmin`、`logoutAdmin`、`listUsers`、`createUser`、`saveUserPassword`、`deleteUser`。

`client/src/styles.css` 增加 `.admin-login`，让登录页居中。

- [ ] **Step 4: Run client tests and build**

Run: `node --test client/test/*.test.js`
Expected: PASS

Run: `npm run build --prefix client`
Expected: 构建成功

---

### Task 6: 全量验证

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

- [ ] **Step 1: Run all tests**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: PASS

- [ ] **Step 2: Verify in the browser**

打开本地 `/admin`：
- 未登录只看到登录页
- `admin` / `admin` 能进入
- 新增用户、查看密码、修改密码、删除普通用户
- `admin` 没有删除按钮
- 打开 `/watch` 不需要管理账户

---
