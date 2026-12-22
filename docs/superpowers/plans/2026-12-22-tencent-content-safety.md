# 观众评论接入腾讯云内容安全 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 观众直播评论在扣费和广播前调用腾讯云文本审核；`Block` 和 `Review` 拦截，审核失败放行。

**Architecture:** `configStore` 把腾讯云参数存进 `data/tms.json`，管理接口只回 `SecretKey` 掩码。`tencentModeration.js` 负责判断是否启用、调用 `TextModeration`、把结果收成允许或拦截。`hub.js` 在付费询价之前调用审核。管理后台「基础」页保存开关和密钥。测试注入假审核函数，不请求真实腾讯云。

**Tech Stack:** Node、`node:test`、`tencentcloud-sdk-nodejs-tms`、现有 `createConfigStore`、`attachHub`、管理页 TypeScript。

## Global Constraints

- 只审观众直播评论，含付费弹幕。
- `Block` 和 `Review` 都拦截，不广播，也不转给 Guhwoo。
- 审核失败时仍允许发出。
- 付费弹幕先审核，通过后再扣费。
- 密钥放管理后台，保存方式和现有 Guhwoo、Funloom 密钥相同。
- 角色测试页发言、角色生成台词、图片、音频、视频审核不做。
- 人工复核队列、命中词替换、本地敏感词库不做。
- 浏览器不直连腾讯云，完整 `SecretKey` 不回给前端。
- 拦截提示固定为「评论未通过审核」。
- 单次调用超时 3 秒。超时按审核失败处理，评论放行。
- 是否拦截只看 `Suggestion`。
- 自动测试不连接真实腾讯云，也不开启真实直播。
- 未经用户明确要求，不创建 git commit。

---

## File structure

- `server/src/configStore.js`：读写 `data/tms.json`，掩码 `SecretKey`，启用时校验必填项。
- `server/src/http.js`：`GET/PUT /api/admin/tms`。
- `server/src/tencentModeration.js`：启用判断、SDK 调用、超时、`Pass`/`Block`/`Review` 判定。
- `server/src/hub.js`：评论在扣费前审核。
- `server/src/index.js`：把审核函数交给 hub，安装 SDK 依赖。
- `server/package.json`：加入 `tencentcloud-sdk-nodejs-tms`。
- `client/admin.html`：「基础」页增加腾讯云内容安全表单。
- `client/src/api.js`：`getTms` / `saveTms`。
- `client/src/admin.ts`：加载和保存审核配置。
- `server/test/configStore.test.js`：保存、掩码、启用校验。
- `server/test/httpConfig.test.js`：管理接口不回完整密钥。
- `server/test/tencentModeration.test.js`：跳过、通过、拦截、失败放行、超时放行。
- `server/test/liveHttp.test.js`：评论拦截、付费弹幕先审后扣、失败放行、角色测试不审。
- `client/test/api.test.js`：管理接口路径。
- `client/test/watchMarkup.test.js`：基础页表单字段。

### Task 1: 保存腾讯云审核配置

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 现有 `readJson`、`writeJsonAtomic`、`maskApiKey`、`text`。
- Produces:
  - `store.loadTms()` → `{ enabled, secretId, secretKey, bizType, region }`
  - `store.adminTms()` → `{ enabled, secretId, secretKeyMask, bizType, region }`
  - `store.saveTms(input)` → 与 `adminTms()` 相同
  - `store.tmsReady()` → `boolean`

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 末尾追加：

