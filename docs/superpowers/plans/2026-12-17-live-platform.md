# 直播平台 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 搭一个单房间直播服务和浏览器客户端：管理后台配置 Guhwoo 与 Funloom 登录参数，主播开播停播，观众用 WHEP 观看并用 Funloom 宿主身份评论。

**Architecture:** Node 服务把配置写在 `data/`，用文档中的 Guhwoo REST 和控制 WebSocket 维持唯一一场会话，并用 `ws` 把事件转给浏览器。Vite 多页客户端里，管理后台只校验 `ADMIN_TOKEN`；主播页和观众页先读公开的 `appId`，再调用 `@funloom/sdk/hosted`。

**Tech Stack:** Node 24（要求不低于 Node 18）、`node:test`、`ws`、Vite、TypeScript 页面、`@funloom/sdk`。

## Global Constraints

- 同一时间只有一场，状态仅为 `idle`、`starting`、`live`、`closing`。
- 浏览器拿不到完整 Guhwoo 密钥和 `control_url`。管理接口的密钥掩码为 `••••` 加末 4 位。
- 玩家登录只用 `@funloom/sdk/hosted` 的 `connectHostedGame({ appId, hostOrigin, timeoutMs: 10_000 })` 和 `game.user.get()`。`hostOrigin` 为空则不传。
- 管理后台不调用 Funloom SDK。
- 不实现外部 OAuth、`appSecret`、授权码兑换、云存档、道具、钱包、充值、Funloom AI、RTMP、主播页视频。
- 开播正文只有 `playerId`、`nickname`、`avatarUrl`。角色参数来自已保存配置。
- 创建会话的服务端边界使用 camelCase：`character`、`brain: "hosted"`、`language: "zh"`、`aspectRatio`。发给 Guhwoo REST 时再写成文档中的 snake_case。
- Guhwoo 402、429、503 原样返回，房间保持 `idle`。创建成功但就绪失败时关闭会话并返回 502。
- 评论去掉空白后为空，或超过 200 个 Unicode 码点，拒绝且不转发。
- 控制连接重连间隔为 1 秒、2 秒、4 秒，最多 3 次。
- `data/funloom.json`、`data/guhwoo.json`、根目录 `funloom.config.json` 不进 git。
- 2026-12-17 公共 npm 上 `guhwoo` 返回 404。本计划按 https://guhwoo.com/docs 的 REST 与控制通道实现网关，不把不存在的包写进依赖。

---

## File structure

- `server/src/atomicJson.js`：原子写 JSON。
- `server/src/configStore.js`：校验并读写两份配置，生成 `funloom.config.json`。
- `server/src/liveRoom.js`：单房间状态机，不直接访问网络。
- `server/src/guhwoo.js`：Guhwoo REST、声音列表、控制 WebSocket。
- `server/src/hub.js`：浏览器 WebSocket 与房间事件。
- `server/src/http.js`：HTTP 路由与 CORS。
- `server/src/index.js`：进程入口、静态文件、退出时关播。
- `client/src/api.js`：请求与错误文案。
- `client/src/pages.ts`：三个页面的 DOM 行为。
- `client/admin.html`、`client/host.html`、`client/watch.html`：入口。

### Task 1: 配置存储

**Files:**
- Create: `.gitignore`
- Create: `server/package.json`
- Create: `server/src/atomicJson.js`
- Create: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 无。
- Produces: `maskApiKey(apiKey: string | null): string | null`；`createConfigStore({ dataDir, projectRoot })`，方法 `saveFunloom`、`publicFunloom`、`adminFunloom`、`saveGuhwoo`、`publicGuhwoo`、`adminGuhwoo`、`loadGuhwoo`。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore, maskApiKey } from '../src/configStore.js'

test('maskApiKey keeps the last four characters', () => {
  assert.equal(maskApiKey(null), null)
  assert.equal(maskApiKey('gw_live_abcd'), '••••abcd')
})

test('funloom save writes both files and public view hides base urls', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.deepEqual(store.publicFunloom(), { configured: false, appId: null, hostOrigin: null })
  const saved = store.saveFunloom({
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  })
  assert.equal(saved.configured, true)
  assert.deepEqual(store.publicFunloom(), { configured: true, appId: 'app-1', hostOrigin: '' })
  const cli = JSON.parse(fs.readFileSync(path.join(root, 'funloom.config.json'), 'utf8'))
  assert.deepEqual(cli, {
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
  })
})

