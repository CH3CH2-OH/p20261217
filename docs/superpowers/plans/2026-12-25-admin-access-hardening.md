# 管理后台访问加固 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台改到随机复杂路径，只允许本机和名单 IP 访问，连续登录失败 5 次锁定该 IP，并提供 443 反代示例。

**Architecture:** `data/adminAccess.json` 保存后台路径和允许 IP。直播服务在处理后台页面和 `/api/admin/*` 前先用现有 `loginIp()` 识别客户端 IP。登录锁定放在进程内存。开发时 Vite 读取同一份路径文件。公网由 Nginx 把 443 转到本机 3000。

**Tech Stack:** 现有 Node 直播服务、`readJson`/`writeJsonAtomic`、`loginIp`、管理页 TypeScript、Vite、`node:test`。

## Global Constraints

- 后台页面改到一条启动时生成的复杂路径。旧地址 `/admin` 和 `/admin.html` 一律返回 404。
- 新路径写入 `data/adminAccess.json`。该目录不进 git。服务启动时如果还没有路径，就生成一条，并在控制台打印完整后台地址。
- 路径格式为 `/m/` 加 24 位十六进制随机字符。
- 本机 `127.0.0.1` 和 `::1` 始终可以访问后台页面和 `/api/admin/*`。
- 其他 IP 必须出现在允许名单里。不在名单里时，后台页面和全部 `/api/admin/*`（包括登录）返回 404，正文与普通不存在页面相同。
- 允许名单为空时，只有本机能打开后台。
- 同一 IP 连续登录失败 5 次后锁定。锁定期间该 IP 即使密码正确也不能登录。服务重启后锁定解除。本机登录不受锁定影响。
- 锁定后再登录，返回 403 和「登录失败次数过多，请稍后再试」。
- 当前 IP 不是本机时，删除当前 IP 失败，提示「不能删除当前访问 IP」。
- 观众页、公开的 `GET /api/live`、Funloom 登录、WebSocket 和媒体请求不受这些限制。
- 开发时后台页面由 Vite 提供。IP 名单和登录锁定由直播服务在 `/api/admin/*` 上执行。生产环境的后台页面和接口都由直播服务检查 IP。
- 公网发布时，直播服务使用 `HOST=127.0.0.1` 启动。本地开发仍可用现有 `HOST`。
- 用户未要求时不提交 git。
- IP 识别沿用 `loginIp(req)`：直连是本机时才读取 `X-Forwarded-For`。测试里可用该头模拟远程 IP，因为 `listen()` 绑在 `127.0.0.1`。
- `createApp` 仅在传入 `adminAccess` 时启用路径隐藏和 IP 名单；仅在传入 `adminLockout` 时启用登录锁定。现有未传入这两项的测试保持原行为。`server/src/index.js` 必须传入这两项。

---

### Task 1: 后台路径和允许 IP 文件

**Files:**
- Create: `server/src/adminAccess.js`
- Create: `server/test/adminAccess.test.js`

**Interfaces:**
- Consumes: `readJson`、`writeJsonAtomic` from `server/src/atomicJson.js`
- Produces: `createAdminAccess({ file, randomPath })` with `path()`, `allowIps()`, `allowed(ip)`, `saveAllowIps(allowIps, currentIp)`, `snapshot(currentIp, lockedIps)`；`isLocalAdminIp(ip)`；`normalizeAdminIp(ip)`；`isAdminIp(ip)`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminAccess.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminAccess, isLocalAdminIp } from '../src/adminAccess.js'

function start(randomPath = () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-access-'))
  const file = path.join(root, 'adminAccess.json')
  return { file, access: createAdminAccess({ file, randomPath }) }
}

test('missing access file generates a complex admin path and empty allow list', () => {
  const { file, access } = start()
  assert.equal(access.path(), '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
  assert.deepEqual(access.allowIps(), [])
  assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).path, '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
})