```javascript
test('tms defaults stay disabled and hide the secret key', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.deepEqual(store.adminTms(), {
    enabled: false,
    secretId: '',
    secretKeyMask: null,
    bizType: '',
    region: 'ap-guangzhou',
  })
  assert.equal(store.tmsReady(), false)
})

test('tms save keeps the previous secret key when the input is blank', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const saved = store.saveTms({
    enabled: true,
    secretId: 'AKIDexample',
    secretKey: 'tencent-secret-key',
    bizType: 'live_chat',
    region: '',
  })
  assert.equal(saved.secretKeyMask, '••••-key')
  assert.equal('secretKey' in saved, false)
  assert.equal(saved.region, 'ap-guangzhou')
  assert.equal(store.tmsReady(), true)
  store.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat', region: 'ap-shanghai' })
  assert.equal(store.loadTms().secretKey, 'tencent-secret-key')
  assert.equal(store.adminTms().region, 'ap-shanghai')
})

test('tms cannot enable without secret id, secret key and biz type', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.throws(() => store.saveTms({ enabled: true, secretId: '', secretKey: 'k', bizType: 'live_chat' }), /请填写 SecretId/)
  assert.throws(() => store.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat' }), /请填写 SecretKey/)
  assert.throws(() => store.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: 'k', bizType: '' }), /请填写 BizType/)
  store.saveTms({ enabled: false, secretId: 'AKIDexample', secretKey: 'tencent-secret-key', bizType: 'live_chat' })
  assert.equal(store.tmsReady(), false)
  assert.equal(store.loadTms().secretKey, 'tencent-secret-key')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`

Expected: FAIL，提示 `store.adminTms` 不是函数。

- [ ] **Step 3: Write minimal implementation**

在 `createConfigStore` 里、`funloomFile` 旁增加：

```javascript
const tmsFile = path.join(dataDir, 'tms.json')
const emptyTms = { enabled: false, secretId: '', secretKey: '', bizType: '', region: 'ap-guangzhou' }
function loadTms() {
  const saved = { ...emptyTms, ...readJson(tmsFile, {}) }
  return {
    enabled: saved.enabled === true,
    secretId: text(saved.secretId),
    secretKey: text(saved.secretKey),
    bizType: text(saved.bizType),
    region: text(saved.region) || 'ap-guangzhou',
  }
}
```

在返回对象中、`saveAccountKeys` 附近增加：

```javascript
loadTms() {
  return loadTms()
},
adminTms() {
  const value = loadTms()
  return {
    enabled: value.enabled,
    secretId: value.secretId,
    secretKeyMask: maskApiKey(value.secretKey),
    bizType: value.bizType,
    region: value.region,
  }
},
saveTms(input) {
  const current = loadTms()
  const next = {
    enabled: input?.enabled === true,
    secretId: text(input?.secretId),
    secretKey: text(input?.secretKey) || current.secretKey,
    bizType: text(input?.bizType),
    region: text(input?.region) || 'ap-guangzhou',
  }
  if (next.enabled) {
    if (!next.secretId) throw new Error('请填写 SecretId')
    if (!next.secretKey) throw new Error('请填写 SecretKey')
    if (!next.bizType) throw new Error('请填写 BizType')
  }
  writeJsonAtomic(tmsFile, next)
  return this.adminTms()
},
tmsReady() {
  const value = loadTms()
  return value.enabled === true && Boolean(value.secretId && value.secretKey && value.bizType)
},
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

跳过。未经用户明确要求，不创建 git commit。

### Task 2: 管理接口读写审核配置

**Files:**
- Modify: `server/src/http.js`
- Test: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: `store.adminTms()`、`store.saveTms(input)`
- Produces: `GET /api/admin/tms`、`PUT /api/admin/tms`

- [ ] **Step 1: Write the failing test**

在 `server/test/httpConfig.test.js` 末尾追加：

```javascript
test('tms admin response never contains the full secret key', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
  }))
  const saved = await fetch(base + '/api/admin/tms', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({
      enabled: true,
      secretId: 'AKIDexample',
      secretKey: 'tencent-secret-key',
      bizType: 'live_chat',
      region: 'ap-guangzhou',
    }),
  })
  const body = await saved.json()
  assert.equal(saved.status, 200)
  assert.equal(body.secretKeyMask, '••••-key')
  assert.equal('secretKey' in body, false)
  assert.equal(JSON.stringify(body).includes('tencent-secret-key'), false)
  const again = await fetch(base + '/api/admin/tms', { headers: { authorization: 'Bearer secret' } }).then((response) => response.json())
  assert.deepEqual(again, body)
  const kept = await fetch(base + '/api/admin/tms', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat', region: 'ap-guangzhou' }),
  }).then((response) => response.json())
  assert.equal(kept.secretKeyMask, '••••-key')
  const missing = await fetch(base + '/api/admin/tms', {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ enabled: true, secretId: '', secretKey: '', bizType: 'live_chat', region: 'ap-guangzhou' }),
  })
  assert.equal(missing.status, 400)
  assert.equal((await missing.json()).error, '请填写 SecretId')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/httpConfig.test.js`

Expected: FAIL，`PUT /api/admin/tms` 返回 404。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/http.js` 的 `GET /api/admin/account-keys` 旁增加：