test('funloom validation names the bad field', () => {
  const store = createConfigStore({ dataDir: os.tmpdir(), projectRoot: os.tmpdir() })
  assert.throws(() => store.saveFunloom({ appId: '', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /appId/)
  assert.throws(() => store.saveFunloom({ appId: 'a', apiBaseUrl: 'ftp://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /apiBaseUrl/)
  assert.throws(() => store.saveFunloom({ appId: 'a', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: 'http://h/path' }), /hostOrigin/)
})

test('guhwoo save masks the key and an empty key keeps the old one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    aspectRatio: '9:16',
  })
  assert.equal(store.adminGuhwoo().apiKeyMask, '••••cret')
  assert.equal(store.publicGuhwoo().configured, true)
  assert.equal('apiKey' in store.publicGuhwoo(), false)
  store.saveGuhwoo({
    apiKey: '',
    image: 'https://example.com/b.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
  })
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
  assert.equal(store.loadGuhwoo().image, 'https://example.com/b.png')
  assert.equal(store.loadGuhwoo().aspectRatio, 'auto')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test server/test/configStore.test.js`

Expected: FAIL，找不到 `../src/configStore.js`。

- [ ] **Step 3: 写实现**

`.gitignore`：

```
node_modules/
dist/
data/
funloom.config.json
```

`server/package.json`：

```json
{
  "name": "live-server",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test test/*.test.js"
  },
  "dependencies": {
    "ws": "^8.18.3"
  }
}
```

`server/src/atomicJson.js`：

```js
import fs from 'node:fs'
import path from 'node:path'

export function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n')
  try {
    if (fs.existsSync(file)) fs.rmSync(file)
    fs.renameSync(tmp, file)
  } catch {
    fs.copyFileSync(tmp, file)
    fs.rmSync(tmp, { force: true })
  }
}

export function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
```

`server/src/configStore.js`：

```js
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

export function maskApiKey(apiKey) {
  if (!apiKey) return null
  return `••••${apiKey.slice(-4)}`
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function codePoints(value) {
  return [...value].length
}

function httpUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

function httpsUrl(value) {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

function originOnly(value) {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.origin === value
  } catch {
    return false
  }
}

export function createConfigStore({ dataDir, projectRoot }) {
  const funloomFile = path.join(dataDir, 'funloom.json')
  const guhwooFile = path.join(dataDir, 'guhwoo.json')
  const emptyFunloom = { appId: '', apiBaseUrl: '', frontendBaseUrl: '', hostOrigin: '' }
  const emptyGuhwoo = { apiKey: '', image: '', description: '', voice: '', persona: '', aspectRatio: 'auto' }

  function loadFunloom() {
    return { ...emptyFunloom, ...readJson(funloomFile, {}) }
  }
  function loadGuhwoo() {
    return { ...emptyGuhwoo, ...readJson(guhwooFile, {}) }
  }
  function funloomReady(value) {
    return Boolean(value.appId && httpUrl(value.apiBaseUrl) && httpUrl(value.frontendBaseUrl))
  }
  function guhwooReady(value) {
    return Boolean(value.apiKey && httpsUrl(value.image) && value.description && value.voice && value.persona)
  }

  return {
    loadGuhwoo,
    publicFunloom() {
      const value = loadFunloom()
      if (!funloomReady(value)) return { configured: false, appId: null, hostOrigin: null }
      return { configured: true, appId: value.appId, hostOrigin: value.hostOrigin }
    },
    adminFunloom() {
      const value = loadFunloom()
      return { ...value, configured: funloomReady(value) }
    },
    saveFunloom(input) {
      const value = {
        appId: text(input?.appId),
        apiBaseUrl: text(input?.apiBaseUrl),
        frontendBaseUrl: text(input?.frontendBaseUrl),
        hostOrigin: text(input?.hostOrigin),
      }
      if (!value.appId || codePoints(value.appId) > 128) throw new Error('appId')
      if (!httpUrl(value.apiBaseUrl)) throw new Error('apiBaseUrl')
      if (!httpUrl(value.frontendBaseUrl)) throw new Error('frontendBaseUrl')
      if (value.hostOrigin && !originOnly(value.hostOrigin)) throw new Error('hostOrigin')
      writeJsonAtomic(funloomFile, value)
      writeJsonAtomic(path.join(projectRoot, 'funloom.config.json'), {
        appId: value.appId,
        apiBaseUrl: value.apiBaseUrl,
        frontendBaseUrl: value.frontendBaseUrl,
      })
      return this.adminFunloom()
    },
    publicGuhwoo() {
      const value = loadGuhwoo()
      const configured = guhwooReady(value)
      return {
        configured,
        image: configured ? value.image : null,
        description: configured ? value.description : null,
        voice: configured ? value.voice : null,
        persona: configured ? value.persona : null,
        aspectRatio: configured ? value.aspectRatio : null,
        language: 'zh',
        brain: 'hosted',
      }
    },
    adminGuhwoo() {
      return { ...this.publicGuhwoo(), apiKeyMask: maskApiKey(loadGuhwoo().apiKey) }
    },
    saveGuhwoo(input) {
      const existing = loadGuhwoo()
      const aspectRatio = text(input?.aspectRatio) || 'auto'
      const value = {
        apiKey: text(input?.apiKey) || existing.apiKey,
        image: text(input?.image),
        description: text(input?.description),
        voice: text(input?.voice),
        persona: text(input?.persona),
        aspectRatio,
      }
      if (!value.apiKey) throw new Error('apiKey')
      if (!httpsUrl(value.image)) throw new Error('image')
      if (codePoints(value.description) < 1 || codePoints(value.description) > 300) throw new Error('description')
      if (codePoints(value.voice) < 1 || codePoints(value.voice) > 200) throw new Error('voice')
      if (codePoints(value.persona) < 1 || codePoints(value.persona) > 500) throw new Error('persona')
      if (!['auto', '9:16', '16:9'].includes(value.aspectRatio)) throw new Error('aspectRatio')
      writeJsonAtomic(guhwooFile, value)
      return this.adminGuhwoo()
    },
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `npm install --prefix server && node --test server/test/configStore.test.js`

Expected: PASS，4 tests。

- [ ] **Step 5: Commit**

```bash
git add .gitignore server/package.json server/package-lock.json server/src/atomicJson.js server/src/configStore.js server/test/configStore.test.js
git commit -m "feat: store Funloom and Guhwoo admin config"
```

### Task 2: 配置 HTTP

**Files:**
- Create: `server/src/http.js`
- Test: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: Task 1 的 `createConfigStore`。
- Produces: `createApp({ store, adminToken, allowedOrigins, room, voices, assetsDir })` 返回 `http.Server`。本任务的 `room` 和 `voices` 可以先不挂直播路由；函数签名固定为这些字段。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createApp, listen } from '../src/http.js'

function app() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  return listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
  }))
}

test('admin funloom routes require the token and then publish appId', async () => {
  const base = await app()
  const denied = await fetch(base + '/api/admin/funloom')
  assert.equal(denied.status, 401)
  const saved = await fetch(base + '/api/admin/funloom', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({
      appId: 'app-1',
      apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn',
      hostOrigin: '',
    }),
  })
  assert.equal(saved.status, 200)
  const pub = await fetch(base + '/api/funloom')
  assert.deepEqual(await pub.json(), { configured: true, appId: 'app-1', hostOrigin: '' })
})

test('guhwoo admin response never contains the full key', async () => {
  const base = await app()
  const saved = await fetch(base + '/api/admin/config', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({
      apiKey: 'gw_live_secret',
      image: 'https://example.com/a.png',
      description: '外貌',
      voice: '声音',
      persona: '人设',
      aspectRatio: 'auto',
    }),
  })
  const body = await saved.json()
  assert.equal(body.apiKeyMask, '••••cret')
  assert.equal(JSON.stringify(body).includes('gw_live_secret'), false)
  const pub = await (await fetch(base + '/api/guhwoo')).json()
  assert.equal(pub.configured, true)
  assert.equal(pub.language, 'zh')
  assert.equal(pub.brain, 'hosted')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test server/test/httpConfig.test.js`

Expected: FAIL，找不到 `../src/http.js`。

- [ ] **Step 3: 写实现**

`server/src/http.js`：

```js
import http from 'node:http'
import { timingSafeEqual } from 'node:crypto'

function authorized(req, adminToken) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!adminToken || !token) return false
  const left = Buffer.from(token)
  const right = Buffer.from(adminToken)
  return left.length === right.length && timingSafeEqual(left, right)
}

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function applyCors(req, res, allowedOrigins) {
  const origin = req.headers.origin
  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('access-control-allow-origin', origin)
    res.setHeader('vary', 'Origin')
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,DELETE,OPTIONS')
    res.setHeader('access-control-allow-headers', 'authorization,content-type')
  }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', (chunk) => chunks.push(chunk))
    req.on('end', () => {
      if (chunks.length === 0) return resolve({})
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(Object.assign(new Error('invalid json'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

export function createApp({ store, adminToken, allowedOrigins, room, voices }) {
  return http.createServer(async (req, res) => {
    applyCors(req, res, allowedOrigins)
    if (req.method === 'OPTIONS') {
      res.writeHead(204)
      res.end()
      return
    }
    const url = new URL(req.url, 'http://localhost')
    try {
      if (req.method === 'GET' && url.pathname === '/api/funloom') return send(res, 200, store.publicFunloom())
      if (req.method === 'GET' && url.pathname === '/api/guhwoo') return send(res, 200, store.publicGuhwoo())
      if (req.method === 'GET' && url.pathname === '/api/live') return send(res, 200, room.getState())
      if (url.pathname.startsWith('/api/admin/') && !authorized(req, adminToken)) {
        return send(res, 401, { error: '口令不正确' })
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/funloom') return send(res, 200, store.adminFunloom())
      if (req.method === 'PUT' && url.pathname === '/api/admin/funloom') {
        return send(res, 200, store.saveFunloom(await readBody(req)))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/config') return send(res, 200, store.adminGuhwoo())
      if (req.method === 'PUT' && url.pathname === '/api/admin/config') {
        return send(res, 200, store.saveGuhwoo(await readBody(req)))
      }
      if (req.method === 'GET' && url.pathname === '/api/admin/voices') {
        const saved = store.loadGuhwoo()
        if (!saved.apiKey) return send(res, 400, { error: 'apiKey' })
        return send(res, 200, { voices: await voices(saved.apiKey) })
      }
      send(res, 404, { error: 'not found' })
    } catch (error) {
      send(res, error.status || 400, { error: error.message })
    }
  })
}

export function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`))
  })
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test server/test/httpConfig.test.js`

Expected: PASS，2 tests。

- [ ] **Step 5: Commit**

```bash
git add server/src/http.js server/test/httpConfig.test.js
git commit -m "feat: expose admin config over HTTP"
```

### Task 3: 单房间状态机

**Files:**
- Create: `server/src/liveRoom.js`
- Test: `server/test/liveRoom.test.js`

**Interfaces:**
- Consumes: `store.loadGuhwoo()` 的对象。
- Produces: `createLiveRoom({ openSession })`。`openSession(config)` 返回 `{ sessionId, whepUrl, ready(), userText(text, name), subscribe(listener), close() }`。房间方法：`getState()`、`start(player)`、`stop(playerId)`、`chat(player, text)`、`subscribe(listener)`。`getState()` 为 `{ status, sessionId, whepUrl, host }`，`host` 为 `null` 或 `{ id, nickname, avatarUrl }`。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { createLiveRoom } from '../src/liveRoom.js'

const config = {
  apiKey: 'gw_live_secret',
  image: 'https://example.com/a.png',
  description: '外貌',
  voice: '声音',
  persona: '人设',
  aspectRatio: 'auto',
}
const player = { playerId: 'p1', nickname: '甲', avatarUrl: null }

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('second start is rejected and ready failure closes the session', async () => {
  const gate = deferred()
  let closed = 0
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      whepUrl: 'https://play.example/whep',
      ready: () => gate.promise,
      userText: async () => {},
      subscribe: () => () => {},
      close: async () => { closed += 1 },
    }),
  })
  const first = room.start(player, config)
  await Promise.resolve()
  await assert.rejects(room.start(player, config), /409/)
  gate.reject(new Error('not ready'))
  await assert.rejects(first, /502/)
  assert.equal(closed, 1)
  assert.equal(room.getState().status, 'idle')
})

test('only the host can stop, and chat is validated before userText', async () => {
  const sent = []
  const events = []
  let listener
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      whepUrl: 'https://play.example/whep',
      ready: async () => {},
      userText: async (text) => sent.push(text),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(player, config)
  await assert.rejects(room.stop('other'), /403/)
  await assert.rejects(room.chat(player, '   '), /评论不能为空/)
  await assert.rejects(room.chat(player, '字'.repeat(201)), /评论不能超过 200 字/)
  await room.chat(player, ' 你好 ')
  assert.deepEqual(sent, ['你好'])
  listener({ type: 'speech.started', say: '欢迎', start: 1, end: 2 })
  listener({ type: 'speech.started', say: '欢迎', start: 3, end: 4 })
  assert.equal(events.filter((event) => event.type === 'chat' && event.from === 'character').length, 2)
  await room.stop('p1')
  assert.equal(room.getState().status, 'idle')
})

test('incomplete config does not open a session', async () => {
  let opened = 0
  const room = createLiveRoom({ openSession: async () => { opened += 1 } })
  await assert.rejects(room.start(player, { ...config, apiKey: '' }), /请先在管理后台完成 Guhwoo 配置/)
  assert.equal(opened, 0)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test server/test/liveRoom.test.js`

Expected: FAIL，找不到模块。

- [ ] **Step 3: 写实现**

`server/src/liveRoom.js`：

```js
function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value].length
}

function configured(config) {
  return Boolean(config?.apiKey && config.image && config.description && config.voice && config.persona)
}

export function createLiveRoom({ openSession }) {
  const listeners = new Set()
  let status = 'idle'
  let sessionId = null
  let whepUrl = null
  let host = null
  let handle = null

  function emit(event) {
    for (const listener of listeners) listener(event)
  }
  function emitState() {
    emit({ type: 'live.state', ...publicState() })
  }
  function publicState() {
    return { status, sessionId, whepUrl, host }
  }
  function reset() {
    status = 'idle'
    sessionId = null
    whepUrl = null
    host = null
    handle = null
    emitState()
  }

  return {
    getState: publicState,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async start(player, config) {
      if (!configured(config)) throw httpError(400, '请先在管理后台完成 Guhwoo 配置')
      if (status !== 'idle') throw httpError(409, '已有一场直播')
      status = 'starting'
      host = { id: player.playerId, nickname: player.nickname, avatarUrl: player.avatarUrl }
      emitState()
      try {
        handle = await openSession(config)
        sessionId = handle.sessionId
        whepUrl = handle.whepUrl
        handle.subscribe((event) => {
          if (event.type === 'speech.started') {
            emit({ type: 'speech', say: event.say, start: event.start, end: event.end })
            emit({ type: 'chat', from: 'character', playerId: null, nickname: '主播', avatarUrl: null, text: event.say })
          } else if (event.type === 'session.warning' && event.warning === 'expiring') {
            emit({ type: 'session.warning', warning: 'expiring' })
          } else if (event.type === 'session.closed') {
            const reason = event.reason
            reset()
            emit({ type: 'session.closed', reason })
          }
        })
        await handle.ready()
        status = 'live'
        emitState()
        return publicState()
      } catch (error) {
        if (handle) await handle.close().catch(() => {})
        reset()
        if (error.status === 402 || error.status === 429 || error.status === 503) throw error
        throw httpError(502, error.message || '直播启动失败')
      }
    },
    async stop(playerId) {
      if (status === 'idle') throw httpError(409, '当前没有直播')
      if (playerId !== host?.id) throw httpError(403, '只有当前主播能结束')
      status = 'closing'
      emitState()
      try {
        await handle.close()
        reset()
        return { status: 'idle' }
      } catch {
        reset()
        throw httpError(502, '直播已在本地结束，但 Guhwoo 会话关闭失败')
      }
    },
    async chat(player, text) {
      const value = text.trim()
      if (!value) throw httpError(400, '评论不能为空')
      if (points(value) > 200) throw httpError(400, '评论不能超过 200 字')
      if (status !== 'live') throw httpError(409, '当前没有直播')
      emit({
        type: 'chat',
        from: 'viewer',
        playerId: player.playerId,
        nickname: player.nickname,
        avatarUrl: player.avatarUrl,
        text: value,
      })
      await handle.userText(value, player.nickname)
    },
  }
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test server/test/liveRoom.test.js`

Expected: PASS，3 tests。

- [ ] **Step 5: Commit**

```bash
git add server/src/liveRoom.js server/test/liveRoom.test.js
git commit -m "feat: keep a single live room state machine"
```

### Task 4: 开播接口与浏览器 WebSocket

**Files:**
- Modify: `server/src/http.js`
- Create: `server/src/hub.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `createLiveRoom`、`createApp`、`listen`。
- Produces: `attachHub(server, { room, allowedOrigins })`。客户端消息 `hello` 与 `chat`；服务端消息使用房间事件的 `type`。

- [ ] **Step 1: 写失败测试**

```js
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

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto',
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', whepUrl: 'https://play.example/whep', ready: async () => {},
      userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [] })
  attachHub(server, { room, allowedOrigins: ['http://localhost:5173'] })
  const base = await listen(server)
  return { base, room, store }
}

test('start uses saved config and a stranger cannot stop', async () => {
  const { base } = await start()
  const denied = await fetch(base + '/api/live', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: 'p1', nickname: '甲', avatarUrl: null, image: 'https://evil.example/x.png' }),
  })
  assert.equal(denied.status, 200)
  assert.equal((await denied.json()).whepUrl, 'https://play.example/whep')
  const stop = await fetch(base + '/api/live', {
    method: 'DELETE', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: 'p2' }),
  })
  assert.equal(stop.status, 403)
})

test('chat before hello is rejected', async () => {
  const { base } = await start()
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws')
  await new Promise((resolve) => ws.once('open', resolve))
  ws.send(JSON.stringify({ type: 'chat', text: '你好' }))
  const message = await new Promise((resolve) => ws.once('message', (data) => resolve(JSON.parse(data.toString()))))
  assert.equal(message.error, '请先完成登录')
  ws.close()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test server/test/liveHttp.test.js`

Expected: FAIL，`attachHub` 不存在，且 `POST /api/live` 返回 404。

- [ ] **Step 3: 写实现**

在 `server/src/http.js` 的 `GET /api/live` 分支后加入：

```js
if (req.method === 'POST' && url.pathname === '/api/live') {
  const body = await readBody(req)
  if (typeof body.playerId !== 'string' || !body.playerId.trim()) return send(res, 400, { error: 'playerId' })
  if (typeof body.nickname !== 'string') return send(res, 400, { error: 'nickname' })
  if (!(body.avatarUrl === null || (typeof body.avatarUrl === 'string' && body.avatarUrl.startsWith('https://')))) {
    return send(res, 400, { error: 'avatarUrl' })
  }
  const state = await room.start({
    playerId: body.playerId.trim(),
    nickname: body.nickname,
    avatarUrl: body.avatarUrl,
  }, store.loadGuhwoo())
  return send(res, 200, state)
}
if (req.method === 'DELETE' && url.pathname === '/api/live') {
  const body = await readBody(req)
  return send(res, 200, await room.stop(body.playerId))
}
```

`server/src/hub.js`：

```js
import { WebSocketServer } from 'ws'

export function attachHub(server, { room, allowedOrigins }) {
  const wss = new WebSocketServer({ noServer: true })
  const sockets = new Set()
  room.subscribe((event) => {
    const data = JSON.stringify(event)
    for (const socket of sockets) {
      if (socket.readyState === 1 && socket.saidHello) socket.send(data)
    }
  })
  server.on('upgrade', (req, socket, head) => {
    const origin = req.headers.origin
    const url = new URL(req.url, 'http://localhost')
    if (url.pathname !== '/ws' || (origin && !allowedOrigins.includes(origin))) {
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      ws.saidHello = false
      sockets.add(ws)
      ws.on('close', () => sockets.delete(ws))
      ws.on('message', async (raw) => {
        let message
        try { message = JSON.parse(raw.toString()) } catch { return }
        if (message.type === 'hello') {
          ws.saidHello = true
          ws.player = { playerId: message.playerId, nickname: message.nickname, avatarUrl: message.avatarUrl }
          ws.send(JSON.stringify({ type: 'live.state', ...room.getState() }))
          return
        }
        if (message.type === 'chat') {
          if (!ws.saidHello) {
            ws.send(JSON.stringify({ type: 'error', error: '请先完成登录' }))
            return
          }
          try {
            await room.chat(ws.player, message.text || '')
          } catch (error) {
            ws.send(JSON.stringify({ type: 'error', error: error.message }))
          }
        }
      })
    })
  })
}
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test server/test/liveHttp.test.js server/test/httpConfig.test.js`

Expected: PASS。配置测试仍使用没有 `start` 的假房间；不要让 `POST /api/live` 在未提供 `room.start` 时被调用。现有配置测试不调用它。

- [ ] **Step 5: Commit**

```bash
git add server/src/http.js server/src/hub.js server/test/liveHttp.test.js
git commit -m "feat: start live sessions and relay viewer chat"
```

### Task 5: Guhwoo 网关

**Files:**
- Create: `server/src/guhwoo.js`
- Test: `server/test/guhwoo.test.js`

**Interfaces:**
- Consumes: 无。
- Produces: `normalizeVoices(payload)`；`createGuhwooGateway({ fetch, connectSocket, apiBase })`。`connectSocket(url)` 返回 `{ send(text), close(), onMessage(fn), onClose(fn) }`。`gateway.voices(apiKey)` 与 `gateway.openSession(config)` 符合 Task 3 的 `openSession` 返回值。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuhwooGateway, normalizeVoices } from '../src/guhwoo.js'

test('normalizeVoices reads id and name from the documented list', () => {
  assert.deepEqual(normalizeVoices({ voices: [{ id: 'warm_zh_1', name: '温柔' }] }), [{ id: 'warm_zh_1', name: '温柔' }])
})

test('ready failure deletes the session', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url])
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_1', control_url: 'wss://api.guhwoo.com/control', stream: { whep_url: 'https://play/whep' } })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send() {},
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.closed', reason: 'server_error' })) },
      onClose() {},
    }),
  })
  await assert.rejects(gateway.openSession(savedConfig()), /server_error/)
  assert.deepEqual(calls[1], ['DELETE', 'https://api.guhwoo.com/v1/live/sessions/sess_1'])
})

function savedConfig() {
  return { apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: '16:9' }
}
function json(status, body) {
  return { status, ok: status < 400, json: async () => body, text: async () => JSON.stringify(body) }
}
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test server/test/guhwoo.test.js`

Expected: FAIL，找不到模块。

- [ ] **Step 3: 写实现**

`server/src/guhwoo.js`：

```js
export function normalizeVoices(payload) {
  const list = Array.isArray(payload) ? payload : payload?.voices || []
  return list.map((item) => ({ id: item.id, name: item.name || item.id }))
}

function fail(status, message) {
  return Object.assign(new Error(message), { status })
}

export const reconnectDelays = [1000, 2000, 4000]

export function createGuhwooGateway({ fetch, connectSocket, apiBase = 'https://api.guhwoo.com' }) {
  async function request(apiKey, method, pathname, body) {
    const response = await fetch(apiBase + pathname, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw fail(response.status, payload.error?.message || response.statusText)
    return payload
  }

  return {
    voices(apiKey) {
      return request(apiKey, 'GET', '/v1/live/voices').then(normalizeVoices)
    },
    async openSession(config) {
      const created = await request(config.apiKey, 'POST', '/v1/live/sessions', {
        model: 'guhwoo-live',
        character: {
          image: config.image,
          description: config.description,
          voice: config.voice,
          persona: config.persona,
        },
        brain: 'hosted',
        language: 'zh',
        aspect_ratio: config.aspectRatio,
      })
      const sessionId = created.session_id
      const socket = connectSocket(created.control_url)
      const listeners = new Set()
      let settled = false
      let ready
      let readyError
      const readyPromise = new Promise((resolve, reject) => { ready = resolve; readyError = reject })
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        readyError(fail(502, '等待开播超时'))
      }, 30_000)
      socket.onMessage((raw) => {
        const event = JSON.parse(raw)
        if (event.type === 'session.ready' && !settled) {
          settled = true
          clearTimeout(timer)
          ready()
        }
        if (event.type === 'session.closed' && !settled) {
          settled = true
          clearTimeout(timer)
          readyError(fail(502, event.reason || 'session.closed'))
        }
        for (const listener of listeners) listener(event)
      })
      try {
        await readyPromise
      } catch (error) {
        socket.close()
        await request(config.apiKey, 'DELETE', `/v1/live/sessions/${sessionId}`).catch(() => {})
        throw error
      }
      return {
        sessionId,
        whepUrl: created.stream?.whep_url || null,
        ready: async () => {},
        userText(text, name) {
          socket.send(JSON.stringify({ type: 'user_text', text, name }))
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        async close() {
          socket.close()
          await request(config.apiKey, 'DELETE', `/v1/live/sessions/${sessionId}`)
        },
      }
    },
  }
}
```

重连在 Task 6 的 `resilient` 中使用 `reconnectDelays`。本任务只导出这个数组，并加测试：

```js
import { reconnectDelays } from '../src/guhwoo.js'
test('reconnect delays stop after three attempts', () => {
  assert.deepEqual(reconnectDelays, [1000, 2000, 4000])
})
```

`index.js` 使用的真实 socket 在 Task 6 写成 `connectSocket(url)`，内部 `new WebSocket(url)` from `ws`，`onClose` 时用 `setTimeout` 走 `reconnectDelays`。

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test server/test/guhwoo.test.js`

Expected: PASS，3 tests。

- [ ] **Step 5: Commit**

```bash
git add server/src/guhwoo.js server/test/guhwoo.test.js
git commit -m "feat: call the documented Guhwoo live API"
```

### Task 6: 进程入口

**Files:**
- Create: `server/src/index.js`
- Modify: `server/src/http.js`：在 404 之前，若 `assetsDir` 有文件则返回该文件；`/admin`、`/host`、`/watch` 返回对应 html。
- Test: `server/test/static.test.js`

**Interfaces:**
- Consumes: `createApp`、`attachHub`、`createLiveRoom`、`createConfigStore`、`createGuhwooGateway`。
- Produces: `node src/index.js` 监听 `PORT`（默认 3000）。环境变量 `ADMIN_TOKEN`、`PORT`、`LIVE_ALLOWED_ORIGINS`。退出信号调用 `room.stop(host.id)`，状态已是 `idle` 时直接退出。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'

test('admin path serves the built html', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.writeFileSync(path.join(root, 'admin.html'), '<p>admin</p>')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
  })
  const base = await listen(server)
  const response = await fetch(base + '/admin')
  assert.equal(await response.text(), '<p>admin</p>')
  server.close()
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test server/test/static.test.js`

Expected: FAIL，响应不是 `<p>admin</p>`。

- [ ] **Step 3: 写静态分支和入口**

在 `createApp` 增加参数 `assetsDir`。404 前：

```js
if (assetsDir && req.method === 'GET') {
  const pages = { '/admin': 'admin.html', '/host': 'host.html', '/watch': 'watch.html', '/': 'host.html' }
  const relative = pages[url.pathname] || url.pathname.replace(/^[/\\]+/, '')
  const file = path.resolve(assetsDir, relative)
  if (file.startsWith(path.resolve(assetsDir)) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200)
    fs.createReadStream(file).pipe(res)
    return
  }
}
```

`server/src/index.js`：

```js
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { WebSocket } from 'ws'
import { createConfigStore } from './configStore.js'
import { createLiveRoom } from './liveRoom.js'
import { createGuhwooGateway, reconnectDelays } from './guhwoo.js'
import { createApp } from './http.js'
import { attachHub } from './hub.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
const gateway = createGuhwooGateway({
  fetch: globalThis.fetch,
  connectSocket(url) {
    return resilient(url)
  },
})
const room = createLiveRoom({ openSession: (config) => gateway.openSession(config) })
const allowedOrigins = (process.env.LIVE_ALLOWED_ORIGINS || 'http://localhost:5173').split(',').map((item) => item.trim()).filter(Boolean)
const server = createApp({
  store,
  adminToken: process.env.ADMIN_TOKEN || '',
  allowedOrigins,
  room,
  voices: (apiKey) => gateway.voices(apiKey),
  assetsDir: path.join(root, 'client', 'dist'),
})
attachHub(server, { room, allowedOrigins })
server.listen(Number(process.env.PORT || 3000))

function resilient(url) {
  let socket = open(url)
  let attempt = 0
  const messageHandlers = new Set()
  const closeHandlers = new Set()
  function open(target) {
    const ws = new WebSocket(target)
    ws.on('message', (data) => { for (const handler of messageHandlers) handler(data.toString()) })
    ws.on('close', () => {
      if (attempt >= reconnectDelays.length) {
        for (const handler of closeHandlers) handler()
        return
      }
      setTimeout(() => { socket = open(target) }, reconnectDelays[attempt])
      attempt += 1
    })
    return ws
  }
  return {
    send(text) { socket.send(text) },
    close() { attempt = reconnectDelays.length; socket.close() },
    onMessage(fn) { messageHandlers.add(fn) },
    onClose(fn) { closeHandlers.add(fn) },
  }
}

async function shutdown() {
  const state = room.getState()
  if (state.status !== 'idle' && state.host) await room.stop(state.host.id).catch(() => {})
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
```

- [ ] **Step 4: 运行测试确认通过**

Run: `node --test server/test/*.test.js`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add server/src/http.js server/src/index.js server/test/static.test.js
git commit -m "feat: serve the live process and built pages"
```

### Task 7: 管理后台页

**Files:**
- Create: `client/package.json`
- Create: `client/vite.config.ts`
- Create: `client/tsconfig.json`
- Create: `client/admin.html`
- Create: `client/src/api.js`
- Create: `client/src/admin.ts`
- Create: `client/src/styles.css`
- Test: `client/test/api.test.js`

**Interfaces:**
- Consumes: `PUT /api/admin/funloom`、`PUT /api/admin/config`、`GET /api/admin/voices`。
- Produces: `api(base, token)`，方法 `getFunloom`、`saveFunloom`、`getGuhwoo`、`saveGuhwoo`、`voices`。401 抛出 `Error('口令不正确')`。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/api.js'

test('save sends the bearer token and surfaces the field error', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.headers.authorization])
    return { ok: false, status: 400, json: async () => ({ error: 'appId' }) }
  })
  await assert.rejects(client.saveFunloom({ appId: '' }), /appId/)
  assert.equal(calls[0][1], 'Bearer secret')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test client/test/api.test.js`

Expected: FAIL，找不到模块。

- [ ] **Step 3: 写客户端与后台页**

`client/package.json`：

```json
{
  "name": "live-client",
  "private": true,
  "type": "module",
  "scripts": { "dev": "vite", "build": "vite build" },
  "dependencies": { "@funloom/sdk": "0.2.3" },
  "devDependencies": { "typescript": "^5.6.3", "vite": "^6.0.0" }
}
```

`client/vite.config.ts`：

```ts
import { defineConfig } from 'vite'
export default defineConfig({
  build: { rollupOptions: { input: { admin: 'admin.html', host: 'host.html', watch: 'watch.html' } } },
  server: {
    proxy: {
      '/api': 'http://localhost:3000',
      '/ws': { target: 'ws://localhost:3000', ws: true },
    },
  },
})
```

`client/src/api.js`：

```js
export function api(base, tokenReader, fetchImpl = fetch) {
  async function request(pathname, options = {}) {
    const response = await fetchImpl(base + pathname, {
      ...options,
      headers: {
        authorization: `Bearer ${tokenReader()}`,
        'content-type': 'application/json',
        ...(options.headers || {}),
      },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || String(response.status))
    return body
  }
  return {
    getFunloom: () => request('/api/admin/funloom'),
    saveFunloom: (value) => request('/api/admin/funloom', { method: 'PUT', body: JSON.stringify(value) }),
    getGuhwoo: () => request('/api/admin/config'),
    saveGuhwoo: (value) => request('/api/admin/config', { method: 'PUT', body: JSON.stringify(value) }),
    voices: () => request('/api/admin/voices'),
  }
}
```

`client/admin.html` 提供两个表单 `#funloom` 与 `#guhwoo`，口令框 `#token`，保存按钮和 `#error`。`client/src/admin.ts` 把口令写入 `sessionStorage` 键 `live.adminToken`。页面不 import `@funloom/sdk/hosted`。保存成功后把返回值填回表单；密钥输入框保持空白，旁边显示 `apiKeyMask`。声音下拉请求 `/api/admin/voices`，失败时只保留文本框。语言和大脑写成不可编辑文本：`zh`、`hosted`。

`client/src/styles.css` 用单列表单、16px 字号、按钮与错误文字。三个 html 都链接它。

- [ ] **Step 4: 运行测试并构建**

Run: `node --test client/test/api.test.js && npm install --prefix client && npm run build --prefix client`

Expected: 测试 PASS，`client/dist/admin.html` 存在。

- [ ] **Step 5: Commit**

```bash
git add client
git commit -m "feat: add the admin page for live configuration"
```

### Task 8: 主播页

**Files:**
- Create: `client/host.html`
- Create: `client/src/funloom.js`
- Create: `client/src/host.ts`
- Test: `client/test/funloom.test.js`

**Interfaces:**
- Consumes: `GET /api/funloom`、`GET /api/guhwoo`、`POST /api/live`、`DELETE /api/live`、`/ws`。
- Produces: `loginMessage(errorCode: string): string`。`NOT_HOSTED` 返回 `请从 funloom hosted dev 打印的调试链接，或 Funloom 预览入口进入`。`displayName(player)` 在昵称为空时返回 `玩家` 加 `id` 前 6 位。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { displayName, loginMessage } from '../src/funloom.js'

test('hosted login copy', () => {
  assert.equal(displayName({ id: 'abcdef123', nickname: '' }), '玩家abcdef')
  assert.match(loginMessage('NOT_HOSTED'), /funloom hosted dev/)
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test client/test/funloom.test.js`

Expected: FAIL，找不到模块。

- [ ] **Step 3: 写主播页**

`client/src/funloom.js` 导出测试要求的两个函数，以及：

```js
export async function connectPlayer(publicConfig) {
  if (!publicConfig.configured) throw new Error('请先在管理后台填写 Funloom 登录参数')
  const { connectHostedGame } = await import('@funloom/sdk/hosted')
  const game = await connectHostedGame({
    appId: publicConfig.appId,
    ...(publicConfig.hostOrigin ? { hostOrigin: publicConfig.hostOrigin } : {}),
    timeoutMs: 10_000,
  })
  const player = await game.user.get()
  return { game, player }
}
```

`client/src/host.ts` 启动时 `fetch('/api/funloom')`。未配置时显示该错误，不调用 SDK。`connectPlayer` 抛 `HostedGameError` 且 `code === 'NOT_HOSTED'` 时显示 `loginMessage`。成功后显示 `displayName(player)`、公开角色摘要，以及开播、停播按钮。配置 `configured !== true` 时开播按钮禁用。开播 POST `{ playerId: player.id, nickname: player.nickname, avatarUrl: player.avatarUrl }`。停播 DELETE 同一 `playerId`。WebSocket 连接后发送 `hello`，把 `speech`、`chat`、`session.warning`、`session.closed` 写进页面。`session.warning === 'expiring'` 显示 `约 60 秒后结束`。`game.on('SESSION_ENDED', () => { socket.close(); show('Funloom 会话已结束，请从入口重新进入') })`。`beforeunload` 调用 `game.dispose()`。页面没有 `<video>`。

- [ ] **Step 4: 运行测试并构建**

Run: `node --test client/test/funloom.test.js && npm run build --prefix client`

Expected: PASS，且 `client/dist/host.html` 存在。

- [ ] **Step 5: Commit**

```bash
git add client/host.html client/src/funloom.js client/src/host.ts client/test/funloom.test.js
git commit -m "feat: let a Funloom player start and stop the room"
```

### Task 9: 观众页

**Files:**
- Create: `client/watch.html`
- Create: `client/src/whep.js`
- Create: `client/src/watch.ts`
- Test: `client/test/whep.test.js`

**Interfaces:**
- Consumes: Task 8 的 `connectPlayer`，以及 `live.state` 的 `whepUrl`。
- Produces: `retryDelay(response, attemptElapsedMs)`。有 `Retry-After` 秒数时返回该毫秒；否则返回 1000。累计等待达到 30000 时返回 `null`。

- [ ] **Step 1: 写失败测试**

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { retryDelay, closedReason } from '../src/whep.js'

test('whep retry and closed reasons', () => {
  assert.equal(retryDelay({ headers: { get: () => '2' } }, 0), 2000)
  assert.equal(retryDelay({ headers: { get: () => null } }, 0), 1000)
  assert.equal(retryDelay({ headers: { get: () => null } }, 30000), null)
  assert.equal(closedReason('balance_exhausted'), '余额不足')
  assert.equal(closedReason('client'), '主播已结束')
})
```

- [ ] **Step 2: 运行测试确认失败**

Run: `node --test client/test/whep.test.js`

Expected: FAIL，找不到模块。

- [ ] **Step 3: 写观众页**

`closedReason` 映射：`client` 主播已结束，`max_duration` 已达时长上限，`idle_timeout` 长时间没有互动，`disconnected` 控制连接断开，`balance_exhausted` 余额不足，`server_maintenance` 平台维护，`server_error` 服务出错。未知原因原样显示。

`watchStream(video, whepUrl, fetchImpl)`：创建 `RTCPeerConnection`，添加 `recvonly` 的 video 和 audio transceiver，`createOffer`，把 SDP POST 到 `whepUrl`，`content-type` 为 `application/sdp`。503 时按 `retryDelay` 等待后重试。成功后 `setRemoteDescription`，`ontrack` 赋给 `video.srcObject`。返回关闭函数：对响应头 `Location` 发 DELETE，然后 `pc.close()`。

`client/src/watch.ts` 先走与主播页相同的 Funloom 登录。状态不是 `live` 或没有 `whepUrl` 时显示状态文字，不创建播放器。进入 `live` 后调用 `watchStream`。评论框只在 `live` 时可发送，发送 `{ type: 'chat', text }`。`session.closed` 时停止播放并显示 `closedReason`。`game.on('SESSION_ENDED', () => { stopPlayback(); socket.close(); show('Funloom 会话已结束，请从入口重新进入') })`。页面卸载时 `dispose` 与关闭 WHEP。

- [ ] **Step 4: 运行全部测试并构建**

Run: `node --test server/test/*.test.js client/test/*.test.js && npm run build --prefix client`

Expected: PASS，`client/dist/watch.html` 存在。

- [ ] **Step 5: Commit**

```bash
git add client/watch.html client/src/whep.js client/src/watch.ts client/test/whep.test.js
git commit -m "feat: play the live room in the viewer page"
```

### Task 10: 手工验收记录

**Files:**
- Modify: 无代码。操作者按下面顺序在浏览器确认，不把结果写进新文档。

- [ ] **Step 1: 启动**

环境变量 `ADMIN_TOKEN=dev-token`、`LIVE_ALLOWED_ORIGINS=http://localhost:5173`。

Run: `node server/src/index.js`

另一个终端 Run: `npm run dev --prefix client`

打开 `http://localhost:5173/admin`。这个地址不要求 Funloom 登录。

- [ ] **Step 2: 保存配置**

用错误口令保存，页面显示「口令不正确」。用 `dev-token` 保存 Funloom 的 `appId`、`apiBaseUrl`、`frontendBaseUrl`。确认根目录生成 `funloom.config.json`。保存 Guhwoo 密钥、https 形象、外貌、声音、人设和画幅。刷新后密钥框为空，只显示末 4 位。

- [ ] **Step 3: 宿主登录与开播**

Run: `funloom hosted dev --project funloom.config.json --url http://localhost:5173`

从 CLI 打印的链接打开 `/host` 和 `/watch`。直接打开 `http://localhost:5173/host` 时看到调试链接说明，不能开播。CLI 链接里主播页能看到玩家昵称和角色摘要，看不到完整密钥。开播后观众页出现画面；评论后字幕和评论列表出现角色中文回复。主播停播后 `GET /api/live` 为 `idle`。

- [ ] **Step 4: Commit**

只有上一步修改了跟踪文件时才提交。手工验收本身不产生提交。