test('saved path is reused on the next load', () => {
  const { file } = start()
  const again = createAdminAccess({ file, randomPath: () => '/m/bbbbbbbbbbbbbbbbbbbbbbbb' })
  assert.equal(again.path(), '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
})

test('localhost is always allowed and listed remote ips are allowed', () => {
  const { access } = start()
  assert.equal(isLocalAdminIp('127.0.0.1'), true)
  assert.equal(isLocalAdminIp('::1'), true)
  assert.equal(access.allowed('127.0.0.1'), true)
  assert.equal(access.allowed('::1'), true)
  assert.equal(access.allowed('203.0.113.8'), false)
  access.saveAllowIps([' 203.0.113.8 ', '::ffff:203.0.113.8'], '127.0.0.1')
  assert.deepEqual(access.allowIps(), ['203.0.113.8'])
  assert.equal(access.allowed('203.0.113.8'), true)
  assert.equal(access.allowed('198.51.100.4'), false)
})

test('saving allow ips rejects invalid values and refuses to drop the current remote ip', () => {
  const { access } = start()
  access.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  assert.throws(() => access.saveAllowIps(['not-an-ip'], '127.0.0.1'), /IP/)
  assert.throws(() => access.saveAllowIps([], '203.0.113.8'), /不能删除当前访问 IP/)
  access.saveAllowIps(['127.0.0.1', '::1'], '127.0.0.1')
  assert.deepEqual(access.allowIps(), [])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/adminAccess.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL with `Cannot find module` for `../src/adminAccess.js`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/adminAccess.js`：

```javascript
import { randomBytes } from 'node:crypto'
import net from 'node:net'
import { readJson, writeJsonAtomic } from './atomicJson.js'

export function normalizeAdminIp(value) {
  const ip = String(value || '').trim()
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip
}

export function isLocalAdminIp(value) {
  const ip = normalizeAdminIp(value)
  return ip === '127.0.0.1' || ip === '::1'
}

export function isAdminIp(value) {
  return net.isIP(normalizeAdminIp(value)) !== 0
}

function defaultPath() {
  return `/m/${randomBytes(12).toString('hex')}`
}

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 })
}