```javascript
if (req.method === 'GET' && url.pathname === '/api/admin/tms') return send(res, 200, store.adminTms())
if (req.method === 'PUT' && url.pathname === '/api/admin/tms') {
  return send(res, 200, store.saveTms(await readBody(req)))
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/httpConfig.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

跳过。未经用户明确要求，不创建 git commit。

### Task 3: 封装腾讯云文本审核

**Files:**
- Create: `server/src/tencentModeration.js`
- Modify: `server/package.json`
- Test: `server/test/tencentModeration.test.js`

**Interfaces:**
- Consumes: `store.loadTms()`、`store.tmsReady()`
- Produces:
  - `createTencentModerator({ loadConfig, ready, moderateText, timeoutMs = 3000 })`
  - `moderator.review(text, dataId)` → `{ allow: true }` 或 `{ allow: false }`
  - `createTencentModeratorFromStore(store)` 供 `index.js` 使用

- [ ] **Step 1: Write the failing test**

创建 `server/test/tencentModeration.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import { createTencentModerator } from '../src/tencentModeration.js'

function moderator(moderateText, ready = true) {
  return createTencentModerator({
    loadConfig: () => ({ enabled: true, secretId: 'id', secretKey: 'key', bizType: 'live_chat', region: 'ap-guangzhou' }),
    ready: () => ready,
    moderateText,
    timeoutMs: 30,
  })
}

test('disabled moderation skips the tencent call', async () => {
  let called = 0
  const review = moderator(async () => {
    called += 1
    return { Suggestion: 'Block' }
  }, false)
  assert.deepEqual(await review.review('你好', 'chat-1'), { allow: true })
  assert.equal(called, 0)
})

test('pass allows the comment and block or review rejects it', async () => {
  assert.deepEqual(await moderator(async () => ({ Suggestion: 'Pass' })).review('你好', 'chat-1'), { allow: true })
  assert.deepEqual(await moderator(async () => ({ Suggestion: 'Block' })).review('坏评论', 'chat-2'), { allow: false })
  assert.deepEqual(await moderator(async () => ({ Suggestion: 'Review' })).review('可疑评论', 'chat-3'), { allow: false })
})

test('tencent errors, missing suggestion and timeout all fail open', async () => {
  assert.deepEqual(await moderator(async () => { throw new Error('欠费') }).review('你好', 'chat-1'), { allow: true })
  assert.deepEqual(await moderator(async () => ({})).review('你好', 'chat-2'), { allow: true })
  assert.deepEqual(await moderator(() => new Promise(() => {})).review('你好', 'chat-3'), { allow: true })
})

