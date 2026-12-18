# Funloom 商品、礼物扣费与充值 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台从上架 Funloom 道具里勾选礼物并设置图标，观众页按该列表显示价格，登录后送礼走道具兑换并广播，充值打开 Funloom 结账页。

**Architecture:** `productCatalog.js` 只做合并与校验。`funloomShop.js` 用服务端 SDK 读取道具、兑换、查余额和创建充值会话，并把上架选择写进 `data/products.json`。HTTP 暴露管理接口和观众接口。`hub.broadcast` 把成功的礼物发给正在观看的连接。观众页只根据广播播放动画。

**Tech Stack:** Node 内置 `node:test`、现有 `server/src/http.js` 与 `hub.js`、`@funloom/sdk` 0.2.3 的 `createFunloomServerClient` 与 `createFunloomBrowserClient`、Vite 多页客户端。

## Global Constraints

- 价格以 Funloom `app.getConfig()` 返回的整数 `exchangePrice` 为准。后台不能修改扣费金额。
- `data/products.json` 只保存 `itemId`、`emoji`、`enabled`。名称和价格不写入这个文件。
- 图标在上架时必填，取 1 到 8 个码位。下架项可以没有图标。
- 观众看到的价格是整数 `exchangePrice` 加「钻石」。余额在币种为 `diamonds` 或未返回时也用「钻石」。不做除以 100 的换算。
- 观众接口用请求头 `x-chat-token`。管理接口沿用 `Authorization: Bearer`。
- `POST /api/funloom/recharge` 不传 `planId`。`returnUrl` 只能是允许来源上的 `{origin}/watch`。
- `idempotencyKey` 为 8 到 80 位字母、数字、下划线或短横线，由浏览器每次点击生成一次。
- `INSUFFICIENT_DIAMONDS` 返回 402，文案为「余额不足，请先充值」。未登录返回 401「请先登录」。未上架或图标不合法返回 400。Funloom 未配置返回 503「请先在管理后台填写 Funloom 登录参数」。其他 Funloom 失败返回 502「Funloom 请求失败，请重试」。
- 兑换成功后才广播。失败、余额不足、未登录都不广播。
- 广播事件为 `{ type: 'gift', nickname, avatarUrl, name, emoji }`。公屏文字为 `送出了${name}`。
- 送礼响应只用于更新买家余额。动画和公屏只由 `gift` 广播触发，页面不本地补播。
- 余额不足时不自动打开结账页。
- 自动测试注入假的 Funloom 客户端，不访问真实平台，不真实兑换或支付。
- 平台列表拉取失败时不改 `products.json`。保存成功时丢掉平台已不存在的 `itemId`。

---

## File structure

- `server/src/productCatalog.js`：合并平台道具和本地选择，校验图标。
- `server/src/funloomShop.js`：调用 Funloom、读写 `products.json`、广播礼物。
- `server/src/http.js`：商品、钱包、充值、送礼路由；CORS 放行 `x-chat-token`。
- `server/src/hub.js`：向正在观看的连接广播。
- `server/src/index.js`：创建 shop，并把 hub 的广播函数交给它。
- `server/test/productCatalog.test.js`：纯合并与校验。
- `server/test/funloomShop.test.js`：假客户端下的扣费、广播和充值。
- `client/src/giftCopy.js`：价格和公屏文案。
- `client/src/api.js`：管理端商品读写。
- `client/admin.html`、`client/src/admin.ts`：商品标签页。
- `client/watch.html`、`client/src/watch.ts`、`client/src/styles.css`：礼物、余额、充值。
- `client/test/giftCopy.test.js`：文案。

---

### Task 1: 商品合并与校验

**Files:**
- Create: `server/src/productCatalog.js`
- Test: `server/test/productCatalog.test.js`

**Interfaces:**
- Consumes: 无
- Produces:
  - `mergeCatalog(platformItems, savedItems) -> { itemId, name, exchangePrice, emoji, enabled }[]`
  - `normalizeChoices(inputItems, platformItems) -> { itemId, emoji, enabled }[]`，失败抛出 `{ status: 400, message }`
  - `publicCatalog(merged) -> { itemId, name, exchangePrice, emoji }[]`

- [ ] **Step 1: Write the failing test**

把下面内容写入 `server/test/productCatalog.test.js`。

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeCatalog, normalizeChoices, publicCatalog } from '../src/productCatalog.js'

const platform = [
  { itemId: 'rose', name: '玫瑰', exchangePrice: 10 },
  { itemId: 'beer', name: '啤酒', exchangePrice: 20 },
]

test('merge keeps platform order, name, and price', () => {
  const merged = mergeCatalog(platform, [
    { itemId: 'beer', emoji: '🍺', enabled: true },
    { itemId: 'gone', emoji: '🚀', enabled: true },
  ])
  assert.deepEqual(merged, [
    { itemId: 'rose', name: '玫瑰', exchangePrice: 10, emoji: '', enabled: false },
    { itemId: 'beer', name: '啤酒', exchangePrice: 20, emoji: '🍺', enabled: true },
  ])
})

test('public catalog returns only enabled items', () => {
  const merged = mergeCatalog(platform, [{ itemId: 'rose', emoji: '🌹', enabled: true }])
  assert.deepEqual(publicCatalog(merged), [
    { itemId: 'rose', name: '玫瑰', exchangePrice: 10, emoji: '🌹' },
  ])
})