export function createAdminAccess({ file, randomPath = defaultPath }) {
  function read() {
    const raw = readJson(file, null)
    const savedPath = typeof raw?.path === 'string' && /^\/m\/[0-9a-f]{24}$/.test(raw.path) ? raw.path : ''
    const allowIps = Array.isArray(raw?.allowIps)
      ? [...new Set(raw.allowIps.map(normalizeAdminIp).filter((ip) => isAdminIp(ip) && !isLocalAdminIp(ip)))]
      : []
    if (savedPath) return { path: savedPath, allowIps }
    const next = { path: randomPath(), allowIps }
    writeJsonAtomic(file, next)
    return next
  }
  function write(next) {
    writeJsonAtomic(file, next)
    return next
  }
  read()
  return {
    path() {
      return read().path
    },
    allowIps() {
      return read().allowIps
    },
    allowed(ip) {
      const value = normalizeAdminIp(ip)
      return isLocalAdminIp(value) || read().allowIps.includes(value)
    },
    saveAllowIps(allowIps, currentIp) {
      if (!Array.isArray(allowIps)) fail('请填写 IP')
      const next = []
      for (const item of allowIps) {
        const ip = normalizeAdminIp(item)
        if (!ip) fail('请填写 IP')
        if (!isAdminIp(ip)) fail('IP 不正确')
        if (isLocalAdminIp(ip) || next.includes(ip)) continue
        next.push(ip)
      }
      const current = normalizeAdminIp(currentIp)
      if (!isLocalAdminIp(current) && read().allowIps.includes(current) && !next.includes(current)) {
        fail('不能删除当前访问 IP')
      }
      return write({ path: read().path, allowIps: next }).allowIps
    },
    snapshot(currentIp, lockedIps = []) {
      return {
        path: this.path(),
        allowIps: this.allowIps(),
        currentIp: normalizeAdminIp(currentIp),
        lockedIps: [...lockedIps],
      }
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/adminAccess.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 2: 登录失败锁定

**Files:**
- Create: `server/src/adminLockout.js`
- Create: `server/test/adminLockout.test.js`

**Interfaces:**
- Consumes: `normalizeAdminIp`、`isLocalAdminIp` from `server/src/adminAccess.js`
- Produces: `createAdminLockout()` with `fail(ip)`, `succeed(ip)`, `locked(ip)`, `lockedIps()`, `unlock(ip)`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminLockout.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import { createAdminLockout } from '../src/adminLockout.js'

test('five remote login failures lock the ip until unlock', () => {
  const lockout = createAdminLockout()
  for (let i = 0; i < 4; i += 1) lockout.fail('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), false)
  lockout.fail('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), true)
  assert.deepEqual(lockout.lockedIps(), ['203.0.113.8'])
  lockout.unlock('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), false)
  assert.deepEqual(lockout.lockedIps(), [])
})

test('successful login clears failures and localhost never locks', () => {
  const lockout = createAdminLockout()
  lockout.fail('203.0.113.8')
  lockout.succeed('203.0.113.8')
  for (let i = 0; i < 4; i += 1) lockout.fail('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), false)
  for (let i = 0; i < 6; i += 1) lockout.fail('127.0.0.1')
  assert.equal(lockout.locked('127.0.0.1'), false)
  assert.deepEqual(lockout.lockedIps(), [])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/adminLockout.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL with `Cannot find module` for `../src/adminLockout.js`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/adminLockout.js`：

```javascript
import { isLocalAdminIp, normalizeAdminIp } from './adminAccess.js'

export function createAdminLockout() {
  const states = new Map()
  function stateFor(ip) {
    const key = normalizeAdminIp(ip)
    if (!states.has(key)) states.set(key, { fails: 0, locked: false })
    return states.get(key)
  }
  return {
    fail(ip) {
      if (isLocalAdminIp(ip)) return
      const state = stateFor(ip)
      if (state.locked) return
      state.fails += 1
      if (state.fails >= 5) state.locked = true
    },
    succeed(ip) {
      states.delete(normalizeAdminIp(ip))
    },
    locked(ip) {
      if (isLocalAdminIp(ip)) return false
      return Boolean(states.get(normalizeAdminIp(ip))?.locked)
    },
    lockedIps() {
      return [...states.entries()].filter(([, state]) => state.locked).map(([ip]) => ip)
    },
    unlock(ip) {
      states.delete(normalizeAdminIp(ip))
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/adminLockout.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 3: 隐藏后台路径并按 IP 拦截

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/test/static.test.js`
- Create: `server/test/adminAccessHttp.test.js`

**Interfaces:**
- Consumes: `createAdminAccess`、`loginIp`
- Produces: `createApp({ adminAccess })`；未授权后台请求返回 404 `{ error: 'not found' }`；生产环境 `/admin` 与 `/admin.html` 返回 404；新路径对允许 IP 返回 `admin.html`

- [ ] **Step 1: Write the failing tests**

把 `server/test/static.test.js` 里第一个测试改成：

```javascript
test('admin path serves the built html', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.writeFileSync(path.join(root, 'admin.html'), '<p>admin</p>')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminAccess = {
    path: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
    allowed: () => true,
  }
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
    adminAccess,
  })
  const base = await listen(server)
  assert.equal((await fetch(base + '/admin')).status, 404)
  assert.equal((await fetch(base + '/admin.html')).status, 404)
  const response = await fetch(base + '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
  assert.equal(await response.text(), '<p>admin</p>')
  server.close()
})
```

创建 `server/test/adminAccessHttp.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminAccess } from '../src/adminAccess.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.writeFileSync(path.join(root, 'admin.html'), '<p>admin</p>')
  fs.writeFileSync(path.join(root, 'watch.html'), '<p>watch</p>')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminAccess = createAdminAccess({
    file: path.join(root, 'data', 'adminAccess.json'),
    randomPath: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
  })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
    adminUsers,
    adminAccess,
  })
  return { base: await listen(server), adminAccess }
}

test('unknown remote ip cannot open admin pages or admin apis', async () => {
  const { base } = await start()
  const remote = { headers: { 'x-forwarded-for': '203.0.113.8' } }
  assert.equal((await fetch(base + '/m/aaaaaaaaaaaaaaaaaaaaaaaa', remote)).status, 404)
  assert.equal((await fetch(base + '/api/admin/login', { method: 'POST', headers: { ...remote.headers, 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin' }) })).status, 404)
  assert.equal((await fetch(base + '/watch')).status, 200)
  assert.equal((await fetch(base + '/api/live')).status, 200)
})

test('localhost and allowlisted remote ip can open the new admin path', async () => {
  const { base, adminAccess } = await start()
  assert.equal(await (await fetch(base + adminAccess.path())).text(), '<p>admin</p>')
  adminAccess.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  const remote = await fetch(base + adminAccess.path(), { headers: { 'x-forwarded-for': '203.0.113.8' } })
  assert.equal(await remote.text(), '<p>admin</p>')
  const login = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' },
    body: JSON.stringify({ username: 'admin', password: 'admin' }),
  })
  assert.equal(login.status, 200)
  const local = await adminLogin(base)
  assert.equal(local.response.status, 200)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/static.test.js test/adminAccessHttp.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL。`/admin` 仍返回后台 HTML，或 `createApp` 还不认识 `adminAccess`。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/http.js` 的 `createApp` 参数中增加 `adminAccess = null`。在解析 `url` 之后、处理登录之前加入：

```javascript
      const clientIp = loginIp(req)
      const adminPage = url.pathname === '/admin' || url.pathname === '/admin.html' || (adminAccess && url.pathname === adminAccess.path())
      if (adminAccess && (adminPage || url.pathname.startsWith('/api/admin/'))) {
        if (!adminAccess.allowed(clientIp)) return send(res, 404, { error: 'not found' })
      }
      if (adminAccess && (url.pathname === '/admin' || url.pathname === '/admin.html')) {
        return send(res, 404, { error: 'not found' })
      }
```

把静态页映射改成：

```javascript
        const pages = {
          '/watch': 'watch.html',
          '/dlm': 'dlm.html',
          '/': 'watch.html',
          ...(adminAccess ? { [adminAccess.path()]: 'admin.html' } : { '/admin': 'admin.html' }),
        }
```

在 `server/src/index.js` 增加：

```javascript
import { createAdminAccess } from './adminAccess.js'
```

```javascript
const adminAccess = createAdminAccess({ file: path.join(root, 'data', 'adminAccess.json') })
```

把 `adminAccess` 传入 `createApp`。在 `server.listen` 回调里现有日志之后增加：

```javascript
  console.log(`管理后台 http://127.0.0.1:${port}${adminAccess.path()}`)
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/static.test.js test/adminAccessHttp.test.js test/adminAccounts.test.js test/adminLoginLogsHttp.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS。未传入 `adminAccess` 的旧测试仍可通过。

---

### Task 4: 登录失败锁定接到登录接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Create: `server/test/adminLockoutHttp.test.js`

**Interfaces:**
- Consumes: `createAdminLockout`、`loginIp`
- Produces: 远程 IP 连续失败 5 次后，`POST /api/admin/login` 返回 403 `{ error: '登录失败次数过多，请稍后再试' }`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminLockoutHttp.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminAccess } from '../src/adminAccess.js'
import { createAdminLockout } from '../src/adminLockout.js'
import { createAdminLoginLogs } from '../src/adminLoginLogs.js'
import { createApp, listen } from '../src/http.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminAccess = createAdminAccess({ file: path.join(root, 'data', 'adminAccess.json') })
  adminAccess.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  const adminLockout = createAdminLockout()
  const adminLoginLogs = createAdminLoginLogs({ file: path.join(root, 'data', 'adminLoginLogs.json') })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminAccess,
    adminLockout,
    adminLoginLogs,
  })
  return { base: await listen(server), adminLockout }
}

function login(base, password, ip) {
  return fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) },
    body: JSON.stringify({ username: 'admin', password }),
  })
}

test('five remote failures lock login until unlock', async () => {
  const { base, adminLockout } = await start()
  for (let i = 0; i < 5; i += 1) {
    const failed = await login(base, 'wrong', '203.0.113.8')
    assert.equal(failed.status, 401)
  }
  const locked = await login(base, 'admin', '203.0.113.8')
  assert.equal(locked.status, 403)
  assert.equal((await locked.json()).error, '登录失败次数过多，请稍后再试')
  adminLockout.unlock('203.0.113.8')
  const opened = await login(base, 'admin', '203.0.113.8')
  assert.equal(opened.status, 200)
})

test('localhost is not locked after repeated failures', async () => {
  const { base } = await start()
  for (let i = 0; i < 6; i += 1) {
    const failed = await login(base, 'wrong')
    assert.equal(failed.status, 401)
  }
  const opened = await login(base, 'admin')
  assert.equal(opened.status, 200)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/adminLockoutHttp.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL。第 6 次远程登录仍返回 401 或 200，而不是 403。

- [ ] **Step 3: Write minimal implementation**

`createApp` 增加参数 `adminLockout = null`。把登录处理改成：

```javascript
      if (adminUsers && req.method === 'POST' && url.pathname === '/api/admin/login') {
        const body = await readBody(req)
        const username = String(body.username || '').trim()
        const ip = loginIp(req)
        if (adminLockout?.locked(ip)) {
          adminLoginLogs?.record({ username, ok: false, ip })
          return send(res, 403, { error: '登录失败次数过多，请稍后再试' })
        }
        const token = sessions.login(body.username, body.password)
        adminLoginLogs?.record({ username, ok: Boolean(token), ip })
        if (!token) {
          adminLockout?.fail(ip)
          return send(res, 401, { error: '账户或密码不正确' })
        }
        adminLockout?.succeed(ip)
        return send(res, 200, { token, username })
      }
```

在 `server/src/index.js` 创建并传入：

```javascript
import { createAdminLockout } from './adminLockout.js'
const adminLockout = createAdminLockout()
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/adminLockoutHttp.test.js test/adminAccounts.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 5: 允许名单和解除锁定接口

**Files:**
- Modify: `server/src/http.js`
- Create: `server/test/adminAccessApi.test.js`

**Interfaces:**
- Consumes: `adminAccess.snapshot`、`adminAccess.saveAllowIps`、`adminLockout.lockedIps`、`adminLockout.unlock`、`requireAdmin`、`loginIp`
- Produces: `GET /api/admin/access`、`PUT /api/admin/access`、`POST /api/admin/access/unlock`

- [ ] **Step 1: Write the failing test**

创建 `server/test/adminAccessApi.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminAccess } from '../src/adminAccess.js'
import { createAdminLockout } from '../src/adminLockout.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminAccess = createAdminAccess({
    file: path.join(root, 'data', 'adminAccess.json'),
    randomPath: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
  })
  const adminLockout = createAdminLockout()
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminAccess,
    adminLockout,
  })
  return { base: await listen(server), adminAccess, adminLockout }
}