test('review sends base64 content and the saved policy fields', async () => {
  const calls = []
  const review = moderator(async (payload) => {
    calls.push(payload)
    return { Suggestion: 'Pass' }
  })
  await review.review('这件有蓝色吗', 'chat-9')
  assert.equal(calls[0].Content, Buffer.from('这件有蓝色吗', 'utf8').toString('base64'))
  assert.equal(calls[0].BizType, 'live_chat')
  assert.equal(calls[0].Type, 'TEXT')
  assert.equal(calls[0].SourceLanguage, 'zh')
  assert.equal(calls[0].DataId, 'chat-9')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/tencentModeration.test.js`

Expected: FAIL，找不到 `../src/tencentModeration.js`。

- [ ] **Step 3: Write minimal implementation**

在 `server/` 安装依赖：

```bash
npm install tencentcloud-sdk-nodejs-tms --save
```

创建 `server/src/tencentModeration.js`：

```javascript
import { randomUUID } from 'node:crypto'
import { tms } from 'tencentcloud-sdk-nodejs-tms'

function withTimeout(promise, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs)
    promise.then(
      (value) => { clearTimeout(timer); resolve(value) },
      (error) => { clearTimeout(timer); reject(error) },
    )
  })
}

export function createTencentModerator({ loadConfig, ready, moderateText, timeoutMs = 3000 }) {
  return {
    async review(text, dataId = '') {
      if (!ready()) return { allow: true }
      try {
        const config = loadConfig()
        const result = await withTimeout(moderateText({
          Content: Buffer.from(String(text || ''), 'utf8').toString('base64'),
          BizType: config.bizType,
          Type: 'TEXT',
          SourceLanguage: 'zh',
          DataId: dataId || randomUUID(),
        }, config), timeoutMs)
        if (result?.Suggestion === 'Pass') return { allow: true }
        if (result?.Suggestion === 'Block' || result?.Suggestion === 'Review') return { allow: false }
        return { allow: true }
      } catch {
        return { allow: true }
      }
    },
  }
}

export function createTencentModeratorFromStore(store) {
  return createTencentModerator({
    loadConfig: () => store.loadTms(),
    ready: () => store.tmsReady(),
    moderateText: async (payload, config) => {
      const client = new tms.v20201229.Client({
        credential: { secretId: config.secretId, secretKey: config.secretKey },
        region: config.region || 'ap-guangzhou',
        profile: { httpProfile: { endpoint: 'tms.tencentcloudapi.com', reqTimeout: 3 } },
      })
      return client.TextModeration(payload)
    },
  })
}
```

若 SDK 的 ESM 导入失败，改成：

```javascript
import tencentcloud from 'tencentcloud-sdk-nodejs-tms'
const tms = tencentcloud.tms
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/tencentModeration.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

跳过。未经用户明确要求，不创建 git commit。

### Task 4: 评论入口先审核再扣费

**Files:**
- Modify: `server/src/hub.js`
- Modify: `server/src/index.js`
- Modify: `server/test/liveHttp.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `createTencentModeratorFromStore(store).review(text, dataId)`
- Produces: `attachHub(..., { moderateChat })`。`moderateChat(text, dataId)` 返回 `{ allow: boolean }`。未传入时视为全部放行。

- [ ] **Step 1: Write the failing test**

修改 `server/test/liveHttp.test.js` 的 `start`：

```javascript
async function start(viewer = () => null, extra = {}) {
  // 现有 store / room 创建保持不变
  const hub = attachHub(server, {
    room,
    allowedOrigins: ['http://localhost:5173'],
    viewer,
    chargeDanmaku: extra.chargeDanmaku,
    quoteDanmaku: extra.quoteDanmaku,
    collectDanmaku: extra.collectDanmaku,
    releaseDanmaku: extra.releaseDanmaku,
    now: extra.now,
    virtualOnline: extra.virtualOnline,
    moderateChat: extra.moderateChat,
  })
  // 其余保持不变
}
```

在文件末尾追加：

```javascript
test('blocked viewer chat is not broadcast', async () => {
  const { base } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    moderateChat: async (text) => ({ allow: text !== '坏评论' }),
  })
  await fetch(base + '/api/live', { method: 'POST' })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  const denied = waitFor(speaker, 'error')
  let seen = false
  guest.on('message', (data) => {
    if (JSON.parse(data.toString()).type === 'chat') seen = true
  })
  speaker.send(JSON.stringify({ type: 'chat', text: '坏评论' }))
  assert.equal((await denied).error, '评论未通过审核')
  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(seen, false)
  const chatPromise = waitFor(guest, 'chat')
  speaker.send(JSON.stringify({ type: 'chat', text: '大家好' }))
  assert.equal((await chatPromise).text, '大家好')
  guest.close()
  speaker.close()
})