test('normalize keeps known choices and requires an emoji when enabled', () => {
  const saved = normalizeChoices([
    { itemId: 'rose', emoji: ' 🌹 ', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ], platform)
  assert.deepEqual(saved, [
    { itemId: 'rose', emoji: '🌹', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ])
  assert.throws(() => normalizeChoices([{ itemId: 'rose', emoji: '', enabled: true }], platform), (error) => error.status === 400 && error.message === '请为上架商品填写图标')
  assert.throws(() => normalizeChoices([{ itemId: 'nope', emoji: '🌹', enabled: true }], platform), (error) => error.status === 400 && error.message === '商品不正确')
  assert.throws(() => normalizeChoices([{ itemId: 'rose', emoji: '🌹🌹🌹🌹🌹', enabled: false }], platform), (error) => error.status === 400 && error.message === '图标过长')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/productCatalog.test.js`

Expected: FAIL，找不到 `../src/productCatalog.js`

- [ ] **Step 3: Write minimal implementation**

把下面内容写入 `server/src/productCatalog.js`。

```js
function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value]
}

export function mergeCatalog(platformItems, savedItems) {
  const saved = new Map((Array.isArray(savedItems) ? savedItems : []).map((item) => [item.itemId, item]))
  return platformItems.map((item) => {
    const choice = saved.get(item.itemId)
    return {
      itemId: item.itemId,
      name: item.name,
      exchangePrice: item.exchangePrice,
      emoji: typeof choice?.emoji === 'string' ? choice.emoji : '',
      enabled: choice?.enabled === true,
    }
  })
}

export function publicCatalog(merged) {
  return merged.filter((item) => item.enabled).map((item) => ({
    itemId: item.itemId,
    name: item.name,
    exchangePrice: item.exchangePrice,
    emoji: item.emoji,
  }))
}

export function normalizeChoices(inputItems, platformItems) {
  if (!Array.isArray(inputItems)) throw httpError(400, '商品不正确')
  const known = new Set(platformItems.map((item) => item.itemId))
  const seen = new Set()
  return inputItems.map((row) => {
    const itemId = typeof row?.itemId === 'string' ? row.itemId.trim() : ''
    if (!known.has(itemId) || seen.has(itemId)) throw httpError(400, '商品不正确')
    seen.add(itemId)
    const enabled = row.enabled === true
    const emoji = typeof row?.emoji === 'string' ? row.emoji.trim() : ''
    const length = points(emoji).length
    if (emoji && length > 8) throw httpError(400, '图标过长')
    if (enabled && length < 1) throw httpError(400, '请为上架商品填写图标')
    return { itemId, emoji, enabled }
  })
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/productCatalog.test.js`

Expected: PASS，3 个测试通过

- [ ] **Step 5: Commit**

```bash
git add server/src/productCatalog.js server/test/productCatalog.test.js
git commit -m "feat: merge Funloom items with local gift choices"
```

---

### Task 2: Funloom 商品服务

**Files:**
- Create: `server/src/funloomShop.js`
- Test: `server/test/funloomShop.test.js`

**Interfaces:**
- Consumes: `mergeCatalog`、`normalizeChoices`、`publicCatalog`；`store.loadFunloom()`；`login.viewer(chatToken)` 返回 `{ id, nickname, avatarUrl }` 或空
- Produces: `createFunloomShop(store, login, options)`，`options` 为 `{ createClient, productsFile, broadcast, allowedOrigins }`
  - `adminList() -> { items }`
  - `save(input) -> { items }`
  - `publicList() -> { items }`
  - `wallet(chatToken) -> { balance, currency }`
  - `recharge(chatToken, origin) -> { sessionId, checkoutUrl }`
  - `gift(chatToken, { itemId, idempotencyKey }) -> { balance, name, emoji }`

- [ ] **Step 1: Write the failing test**

把下面内容写入 `server/test/funloomShop.test.js`。

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createFunloomShop } from '../src/funloomShop.js'
import { FunloomApiError } from '@funloom/sdk/errors'

function fixture(client) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom({
    appId: 'app-1',
    appSecret: 'fls_secretvalue',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  })
  const events = []
  const shop = createFunloomShop(store, {
    viewer(token) {
      if (token === 'token-1') return { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
      return null
    },
  }, {
    productsFile: path.join(root, 'data', 'products.json'),
    allowedOrigins: ['http://localhost:5173'],
    broadcast(event) { events.push(event) },
    createClient() { return client },
  })
  return { shop, events, file: path.join(root, 'data', 'products.json') }
}

function catalogClient(extra = {}) {
  return {
    app: { async getConfig() { return { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10 }, { itemId: 'beer', name: '啤酒', exchangePrice: 20 }] } } },
    items: { async exchange() { throw new Error('unused') } },
    wallet: { async getBalance() { return { balance: 30, currency: 'diamonds' } } },
    recharge: { async createSession() { throw new Error('unused') } },
    ...extra,
  }
}

test('save shelves a known item and public list hides the rest', async () => {
  const { shop } = fixture(catalogClient())
  const saved = await shop.save({ items: [
    { itemId: 'rose', emoji: '🌹', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ] })
  assert.equal(saved.items[0].enabled, true)
  assert.equal(saved.items[0].exchangePrice, 10)
  assert.deepEqual(await shop.publicList(), { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10, emoji: '🌹' }] })
})

test('failed platform read does not change the product file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom({
    appId: 'app-1', appSecret: 'fls_secretvalue', apiBaseUrl: 'http://neo.kurangames.cn', frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
  })
  const file = path.join(root, 'data', 'products.json')
  let fail = false
  const shop = createFunloomShop(store, { viewer() { return null } }, {
    productsFile: file,
    allowedOrigins: ['http://localhost:5173'],
    createClient() {
      return {
        app: { async getConfig() {
          if (fail) throw new FunloomApiError({ status: 500, code: 'LLM_FAILED', message: 'down' })
          return { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10 }] }
        } },
      }
    },
  })
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  const before = fs.readFileSync(file, 'utf8')
  fail = true
  await assert.rejects(shop.save({ items: [] }), (error) => error.status === 502 && error.message === 'Funloom 请求失败，请重试')
  assert.equal(fs.readFileSync(file, 'utf8'), before)
})

test('gift broadcasts once after exchange and skips broadcast when balance is short', async () => {
  let calls = 0
  const { shop, events } = fixture(catalogClient({
    items: {
      async exchange(request) {
        calls += 1
        assert.equal(request.funloomUserId, 'user-1')
        assert.equal(request.itemId, 'rose')
        assert.equal(request.idempotencyKey, 'gift-key-1')
        assert.equal(request.planId, undefined)
        return { balance: 20, itemName: '玫瑰' }
      },
    },
  }))
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  const paid = await shop.gift('token-1', { itemId: 'rose', idempotencyKey: 'gift-key-1' })
  assert.deepEqual(paid, { balance: 20, name: '玫瑰', emoji: '🌹' })
  assert.deepEqual(events, [{ type: 'gift', nickname: '小明', avatarUrl: 'https://cdn.example/a.png', name: '玫瑰', emoji: '🌹' }])
  const poor = fixture(catalogClient({
    items: { async exchange() { throw new FunloomApiError({ status: 402, code: 'INSUFFICIENT_DIAMONDS', message: 'nope' }) } },
  }))
  await poor.shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  await assert.rejects(poor.shop.gift('token-1', { itemId: 'rose', idempotencyKey: 'gift-key-2' }), (error) => error.status === 402 && error.message === '余额不足，请先充值')
  assert.deepEqual(poor.events, [])
  assert.equal(calls, 1)
})

test('gift rejects anonymous and unshelved items without calling exchange', async () => {
  let called = false
  const { shop } = fixture(catalogClient({ items: { async exchange() { called = true } } }))
  await assert.rejects(shop.gift('', { itemId: 'rose', idempotencyKey: 'gift-key-1' }), (error) => error.status === 401)
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: false }] })
  await assert.rejects(shop.gift('token-1', { itemId: 'rose', idempotencyKey: 'gift-key-1' }), (error) => error.status === 400 && error.message === '商品未上架')
  assert.equal(called, false)
})

test('recharge creates a session without a plan and rejects a foreign origin', async () => {
  const { shop } = fixture(catalogClient({
    recharge: {
      async createSession(request) {
        assert.equal(request.funloomUserId, 'user-1')
        assert.equal(request.returnUrl, 'http://localhost:5173/watch')
        assert.equal(request.planId, undefined)
        return { sessionId: 'ers_1', checkoutUrl: 'http://neo.kurangames.cn/funloom/external/recharge?sessionId=ers_1' }
      },
    },
  }))
  const session = await shop.recharge('token-1', 'http://localhost:5173')
  assert.equal(session.sessionId, 'ers_1')
  assert.match(session.checkoutUrl, /sessionId=ers_1/)
  await assert.rejects(shop.recharge('token-1', 'https://evil.example'), (error) => error.status === 400 && error.message === '充值回跳地址未放行')
})

test('wallet returns the Funloom balance for the logged-in viewer', async () => {
  const { shop } = fixture(catalogClient())
  assert.deepEqual(await shop.wallet('token-1'), { balance: 30, currency: 'diamonds' })
  await assert.rejects(shop.wallet('missing'), (error) => error.status === 401 && error.message === '请先登录')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/funloomShop.test.js`

Expected: FAIL，找不到 `../src/funloomShop.js`

- [ ] **Step 3: Write minimal implementation**

把下面内容写入 `server/src/funloomShop.js`。

```js
import { createFunloomServerClient } from '@funloom/sdk/server'
import { FunloomApiError } from '@funloom/sdk/errors'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { mergeCatalog, normalizeChoices, publicCatalog } from './productCatalog.js'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function ready(value) {
  return Boolean(value?.appId && value?.appSecret && value?.apiBaseUrl && value?.frontendBaseUrl)
}

function mapError(error) {
  if (error?.status && error.message && !(error instanceof FunloomApiError)) return error
  if (error instanceof FunloomApiError) {
    if (error.code === 'INSUFFICIENT_DIAMONDS') return httpError(402, '余额不足，请先充值')
    if (error.code === 'EXTERNAL_USER_NOT_LINKED' || error.code === 'FUNLOOM_USER_NOT_FOUND') return httpError(401, '请先登录')
  }
  return httpError(502, 'Funloom 请求失败，请重试')
}

function platformRows(config) {
  const items = Array.isArray(config?.items) ? config.items : []
  return items.flatMap((item) => {
    const itemId = typeof item?.itemId === 'string' ? item.itemId.trim() : ''
    const name = typeof item?.name === 'string' ? item.name.trim() : ''
    const exchangePrice = item?.exchangePrice
    if (!itemId || !name || !Number.isInteger(exchangePrice) || exchangePrice < 0) return []
    return [{ itemId, name, exchangePrice }]
  })
}

const keyPattern = /^[A-Za-z0-9_-]{8,80}$/

export function createFunloomShop(store, login, { createClient = createFunloomServerClient, productsFile, broadcast = () => {}, allowedOrigins = [] } = {}) {
  function open() {
    const value = store.loadFunloom()
    if (!ready(value)) throw httpError(503, '请先在管理后台填写 Funloom 登录参数')
    return createClient({ apiBaseUrl: value.apiBaseUrl, appId: value.appId, appSecret: value.appSecret })
  }

  async function loadPlatform() {
    try {
      return platformRows(await open().app.getConfig())
    } catch (error) {
      throw mapError(error)
    }
  }

  function savedItems() {
    const value = readJson(productsFile, { items: [] })
    return Array.isArray(value.items) ? value.items : []
  }

  function player(chatToken) {
    const found = login.viewer(String(chatToken || ''))
    if (!found?.id) throw httpError(401, '请先登录')
    return found
  }

  return {
    async adminList() {
      return { items: mergeCatalog(await loadPlatform(), savedItems()) }
    },
    async save(input) {
      const platform = await loadPlatform()
      const choices = normalizeChoices(input?.items, platform)
      writeJsonAtomic(productsFile, { items: choices })
      return { items: mergeCatalog(platform, choices) }
    },
    async publicList() {
      return { items: publicCatalog(mergeCatalog(await loadPlatform(), savedItems())) }
    },
    async wallet(chatToken) {
      const current = player(chatToken)
      try {
        const balance = await open().wallet.getBalance({ funloomUserId: current.id })
        return { balance: balance.balance, currency: balance.currency || 'diamonds' }
      } catch (error) {
        throw mapError(error)
      }
    },
    async recharge(chatToken, origin) {
      const current = player(chatToken)
      const source = typeof origin === 'string' ? origin.trim() : ''
      if (!allowedOrigins.includes(source)) throw httpError(400, '充值回跳地址未放行')
      try {
        const session = await open().recharge.createSession({
          funloomUserId: current.id,
          returnUrl: `${source}/watch`,
        })
        if (!session?.sessionId || !session?.checkoutUrl) throw httpError(502, 'Funloom 请求失败，请重试')
        return { sessionId: session.sessionId, checkoutUrl: session.checkoutUrl }
      } catch (error) {
        throw mapError(error)
      }
    },
    async gift(chatToken, body) {
      const current = player(chatToken)
      const itemId = typeof body?.itemId === 'string' ? body.itemId.trim() : ''
      const idempotencyKey = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
      if (!keyPattern.test(idempotencyKey)) throw httpError(400, '送礼请求不正确')
      const listed = (await this.publicList()).items.find((item) => item.itemId === itemId)
      if (!listed) throw httpError(400, '商品未上架')
      try {
        const result = await open().items.exchange({
          funloomUserId: current.id,
          itemId,
          idempotencyKey,
        })
        const nickname = String(current.nickname || '').trim() || `玩家${String(current.id).slice(0, 6)}`
        broadcast({
          type: 'gift',
          nickname,
          avatarUrl: String(current.avatarUrl || ''),
          name: result.itemName || listed.name,
          emoji: listed.emoji,
        })
        return { balance: result.balance, name: result.itemName || listed.name, emoji: listed.emoji }
      } catch (error) {
        throw mapError(error)
      }
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/funloomShop.test.js`

Expected: PASS。若 `gift` 在余额不足时仍广播，或 `createSession` 收到 `planId`，测试失败，修正实现后再跑。

- [ ] **Step 5: Commit**

```bash
git add server/src/funloomShop.js server/test/funloomShop.test.js
git commit -m "feat: charge gifts and open Funloom recharge sessions"
```

---

### Task 3: HTTP 路由与观看广播

**Files:**
- Modify: `server/src/hub.js`
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Test: `server/test/funloomShop.test.js`

**Interfaces:**
- Consumes: `createFunloomShop`
- Produces:
  - `attachHub(...).broadcast(event)` 发给 `watching === true` 的连接
  - `createApp({ shop })` 增加下面的路由
  - `index.js` 用迟绑定把 `hub.broadcast` 交给 shop

- [ ] **Step 1: Write the failing test**

在 `server/test/funloomShop.test.js` 末尾追加。文件顶部补上：

```js
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'
import { attachHub } from '../src/hub.js'
```

追加测试：

```js
test('gift route broadcasts to watchers and wallet uses the chat token header', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom({
    appId: 'app-1', appSecret: 'fls_secretvalue', apiBaseUrl: 'http://neo.kurangames.cn', frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
  })
  const login = { viewer(token) { return token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null } }
  let broadcast = () => {}
  const shop = createFunloomShop(store, login, {
    productsFile: path.join(root, 'data', 'products.json'),
    allowedOrigins: ['http://localhost:5173'],
    broadcast(event) { broadcast(event) },
    createClient() {
      return catalogClient({
        items: { async exchange() { return { balance: 9, itemName: '玫瑰' } } },
      })
    },
  })
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  const room = createLiveRoom({ openSession: async () => ({ sessionId: 'sess', ready: async () => {}, subscribe() { return () => {} }, close: async () => {} }) })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], shop })
  broadcast = attachHub(server, { room, allowedOrigins: ['http://localhost:5173'], viewer: login.viewer }).broadcast
  const base = await listen(server)
  const denied = await fetch(base + '/api/admin/products')
  assert.equal(denied.status, 401)
  const listed = await fetch(base + '/api/products')
  assert.equal((await listed.json()).items[0].name, '玫瑰')
  const { WebSocket } = await import('ws')
  const socket = new WebSocket(base.replace('http', 'ws') + '/ws')
  await new Promise((resolve) => socket.once('open', resolve))
  socket.send(JSON.stringify({ type: 'watch' }))
  await new Promise((resolve) => socket.once('message', resolve))
  const giftMessage = new Promise((resolve) => {
    socket.on('message', (data) => {
      const message = JSON.parse(data.toString())
      if (message.type === 'gift') resolve(message)
    })
  })
  const paid = await fetch(base + '/api/gifts', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'token-1', origin: 'http://localhost:5173' },
    body: JSON.stringify({ itemId: 'rose', idempotencyKey: 'gift-key-1' }),
  })
  assert.equal(paid.status, 200)
  assert.equal((await paid.json()).balance, 9)
  assert.equal((await giftMessage).emoji, '🌹')
  const balance = await fetch(base + '/api/funloom/wallet', { headers: { 'x-chat-token': 'token-1' } })
  assert.deepEqual(await balance.json(), { balance: 30, currency: 'diamonds' })
  socket.close()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/funloomShop.test.js`

Expected: FAIL，`/api/products` 为 404，或 `broadcast` 不是函数

- [ ] **Step 3: Write minimal implementation**

在 `server/src/hub.js` 的 `attachHub` 返回值里，于 `publishAudience` 旁增加：

```js
  const broadcast = (event) => {
    for (const socket of sockets) {
      if (socket.watching) send(socket, event)
    }
  }
  return { publishAudience, broadcast }
```

原来的 `return { publishAudience }` 删掉，只留这一处返回。

在 `server/src/http.js` 的 `applyCors` 里，把允许的请求头改成：

```js
res.setHeader('access-control-allow-headers', 'authorization,content-type,x-chat-token')
```

`createApp` 的参数增加 `shop = null`。在 `GET /api/funloom/login` 那一组附近加入：

```js
      function chatToken(req) {
        const value = req.headers['x-chat-token']
        return typeof value === 'string' ? value : ''
      }
      if (shop && req.method === 'GET' && url.pathname === '/api/admin/products') return send(res, 200, await shop.adminList())
      if (shop && req.method === 'PUT' && url.pathname === '/api/admin/products') {
        return send(res, 200, await shop.save(await readBody(req)))
      }
      if (shop && req.method === 'GET' && url.pathname === '/api/products') return send(res, 200, await shop.publicList())
      if (shop && req.method === 'GET' && url.pathname === '/api/funloom/wallet') return send(res, 200, await shop.wallet(chatToken(req)))
      if (shop && req.method === 'POST' && url.pathname === '/api/funloom/recharge') {
        return send(res, 200, await shop.recharge(chatToken(req), req.headers.origin || ''))
      }
      if (shop && req.method === 'POST' && url.pathname === '/api/gifts') {
        return send(res, 200, await shop.gift(chatToken(req), await readBody(req)))
      }
```

`GET /api/admin/products` 和 `PUT /api/admin/products` 已经会被 `needsAdmin` 拦住，因为路径以 `/api/admin/` 开头。不要给 `/api/products`、`/api/gifts`、`/api/funloom/wallet`、`/api/funloom/recharge` 加管理口令。

在 `server/src/index.js` 里，`createApp` 之前创建 shop，广播函数先留空，`attachHub` 之后再赋上：

```js
import { createFunloomShop } from './funloomShop.js'

let broadcastGift = () => {}
const shop = createFunloomShop(store, funloomLogin, {
  productsFile: path.join(root, 'data', 'products.json'),
  allowedOrigins,
  broadcast: (event) => broadcastGift(event),
})
```

把 `shop` 放进 `createApp({ ... })`。现有的：

```js
publishAudience = attachHub(server, {
  room,
  allowedOrigins,
  viewer: (token) => funloomLogin.viewer(token),
  virtualOnline: () => store.loadSchedule().virtualOnline,
}).publishAudience
```

改成：

```js
const hub = attachHub(server, {
  room,
  allowedOrigins,
  viewer: (token) => funloomLogin.viewer(token),
  virtualOnline: () => store.loadSchedule().virtualOnline,
})
publishAudience = hub.publishAudience
broadcastGift = hub.broadcast
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/funloomShop.test.js server/test/liveHttp.test.js server/test/funloomLogin.test.js`

Expected: PASS。已有直播和登录测试仍通过。

- [ ] **Step 5: Commit**

```bash
git add server/src/hub.js server/src/http.js server/src/index.js server/test/funloomShop.test.js
git commit -m "feat: expose product, gift, and recharge routes"
```

---

### Task 4: 管理后台商品标签页

**Files:**
- Create: `client/src/giftCopy.js`
- Test: `client/test/giftCopy.test.js`
- Modify: `client/src/api.js`
- Modify: `client/test/api.test.js`
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/styles.css`

**Interfaces:**
- Consumes: `GET/PUT /api/admin/products`，响应 `{ items: [{ itemId, name, exchangePrice, emoji, enabled }] }`
- Produces: `diamondLabel(amount)`、`giftCaption(name)`；`api().getProducts()`、`api().saveProducts(value)`

- [ ] **Step 1: Write the failing test**

`client/test/giftCopy.test.js`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { diamondLabel, giftCaption } from '../src/giftCopy.js'

test('gift copy uses diamonds and the send caption', () => {
  assert.equal(diamondLabel(10), '10 钻石')
  assert.equal(giftCaption('玫瑰'), '送出了玫瑰')
})
```

在 `client/test/api.test.js` 追加：

```js
test('product save uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization, options.body])
    return { ok: true, json: async () => ({ items: [] }) }
  })
  await client.saveProducts({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/products')
  assert.equal(calls[0][1], 'PUT')
  assert.equal(calls[0][2], 'Bearer secret')
  assert.match(calls[0][3], /rose/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/giftCopy.test.js client/test/api.test.js`

Expected: FAIL，`giftCopy.js` 不存在，或 `saveProducts` 不是函数

- [ ] **Step 3: Write minimal implementation**

`client/src/giftCopy.js`：

```js
export function diamondLabel(amount) {
  return `${amount} 钻石`
}

export function giftCaption(name) {
  return `送出了${name}`
}
```

在 `client/src/api.js` 的返回对象里加入：

```js
    getProducts: () => request('/api/admin/products'),
    saveProducts: (value) => request('/api/admin/products', { method: 'PUT', body: JSON.stringify(value) }),
```

`client/admin.html` 的标签栏在 Guhwoo 按钮后加：

```html
        <button type="button" id="tab-products" role="tab" aria-selected="false" aria-controls="panel-products">商品</button>
```

在 `panel-guhwoo` 结束标签后、`</main>` 前加：

```html
      <div id="panel-products" role="tabpanel" hidden>
        <h2>商品 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">名称和价格来自 Funloom，这里不能修改。勾选上架后，观众页把它显示为礼物。上架的商品要填一个图标。</span></span></h2>
        <p id="products-error" class="error"></p>
        <p class="mask" id="products-empty">还没有可上架的道具</p>
        <table class="schedule-table">
          <thead>
            <tr><th>上架</th><th>名称</th><th>价格</th><th>图标</th></tr>
          </thead>
          <tbody id="product-rows"></tbody>
        </table>
        <button type="button" id="save-products">保存商品</button>
      </div>
```

`client/src/styles.css` 在 `.gifts button span:last-child` 规则旁改成按类名上色，避免价格抢走名称的颜色：

```css
.gifts .gift-name, .gifts .gift-price { font-size: 12px; color: #57534e; }
```

删掉 `.gifts button span:last-child { font-size: 12px; color: #57534e; }`。

`client/src/admin.ts` 增加商品面板。在现有 tab 常量旁声明：

```ts
import { diamondLabel } from './giftCopy.js'

const tabProducts = document.querySelector<HTMLButtonElement>('#tab-products')!
const panelProducts = document.querySelector<HTMLElement>('#panel-products')!
const productRows = document.querySelector<HTMLElement>('#product-rows')!
const productsEmpty = document.querySelector<HTMLElement>('#products-empty')!
const productsError = document.querySelector<HTMLElement>('#products-error')!
const saveProducts = document.querySelector<HTMLButtonElement>('#save-products')!
```

把 `panels` 和 `tabs` 扩成包含 `products: panelProducts` 与 `products: tabProducts`。`showConfig` 已按这两个对象切换，不用再写一套隐藏逻辑。

```ts
tabProducts.addEventListener('click', () => {
  showConfig('products')
  loadProducts().catch((reason) => { productsError.textContent = reason instanceof Error ? reason.message : '商品暂时无法加载' })
})

async function loadProducts() {
  productsError.textContent = ''
  const body = await client().getProducts()
  const items = body.items || []
  productRows.replaceChildren()
  productsEmpty.hidden = items.length > 0
  for (const item of items) {
    const row = document.createElement('tr')
    const shelf = document.createElement('input')
    shelf.type = 'checkbox'
    shelf.checked = item.enabled === true
    shelf.dataset.role = 'enabled'
    const emoji = document.createElement('input')
    emoji.value = item.emoji || ''
    emoji.maxLength = 8
    emoji.dataset.role = 'emoji'
    row.dataset.itemId = item.itemId
    const cells = [shelf, item.name, diamondLabel(item.exchangePrice), emoji]
    for (const cell of cells) {
      const td = document.createElement('td')
      if (typeof cell === 'string') td.textContent = cell
      else td.append(cell)
      row.append(td)
    }
    productRows.append(row)
  }
}

saveProducts.addEventListener('click', async () => {
  productsError.textContent = ''
  const items = [...productRows.querySelectorAll('tr')].map((row) => ({
    itemId: row.dataset.itemId,
    emoji: (row.querySelector('[data-role="emoji"]') as HTMLInputElement).value,
    enabled: (row.querySelector('[data-role="enabled"]') as HTMLInputElement).checked,
  }))
  try {
    await client().saveProducts({ items })
    showNote('商品已保存')
    await loadProducts()
  } catch (reason) {
    productsError.textContent = reason instanceof Error ? reason.message : '商品暂时无法加载'
  }
})
```

`showNote` 已存在于 `admin.ts`。保存成功后只调用一次 `loadProducts()`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/giftCopy.test.js client/test/api.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add client/src/giftCopy.js client/test/giftCopy.test.js client/src/api.js client/test/api.test.js client/admin.html client/src/admin.ts client/src/styles.css
git commit -m "feat: add the admin product shelf"
```

---

### Task 5: 观众页礼物、余额与充值

**Files:**
- Modify: `client/watch.html`
- Modify: `client/src/watch.ts`
- Modify: `client/src/styles.css`

**Interfaces:**
- Consumes: `GET /api/products`、`GET /api/funloom/wallet`、`POST /api/funloom/recharge`、`POST /api/gifts`、WebSocket `gift`、`diamondLabel`、`giftCaption`、`createFunloomBrowserClient`
- Produces: 观众页礼物栏、余额、充值按钮

- [ ] **Step 1: Write the failing test**

没有单独的 DOM 测试。本步把页面合同写成断言，确认入口不再写死礼物，并有充值按钮。新建 `client/test/watchMarkup.test.js`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('watch page loads gifts from the server and has a recharge control', () => {
  const html = fs.readFileSync(new URL('../watch.html', import.meta.url), 'utf8')
  assert.equal(html.includes('data-gift='), false)
  assert.match(html, /id="gifts"/)
  assert.match(html, /id="recharge"/)
  assert.match(html, /id="wallet"/)
  assert.match(html, /id="gifts-status"/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，页面仍有 `data-gift=`，且没有 `#recharge`

- [ ] **Step 3: Write minimal implementation**

`client/watch.html` 里，用下面这段替换现有 `#gifts` 整块（含五个写死按钮）：

```html
        <p id="wallet" class="row" hidden><span id="balance"></span><button id="recharge" type="button">充值</button></p>
        <p id="gifts-status" class="mask" hidden>商品暂时无法加载</p>
        <div id="gifts" class="gifts" aria-label="礼物"></div>
```

`client/src/watch.ts` 顶部增加：

```ts
import { diamondLabel, giftCaption } from './giftCopy.js'
```

删掉现有对 `#gifts` 的点击监听，它读的是写死的 `data-gift`。改成：

```ts
const walletRow = document.querySelector<HTMLElement>('#wallet')!
const balance = document.querySelector<HTMLElement>('#balance')!
const recharge = document.querySelector<HTMLButtonElement>('#recharge')!
const giftsStatus = document.querySelector<HTMLElement>('#gifts-status')!

function floatGift(symbol: string) {
  const lane = giftLane % 3
  giftLane += 1
  const gift = document.createElement('span')
  gift.className = 'gift-float'
  gift.textContent = symbol
  gift.setAttribute('aria-hidden', 'true')
  gift.style.right = `${16 + lane * 36}px`
  gift.style.animationDelay = `${lane * 0.18}s`
  const travel = Math.max(140, stage.clientHeight - 88)
  gift.style.setProperty('--gift-rise', `-${travel}px`)
  stage.append(gift)
  gift.addEventListener('animationend', () => gift.remove())
}

function renderGifts(items: { itemId: string, name: string, exchangePrice: number, emoji: string }[]) {
  gifts.replaceChildren()
  for (const item of items) {
    const button = document.createElement('button')
    button.type = 'button'
    button.dataset.itemId = item.itemId
    const icon = document.createElement('span')
    icon.textContent = item.emoji
    icon.setAttribute('aria-hidden', 'true')
    const name = document.createElement('span')
    name.className = 'gift-name'
    name.textContent = item.name
    const price = document.createElement('span')
    price.className = 'gift-price'
    price.textContent = diamondLabel(item.exchangePrice)
    button.append(icon, name, price)
    button.addEventListener('click', () => sendGift(button, item.itemId))
    gifts.append(button)
  }
}

async function loadGifts() {
  giftsStatus.hidden = true
  try {
    const response = await fetch('/api/products')
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || '商品暂时无法加载')
    renderGifts(body.items || [])
  } catch (reason) {
    gifts.replaceChildren()
    giftsStatus.hidden = false
    giftsStatus.textContent = reason instanceof Error ? reason.message : '商品暂时无法加载'
  }
}

async function refreshWallet() {
  if (!player?.chatToken) {
    walletRow.hidden = true
    return
  }
  const response = await fetch('/api/funloom/wallet', { headers: { 'x-chat-token': player.chatToken } })
  const body = await response.json().catch(() => ({}))
  if (!response.ok) {
    error.textContent = body.error || '余额暂时无法读取'
    return
  }
  walletRow.hidden = false
  balance.textContent = body.currency && body.currency !== 'diamonds' ? `${body.balance} ${body.currency}` : diamondLabel(body.balance)
}

async function sendGift(button: HTMLButtonElement, itemId: string) {
  if (!player?.chatToken) {
    error.textContent = '请先登录'
    return
  }
  button.disabled = true
  const idempotencyKey = `gift-${crypto.randomUUID()}`
  try {
    const response = await fetch('/api/gifts', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-chat-token': player.chatToken },
      body: JSON.stringify({ itemId, idempotencyKey }),
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || '送礼失败，请重试')
    balance.textContent = diamondLabel(body.balance)
    walletRow.hidden = false
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : '送礼失败，请重试'
  } finally {
    button.disabled = false
  }
}

recharge.addEventListener('click', async () => {
  if (!player?.chatToken) {
    error.textContent = '请先登录'
    return
  }
  recharge.disabled = true
  try {
    const response = await fetch('/api/funloom/recharge', {
      method: 'POST',
      headers: { 'x-chat-token': player.chatToken },
    })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body.error || '充值暂时无法开始')
    const config = await loginConfig()
    const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
    const funloom = createFunloomBrowserClient({
      appId: config.appId,
      apiBaseUrl: config.apiBaseUrl,
      frontendBaseUrl: config.frontendBaseUrl,
      window,
    })
    funloom.recharge.openCheckoutUrl(body.checkoutUrl)
  } catch (reason) {
    error.textContent = reason instanceof Error ? reason.message : '充值暂时无法开始'
    recharge.disabled = false
  }
})

async function finishRecharge() {
  const query = new URLSearchParams(location.search)
  if (!query.get('funloomSessionId')) return
  try {
    const config = await loginConfig()
    if (!config.configured) throw new Error('请先在管理后台填写 Funloom 登录参数')
    const { createFunloomBrowserClient } = await import('@funloom/sdk/browser')
    const funloom = createFunloomBrowserClient({
      appId: config.appId,
      apiBaseUrl: config.apiBaseUrl,
      frontendBaseUrl: config.frontendBaseUrl,
      window,
    })
    const parsed = funloom.recharge.parseReturnUrl(location.href)
    if (!parsed.sessionId) return
    const session = await funloom.recharge.pollPublicSession(parsed.sessionId)
    window.history.replaceState(null, '', '/watch')
    if (session.status === 'paid') {
      giftsStatus.hidden = false
      giftsStatus.textContent = '充值已到账'
      await refreshWallet()
    } else if (['failed', 'expired', 'canceled', 'cancelled'].includes(session.status)) {
      error.textContent = '支付未完成'
    } else {
      error.textContent = '充值结果暂时无法确认'
    }
  } catch {
    window.history.replaceState(null, '', '/watch')
    error.textContent = '充值结果暂时无法确认'
  }
}
```

`onRoomEvent` 增加礼物分支，放在 `chat` 分支后面：

```ts
  if (event.type === 'gift') {
    addScreen({ nickname: event.nickname, avatarUrl: event.avatarUrl, text: giftCaption(event.name || '') })
    if (event.emoji) floatGift(event.emoji)
  }
```

`onRoomEvent` 的参数类型补上 `name?: string` 和 `emoji?: string`。

`showPlayer` 末尾调用 `refreshWallet()`。把文件末尾现有的启动序列换成：

```ts
await loadGifts()
const returning = await finishCallback().catch((reason) => {
  loginError.textContent = reason instanceof Error ? reason.message : 'Funloom 登录失败，请重试'
  return true
})
if (!returning) {
  const saved = storedPlayer()
  if (saved) showPlayer(saved)
  await finishRecharge()
}
if (!socket) connect()
updateComposer()
refreshLobby()?.catch(() => {})
```

`finishCallback` 返回 true 时不再解析充值。`finishRecharge` 不要调用 `loadGifts`，也不要 `gifts.replaceChildren()`。余额不足时 `sendGift` 只把「余额不足，请先充值」写进 `#error`，不要打开充值页。`#gifts-status` 继续用 `.mask` 样式，加载失败和「充值已到账」都写在这里。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js client/test/giftCopy.test.js`

Expected: PASS，`watch.html` 不再包含 `data-gift=`

再跑服务端回归：

Run: `node --test server/test/*.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add client/watch.html client/src/watch.ts client/src/styles.css client/test/watchMarkup.test.js
git commit -m "feat: show shelved gifts and recharge on the watch page"
```

---

## 人工验证

自动测试不访问真实 Funloom。实现完成后由人在页面上确认：

1. 管理后台填写已有 Funloom 参数后，打开「商品」，能看到平台上已经配置的道具和价格。
2. 勾选一项，填图标，保存。观众页礼物栏只出现这项，价格与后台一致。
3. 未登录点击礼物或充值，提示「请先登录」。
4. 登录后能看到余额。余额足够时送礼，钻石减少，自己和其他打开观众页的人都能看到动画，公屏是「送出了」加道具名。
5. 余额不足时提示「余额不足，请先充值」，画面不自动跳转，其他观众看不到这次礼物。
6. 点击充值进入 Funloom 结账页。支付成功回到观众页后看到「充值已到账」，余额更新。取消支付看到「支付未完成」。

## Self-review

- 规格里的上架、图标、实时价格、公开列表、兑换后广播、402、不指定套餐、回跳来源、假客户端测试，分别落在 Task 1 到 Task 5。
- 观众页不根据送礼响应本地补播，只处理 `gift` 广播。
- 平台读取失败不写文件，由 Task 2 的失败测试锁住。