test('logged-in admin can read and save allow ips and unlock a locked ip', async () => {
  const { base, adminLockout } = await start()
  assert.equal((await fetch(base + '/api/admin/access')).status, 401)
  const { headers } = await adminLogin(base)
  const listed = await fetch(base + '/api/admin/access', { headers })
  assert.equal(listed.status, 200)
  assert.deepEqual(await listed.json(), {
    path: '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
    allowIps: [],
    currentIp: '127.0.0.1',
    lockedIps: [],
  })
  const saved = await fetch(base + '/api/admin/access', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ allowIps: ['203.0.113.8'] }),
  })
  assert.equal(saved.status, 200)
  assert.deepEqual((await saved.json()).allowIps, ['203.0.113.8'])
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  const unlocked = await fetch(base + '/api/admin/access/unlock', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ip: '203.0.113.8' }),
  })
  assert.equal(unlocked.status, 200)
  assert.deepEqual((await unlocked.json()).lockedIps, [])
})

test('saving allow ips rejects invalid ip and dropping the current remote ip', async () => {
  const { base, adminAccess } = await start()
  adminAccess.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  const login = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' },
    body: JSON.stringify({ username: 'admin', password: 'admin' }),
  })
  const token = (await login.json()).token
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' }
  const bad = await fetch(base + '/api/admin/access', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ allowIps: ['nope'] }),
  })
  assert.equal(bad.status, 400)
  const dropped = await fetch(base + '/api/admin/access', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ allowIps: [] }),
  })
  assert.equal(dropped.status, 400)
  assert.equal((await dropped.json()).error, '不能删除当前访问 IP')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/adminAccessApi.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL。`GET /api/admin/access` 返回 404 或 401 以外的未实现结果；已登录时应先失败在 404。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/http.js` 登录处理之后、通用 `requireAdmin` 拦截之前加入：

```javascript
      if (adminAccess && req.method === 'GET' && url.pathname === '/api/admin/access') {
        if (!requireAdmin(req, res)) return
        return send(res, 200, adminAccess.snapshot(loginIp(req), adminLockout?.lockedIps() || []))
      }
      if (adminAccess && req.method === 'PUT' && url.pathname === '/api/admin/access') {
        if (!requireAdmin(req, res)) return
        const body = await readBody(req)
        adminAccess.saveAllowIps(body.allowIps, loginIp(req))
        return send(res, 200, adminAccess.snapshot(loginIp(req), adminLockout?.lockedIps() || []))
      }
      if (adminAccess && req.method === 'POST' && url.pathname === '/api/admin/access/unlock') {
        if (!requireAdmin(req, res)) return
        const body = await readBody(req)
        adminLockout?.unlock(body.ip)
        return send(res, 200, adminAccess.snapshot(loginIp(req), adminLockout?.lockedIps() || []))
      }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/adminAccessApi.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 6: 管理员页维护名单和锁定

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `GET/PUT /api/admin/access`、`POST /api/admin/access/unlock`
- Produces: 「管理员」页上的允许 IP 列表、当前 IP、锁定 IP 列表

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 增加：