test('paid danmaku is moderated before quoting', async () => {
  const quotes = []
  const { base } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    moderateChat: async (text) => ({ allow: text !== '坏弹幕' }),
    quoteDanmaku: async (token, body) => {
      quotes.push(body)
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async () => ({ balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }),
    releaseDanmaku: async () => ({ balance: 100, currency: 'diamonds' }),
  })
  await fetch(base + '/api/live', { method: 'POST' })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  const denied = waitFor(speaker, 'error')
  speaker.send(JSON.stringify({ type: 'chat', text: '坏弹幕', itemId: 'green-1', idempotencyKey: 'danmaku-key-block' }))
  assert.equal((await denied).error, '评论未通过审核')
  assert.equal(quotes.length, 0)
  speaker.close()
})

test('moderation failure still broadcasts the comment', async () => {
  const { base } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    moderateChat: async () => { throw new Error('tencent down') },
  })
  await fetch(base + '/api/live', { method: 'POST' })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  const chatPromise = waitFor(guest, 'chat')
  speaker.send(JSON.stringify({ type: 'chat', text: '审核挂了也要发出' }))
  assert.equal((await chatPromise).text, '审核挂了也要发出')
  guest.close()
  speaker.close()
})
```

角色测试不审：现有 `POST /api/admin/role-test/chat` 测试继续直接调用 `roleTest.chat`。本任务不把审核接到该路由。补一条断言，确认 `index.js` 只把 `moderateChat` 传给观众 hub，不传给 `roleTest.chat`。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveHttp.test.js`

Expected: FAIL，坏评论仍被广播，或 `attachHub` 忽略 `moderateChat`。

- [ ] **Step 3: Write minimal implementation**

`attachHub` 参数增加 `moderateChat = null`。

在 `message.type === 'chat'` 分支里，完成空评论、超长、付费直播状态和挡位校验之后，询价之前插入：

```javascript
if (typeof moderateChat === 'function') {
  let verdict = { allow: true }
  try {
    verdict = await moderateChat(text, messageId)
  } catch {
    verdict = { allow: true }
  }
  if (verdict?.allow === false) throw httpError(400, '评论未通过审核')
}
```

`server/src/index.js`：

```javascript
import { createTencentModeratorFromStore } from './tencentModeration.js'
const moderator = createTencentModeratorFromStore(store)
```

`attachHub` 增加：

```javascript
moderateChat: (text, dataId) => moderator.review(text, dataId),
```

`POST /api/admin/role-test/chat` 保持原样。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveHttp.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

跳过。未经用户明确要求，不创建 git commit。

### Task 5: 管理后台保存审核参数

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/api.js`
- Modify: `client/src/admin.ts`
- Test: `client/test/api.test.js`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `GET/PUT /api/admin/tms`
- Produces: `api().getTms()`、`api().saveTms(value)`；基础页表单 `#tms`

- [ ] **Step 1: Write the failing test**

在 `client/test/api.test.js` 追加：

```javascript
test('tms save uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization, options.body])
    return { ok: true, json: async () => ({ enabled: true, secretKeyMask: '••••-key' }) }
  })
  await client.getTms()
  await client.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat', region: 'ap-guangzhou' })
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/tms')
  assert.equal(calls[1][0], 'http://localhost:3000/api/admin/tms')
  assert.equal(calls[1][1], 'PUT')
  assert.equal(calls[1][2], 'Bearer secret')
  assert.match(calls[1][3], /live_chat/)
})
```

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('basic settings can save tencent content safety keys', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const basic = admin.slice(admin.indexOf('id="panel-basic"'), admin.indexOf('id="panel-tools"'))
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(basic, /id="tms"/)
  assert.match(basic, /腾讯云内容安全/)
  assert.match(basic, /name="tmsEnabled"/)
  assert.match(basic, /name="tmsSecretId"/)
  assert.match(basic, /name="tmsSecretKey"/)
  assert.match(basic, /name="tmsBizType"/)
  assert.match(basic, /name="tmsRegion"/)
  assert.match(basic, /已保存时留空表示不修改/)
  assert.match(script, /client\(\)\.getTms\(\)/)
  assert.match(script, /client\(\)\.saveTms\(/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/api.test.js client/test/watchMarkup.test.js`

Expected: FAIL，`client.getTms` 不是函数，或基础页没有 `#tms`。

- [ ] **Step 3: Write minimal implementation**

`client/src/api.js` 增加：

```javascript
getTms: () => request('/api/admin/tms'),
saveTms: (value) => request('/api/admin/tms', { method: 'PUT', body: JSON.stringify(value) }),
```

`client/admin.html` 在 `#basic` 表单结束后、`panel-basic` 结束前插入：

```html
<form id="tms">
  <h2>腾讯云内容安全</h2>
  <label>开启观众评论审核 <input name="tmsEnabled" type="checkbox" /></label>
  <label>SecretId <input name="tmsSecretId" autocomplete="off" /></label>
  <p class="mask" id="tms-secret-mask">尚未保存 SecretKey</p>
  <label>SecretKey <input name="tmsSecretKey" type="password" autocomplete="off" placeholder="已保存时留空表示不修改" /></label>
  <label>BizType <input name="tmsBizType" autocomplete="off" placeholder="控制台策略编号" /></label>
  <label>地域 <input name="tmsRegion" value="ap-guangzhou" /></label>
  <button type="submit">保存内容安全设置</button>
</form>
```

`client/src/admin.ts`：

- 读取 `#tms`、`#tms-secret-mask`
- `load()` 同时请求 `client().getTms()`，填入开关、`SecretId`、`BizType`、地域，清空 `SecretKey`，更新掩码
- `#tms` submit 时调用 `saveTms`，成功后提示「内容安全设置已保存」

```javascript
function showTms(saved: { enabled?: boolean, secretId?: string, secretKeyMask?: string | null, bizType?: string, region?: string }) {
  ;(tmsForm.elements.namedItem('tmsEnabled') as HTMLInputElement).checked = saved.enabled === true
  ;(tmsForm.elements.namedItem('tmsSecretId') as HTMLInputElement).value = saved.secretId || ''
  ;(tmsForm.elements.namedItem('tmsSecretKey') as HTMLInputElement).value = ''
  ;(tmsForm.elements.namedItem('tmsBizType') as HTMLInputElement).value = saved.bizType || ''
  ;(tmsForm.elements.namedItem('tmsRegion') as HTMLInputElement).value = saved.region || 'ap-guangzhou'
  tmsSecretMask.textContent = saved.secretKeyMask ? `已保存 SecretKey ${saved.secretKeyMask}` : '尚未保存 SecretKey'
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/api.test.js client/test/watchMarkup.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

跳过。未经用户明确要求，不创建 git commit。

### Task 6: 全量回归

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

**Interfaces:**
- Consumes: 前面各任务的接口
- Produces: 全量测试通过

- [ ] **Step 1: Run the full test suite**

Run: `node --test server/test/*.test.js client/test/*.test.js`

Expected: PASS

- [ ] **Step 2: Check admin page in the browser**

启动现有本地服务后打开 `/admin`，进入「基础」：

- 能看到「腾讯云内容安全」表单
- 保存后 `SecretKey` 只显示末四位
- 打开审核但缺少必填项时，页面显示对应错误

观众页评论拦截依赖真实腾讯云账号。没有可用密钥时，至少确认未启用审核时发言仍按原流程成功。

- [ ] **Step 3: Commit**

跳过。未经用户明确要求，不创建 git commit。