```javascript
test('admin accounts tab manages allow ips and locked ips', () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const api = fs.readFileSync(new URL('../src/api.js', import.meta.url), 'utf8')
  const panel = html.slice(html.indexOf('id="panel-accounts"'), html.indexOf('id="room-dialog"'))
  assert.match(panel, /允许访问的 IP/)
  assert.match(panel, /id="admin-current-ip"/)
  assert.match(panel, /本机始终可以访问/)
  assert.match(panel, /id="admin-allow-ip"/)
  assert.match(panel, /id="admin-allow-rows"/)
  assert.match(panel, /已锁定的 IP/)
  assert.match(panel, /id="admin-locked-empty"/)
  assert.match(panel, /暂无锁定 IP/)
  assert.match(panel, /id="admin-locked-rows"/)
  assert.match(api, /\/api\/admin\/access/)
  assert.match(api, /\/api\/admin\/access\/unlock/)
  assert.match(script, /不能删除当前访问 IP/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/watchMarkup.test.js`

Working directory: `D:\workspace\project\p20261217\client`

Expected: FAIL。页面还没有「允许访问的 IP」。

- [ ] **Step 3: Write minimal implementation**

在 `client/admin.html` 的 `#login-log-rows` 后面加入：

```html
        <h3>允许访问的 IP</h3>
        <p>当前 IP：<span id="admin-current-ip"></span></p>
        <p class="mask">本机始终可以访问，不用写进名单。</p>
        <form id="admin-allow-form">
          <label>IP <input id="admin-allow-ip" name="ip" required /></label>
          <button type="submit">加入名单</button>
        </form>
        <ul id="admin-allow-rows"></ul>
        <h3>已锁定的 IP</h3>
        <p id="admin-locked-empty" hidden>暂无锁定 IP</p>
        <ul id="admin-locked-rows"></ul>
```

在 `client/src/api.js` 的返回对象中增加：

```javascript
    getAdminAccess: () => request('/api/admin/access'),
    saveAdminAccess: (allowIps) => request('/api/admin/access', { method: 'PUT', body: JSON.stringify({ allowIps }) }),
    unlockAdminIp: (ip) => request('/api/admin/access/unlock', { method: 'POST', body: JSON.stringify({ ip }) }),
```

在 `client/src/admin.ts` 增加对应节点查询，并实现：

```javascript
const adminCurrentIp = document.querySelector<HTMLElement>('#admin-current-ip')!
const adminAllowForm = document.querySelector<HTMLFormElement>('#admin-allow-form')!
const adminAllowIp = document.querySelector<HTMLInputElement>('#admin-allow-ip')!
const adminAllowRows = document.querySelector<HTMLElement>('#admin-allow-rows')!
const adminLockedEmpty = document.querySelector<HTMLElement>('#admin-locked-empty')!
const adminLockedRows = document.querySelector<HTMLElement>('#admin-locked-rows')!

async function loadAdminAccess() {
  const body = await client().getAdminAccess()
  adminCurrentIp.textContent = body.currentIp || ''
  adminAllowRows.replaceChildren()
  for (const ip of body.allowIps || []) {
    const row = document.createElement('li')
    const text = document.createElement('span')
    text.textContent = ip
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = '删除'
    remove.addEventListener('click', () => {
      const next = (body.allowIps || []).filter((item: string) => item !== ip)
      client().saveAdminAccess(next).then(async () => {
        await loadAdminAccess()
        showNote('允许 IP 已更新')
      }).catch(showError)
    })
    row.append(text, remove)
    adminAllowRows.append(row)
  }
  const locked = body.lockedIps || []
  adminLockedRows.replaceChildren()
  adminLockedEmpty.hidden = locked.length > 0
  for (const ip of locked) {
    const row = document.createElement('li')
    const text = document.createElement('span')
    text.textContent = ip
    const unlock = document.createElement('button')
    unlock.type = 'button'
    unlock.textContent = '解除锁定'
    unlock.addEventListener('click', () => {
      client().unlockAdminIp(ip).then(async () => {
        await loadAdminAccess()
        showNote('已解除锁定')
      }).catch(showError)
    })
    row.append(text, unlock)
    adminLockedRows.append(row)
  }
}
```

`loadAccounts()` 末尾在 `loadLoginLogs()` 之后调用 `await loadAdminAccess()`。

```javascript
adminAllowForm.addEventListener('submit', (event) => {
  event.preventDefault()
  client().getAdminAccess().then((body) => {
    const next = [...(body.allowIps || []), adminAllowIp.value]
    return client().saveAdminAccess(next)
  }).then(async () => {
    adminAllowForm.reset()
    await loadAdminAccess()
    showNote('允许 IP 已更新')
  }).catch(showError)
})
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchMarkup.test.js`

Working directory: `D:\workspace\project\p20261217\client`

Expected: PASS

---

### Task 7: 开发服务器识别新后台路径

**Files:**
- Modify: `client/vite.config.ts`

**Interfaces:**
- Consumes: `data/adminAccess.json` 的 `path`
- Produces: 开发时访问该路径返回 `admin.html`；`/admin` 不作为后台入口

- [ ] **Step 1: Write the failing check**

确认 `client/vite.config.ts` 还没有读取 `adminAccess.json`。实现后用下面步骤手工核对；本任务以配置代码包含路径读取为准。

- [ ] **Step 2: Implement Vite path rewrite**

把 `client/vite.config.ts` 改成读取或生成路径，并在现有 `live-pages` 插件里改写：

```typescript
import fs from 'node:fs'
import path from 'node:path'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

const apiOrigin = process.env.LIVE_API_ORIGIN || 'http://127.0.0.1:3000'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const accessFile = path.join(root, 'data', 'adminAccess.json')

function adminPagePath() {
  try {
    const saved = JSON.parse(fs.readFileSync(accessFile, 'utf8'))
    if (typeof saved?.path === 'string' && /^\/m\/[0-9a-f]{24}$/.test(saved.path)) return saved.path
  } catch {}
  const next = { path: `/m/${randomBytes(12).toString('hex')}`, allowIps: [] }
  fs.mkdirSync(path.dirname(accessFile), { recursive: true })
  fs.writeFileSync(accessFile, JSON.stringify(next, null, 2) + '\n')
  return next.path
}

function keepQuery(url, page) {
  const query = url.includes('?') ? url.slice(url.indexOf('?')) : ''
  return page + query
}

export default defineConfig({
  build: {
    target: 'es2022',
    rollupOptions: {
      input: {
        admin: 'admin.html',
        watch: 'watch.html',
        dlm: 'dlm.html',
      },
    },
  },
  server: {
    host: true,
    allowedHosts: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': apiOrigin,
      '/media': apiOrigin,
      '/ws': {
        target: apiOrigin.replace(/^http/, 'ws'),
        ws: true,
        configure(proxy) {
          proxy.on('proxyReqWs', (proxyReq, req) => {
            const forwarded = req.headers['x-forwarded-for']
            const ip = (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) || req.socket.remoteAddress || ''
            if (ip) proxyReq.setHeader('x-forwarded-for', ip)
          })
        },
      },
    },
  },
  plugins: [{
    name: 'live-pages',
    configureServer(server) {
      const pagePath = adminPagePath()
      server.middlewares.use((req, _res, next) => {
        const url = req.url || ''
        if (url === '/dlm' || url.startsWith('/dlm?')) req.url = keepQuery(url, '/dlm.html')
        if (url === pagePath || url.startsWith(pagePath + '?')) req.url = keepQuery(url, '/admin.html')
        next()
      })
    },
  }],
})
```

- [ ] **Step 3: Verify the config contains the new path lookup**

确认 `client/vite.config.ts` 含有 `adminAccess.json`、`/admin.html`，并且会把生成路径改写到后台页。

---

### Task 8: 反代示例和控制台地址

**Files:**
- Create: `deploy/nginx-live.example.conf`
- Modify: `server/src/index.js`（若 Task 3 已打印后台地址，这里只核对）

**Interfaces:**
- Consumes: 本机 `127.0.0.1:3000`、`adminAccess.path()`
- Produces: Nginx 示例，公网 443 反代到本机 3000，并传递真实访客 IP

- [ ] **Step 1: Add the reverse proxy example**

创建 `deploy/nginx-live.example.conf`：

```nginx
server {
  listen 80;
  server_name live.example.com;
  return 301 https://$host$request_uri;
}

server {
  listen 443 ssl;
  server_name live.example.com;

  ssl_certificate     /etc/nginx/certs/live.example.com.fullchain.pem;
  ssl_certificate_key /etc/nginx/certs/live.example.com.key;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
  }
}
```

- [ ] **Step 2: Confirm startup log prints the admin path**

确认 `server/src/index.js` 在监听成功后打印 `管理后台 http://127.0.0.1:${port}${adminAccess.path()}`。

- [ ] **Step 3: Run full verification**

Run: `npm test`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

Run: `node --test test/watchMarkup.test.js`

Working directory: `D:\workspace\project\p20261217\client`

Expected: PASS

Run: `npm run build`

Working directory: `D:\workspace\project\p20261217\client`

Expected: 构建成功，生成 `client/dist/admin.html`
