import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createFunloomShop } from '../src/funloomShop.js'
import { FunloomApiError } from '@funloom/sdk/errors'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'
import { attachHub } from '../src/hub.js'
import { adminLogin, adminUsersFor } from './adminAuth.js'

function funloomPayload(overrides = {}) {
  return {
    active: 'official',
    official: {
      appId: 'app-1',
      appSecret: 'fls_secretvalue',
      apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
      hostOrigin: '',
    },
    test: {
      appId: '',
      appSecret: '',
      apiBaseUrl: '',
      frontendBaseUrl: '',
      hostOrigin: '',
    },
    ...overrides,
  }
}

function fixture(client, extra = {}) {
  const root = extra.root || fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = extra.store || createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  if (!extra.store) {
    store.saveFunloom(funloomPayload())
  }
  const events = extra.events || []
  const contributions = extra.contributions || []
  const spends = extra.spends || []
  const shop = createFunloomShop(store, {
    viewer(token) {
      if (token === 'token-1') return { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
      return null
    },
  }, {
    productsFile: path.join(root, 'data', 'products.json'),
    holdsFile: extra.holdsFile === undefined ? path.join(root, 'data', 'danmakuHolds.json') : extra.holdsFile,
    allowedOrigins: ['http://localhost:5173'],
    broadcast(event) { events.push(event) },
    onContribution(entry) { contributions.push(entry) },
    onSpend(entry) { spends.push(entry) },
    wait: extra.wait || (async () => {}),
    retryDelays: extra.retryDelays || [0, 0],
    createClient() { return client },
  })
  return { shop, events, contributions, spends, file: path.join(root, 'data', 'products.json'), root, store }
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

test('admin can read a viewer KK balance by Funloom user id', async () => {
  const asked = []
  const { shop } = fixture(catalogClient({
    wallet: {
      async getBalance(request) {
        asked.push(request)
        return { balance: 1821, currency: 'diamonds' }
      },
    },
  }))
  assert.equal(await shop.balanceFor('user-1'), 1821)
  assert.deepEqual(asked, [{ funloomUserId: 'user-1' }])
})

test('save shelves a known item and public list hides the rest', async () => {
  const { shop } = fixture(catalogClient())
  const saved = await shop.save({ items: [
    { itemId: 'rose', emoji: '🌹', enabled: true },
    { itemId: 'beer', emoji: '', enabled: false },
  ] })
  assert.equal(saved.items[0].enabled, true)
  assert.equal(saved.items[0].exchangePrice, 10)
  assert.deepEqual(await shop.publicList(), { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10, seconds: 0, emoji: '🌹' }] })
})

test('failed platform read does not change the product file', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom(funloomPayload())
  const file = path.join(root, 'data', 'products.json')
  const shop = createFunloomShop(store, { viewer() { return null } }, {
    productsFile: file,
    allowedOrigins: ['http://localhost:5173'],
    createClient() {
      return {
        app: { async getConfig() {
          throw new FunloomApiError({ status: 500, code: 'LLM_FAILED', message: 'down' })
        } },
      }
    },
  })
  await assert.rejects(shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] }), (error) => error.status === 502 && error.message === 'Funloom 请求失败，请重试')
  assert.equal(fs.existsSync(file), false)
})

test('cached catalog lists and saves without calling Funloom again', async () => {
  let calls = 0
  let fail = false
  const { shop, file } = fixture({
    app: { async getConfig() {
      calls += 1
      if (fail) throw new FunloomApiError({ status: 500, code: 'LLM_FAILED', message: 'down' })
      return { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10 }] }
    } },
  })
  const first = await shop.adminList()
  assert.equal(first.items[0].name, '玫瑰')
  assert.equal(calls, 1)
  fail = true
  const again = await shop.adminList()
  assert.equal(again.items[0].name, '玫瑰')
  const saved = await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true, seconds: 60 }] })
  assert.equal(saved.items[0].enabled, true)
  assert.equal(saved.items[0].seconds, 60)
  assert.deepEqual(await shop.publicList(), { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10, seconds: 60, emoji: '🌹' }] })
  assert.equal(calls, 1)
  const stored = JSON.parse(fs.readFileSync(file, 'utf8'))
  assert.equal(stored.platform[0].name, '玫瑰')
  assert.equal(stored.items[0].enabled, true)
})

test('refresh reloads Funloom items and a failed refresh keeps the cached catalog', async () => {
  let calls = 0
  let fail = false
  let name = '玫瑰'
  const { shop, file } = fixture({
    app: { async getConfig() {
      calls += 1
      if (fail) throw new FunloomApiError({ status: 500, code: 'LLM_FAILED', message: 'down' })
      return { items: [{ itemId: 'rose', name, exchangePrice: 10 }] }
    } },
  })
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  name = '红玫瑰'
  const refreshed = await shop.refresh()
  assert.equal(refreshed.items[0].name, '红玫瑰')
  assert.equal(refreshed.items[0].enabled, true)
  assert.equal(calls, 2)
  const before = fs.readFileSync(file, 'utf8')
  fail = true
  await assert.rejects(shop.refresh(), (error) => error.status === 502 && error.message === 'Funloom 请求失败，请重试')
  assert.equal(fs.readFileSync(file, 'utf8'), before)
  assert.equal((await shop.publicList()).items[0].name, '红玫瑰')
  assert.equal(calls, 3)
})

test('a new shop reads the saved platform catalog without calling Funloom', async () => {
  const { shop, file } = fixture(catalogClient())
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  const root = path.dirname(path.dirname(file))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  let calls = 0
  const next = createFunloomShop(store, { viewer() { return null } }, {
    productsFile: file,
    allowedOrigins: ['http://localhost:5173'],
    createClient() {
      return {
        app: { async getConfig() {
          calls += 1
          throw new FunloomApiError({ status: 500, code: 'LLM_FAILED', message: 'down' })
        } },
      }
    },
  })
  assert.equal((await next.adminList()).items[0].name, '玫瑰')
  assert.equal((await next.publicList()).items[0].name, '玫瑰')
  const saved = await next.save({ items: [{ itemId: 'rose', enabled: false }] })
  assert.equal(saved.items[0].enabled, false)
  assert.equal(calls, 0)
})

test('gift broadcasts once after exchange and skips broadcast when balance is short', async () => {
  let calls = 0
  const { shop, events, contributions } = fixture(catalogClient({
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
  assert.deepEqual(contributions, [{ playerId: 'user-1', amount: 10 }])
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
  await assert.rejects(shop.gift('token-1', { itemId: 'rose', idempotencyKey: 'gift-key-1' }), (error) => error.status === 400 && error.message === '弹幕未启用')
  assert.equal(called, false)
})

test('recharge creates a session without a plan and rejects a foreign origin', async () => {
  const { shop } = fixture(catalogClient({
    recharge: {
      async createSession(request) {
        assert.equal(request.funloomUserId, 'user-1')
        assert.match(request.returnUrl, /^http:\/\/(localhost|192\.168\.1\.20):5173\/watch$/)
        assert.equal(request.planId, undefined)
        return { sessionId: 'ers_1', checkoutUrl: 'http://neo.kurangames.cn/funloom/external/recharge?sessionId=ers_1' }
      },
    },
  }))
  const session = await shop.recharge('token-1', 'http://localhost:5173')
  assert.equal(session.sessionId, 'ers_1')
  assert.match(session.checkoutUrl, /sessionId=ers_1/)
  await assert.rejects(shop.recharge('token-1', 'https://evil.example'), (error) => error.status === 400 && error.message === '充值回跳地址未放行')
  const lan = await shop.recharge('token-1', 'http://192.168.1.20:5173')
  assert.equal(lan.sessionId, 'ers_1')
})

test('wallet returns the Funloom balance for the logged-in viewer', async () => {
  const { shop } = fixture(catalogClient())
  assert.deepEqual(await shop.wallet('token-1'), { balance: 30, currency: 'diamonds' })
  await assert.rejects(shop.wallet('missing'), (error) => error.status === 401 && error.message === '请先登录')
})

test('wallet asks the viewer to login again when Funloom rejects the old app authorization', async () => {
  const { shop } = fixture({
    app: { async getConfig() { return { items: [] } } },
    wallet: {
      async getBalance() {
        throw new FunloomApiError({
          message: 'The requested payer has not authorized this game',
          status: 403,
          code: 'USER_AUTHORIZATION_REQUIRED',
        })
      },
    },
    items: { async exchange() { return { balance: 0 } } },
    recharge: { async createSession() { return { sessionId: 'ers_1', checkoutUrl: 'http://neo.kurangames.cn/funloom/external/recharge?sessionId=ers_1' } } },
  })
  await assert.rejects(shop.wallet('token-1'), (error) => error.status === 401 && error.message === '请先登录')
})

test('gift route broadcasts to watchers and wallet uses the chat token header', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom(funloomPayload())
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
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], shop, adminUsers: adminUsersFor(root) })
  broadcast = attachHub(server, { room, allowedOrigins: ['http://localhost:5173'], viewer: login.viewer }).broadcast
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const listedAdmin = await fetch(base + '/api/admin/products', { headers })
  assert.equal(listedAdmin.status, 200)
  const listed = await fetch(base + '/api/products')
  assert.equal((await listed.json()).items[0].name, '玫瑰')
  const refreshed = await fetch(base + '/api/admin/products/refresh', { method: 'POST', headers })
  assert.equal(refreshed.status, 200)
  assert.equal((await refreshed.json()).items[0].name, '玫瑰')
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
  server.close()
})

test('danmaku exchange spends the tier price and records the same amount of KK', async () => {
  const { shop, events, contributions } = fixture(catalogClient({
    app: { async getConfig() { return { items: [{ itemId: 'green-1', name: '绿色弹幕', exchangePrice: 30 }] } } },
    items: {
      async exchange(request) {
        assert.equal(request.funloomUserId, 'user-1')
        assert.equal(request.itemId, 'green-1')
        assert.equal(request.idempotencyKey, 'danmaku-key-1')
        return { balance: 70, itemName: '绿色弹幕' }
      },
    },
  }))
  await shop.save({ items: [{ itemId: 'green-1', enabled: true, seconds: 90 }] })
  const paid = await shop.danmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' })
  assert.deepEqual(paid, { balance: 70, currency: 'diamonds', name: '绿色弹幕', price: 30, seconds: 90, tier: 'green' })
  assert.deepEqual(contributions, [{ playerId: 'user-1', amount: 30 }])
  assert.deepEqual(events, [])
  const poor = fixture(catalogClient({
    app: { async getConfig() { return { items: [{ itemId: 'green-1', name: '绿色弹幕', exchangePrice: 30 }] } } },
    items: { async exchange() { throw new FunloomApiError({ status: 402, code: 'INSUFFICIENT_DIAMONDS', message: 'nope' }) } },
  }))
  await poor.shop.save({ items: [{ itemId: 'green-1', enabled: true, seconds: 90 }] })
  await assert.rejects(poor.shop.danmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-2' }), (error) => error.status === 402 && error.message === '余额不足，请先充值')
  assert.deepEqual(poor.contributions, [])
})

test('a known balance lets the danmaku be quoted before Funloom charges', async () => {
  let exchanged = false
  let release = () => {}
  const gate = new Promise((resolve) => { release = resolve })
  const { shop, contributions } = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'green-1', name: '绿色弹幕', exchangePrice: 30 }] } } },
    items: {
      async exchange() {
        exchanged = true
        await gate
        return { balance: 70, itemName: '绿色弹幕' }
      },
    },
  }))
  await shop.save({ items: [{ itemId: 'green-1', enabled: true, seconds: 90 }] })
  await shop.wallet('token-1')
  const preview = await shop.quoteDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(exchanged, false)
  assert.equal(preview.balance, 20)
  assert.equal(preview.tier, 'green')
  await assert.rejects(shop.quoteDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-3' }), (error) => error.status === 402 && error.message === '余额不足，请先充值')
  assert.equal(exchanged, false)
  const settled = shop.collectDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(exchanged, true)
  release()
  assert.equal((await settled).balance, 70)
  assert.deepEqual(contributions, [{ playerId: 'user-1', amount: 30 }])
})

test('an unread danmaku hold is released without charging Funloom', async () => {
  let exchanged = false
  const { shop, contributions } = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'green-1', name: '绿色弹幕', exchangePrice: 30 }] } } },
    items: { async exchange() { exchanged = true; return { balance: 20, itemName: '绿色弹幕' } } },
  }))
  await shop.save({ items: [{ itemId: 'green-1', enabled: true, seconds: 90 }] })
  await shop.wallet('token-1')
  const preview = await shop.quoteDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(preview.balance, 20)
  const released = await shop.releaseDanmaku('token-1', { idempotencyKey: 'danmaku-key-1' })
  assert.equal(exchanged, false)
  assert.equal(released.balance, 50)
  assert.deepEqual(contributions, [])
  await assert.rejects(shop.collectDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' }), (error) => error.status === 400)
})

test('a two-decimal balance can buy a cheaper danmaku and keeps the remainder', async () => {
  const { shop, contributions } = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 135.67, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }, { itemId: 'blue-1', name: '蓝色 SC', exchangePrice: 54 }, { itemId: 'green-1', name: '绿色 SC', exchangePrice: 200 }] } } },
    items: {
      async exchange() { return { balance: 134.67, itemName: '普通弹幕' } },
    },
  }))
  await shop.save({ items: [
    { itemId: 'plain-1', enabled: true, seconds: 0 },
    { itemId: 'blue-1', enabled: true, seconds: 100 },
    { itemId: 'green-1', enabled: true, seconds: 200 },
  ] })
  assert.deepEqual(await shop.wallet('token-1'), { balance: 135.67, currency: 'diamonds' })
  const preview = await shop.quoteDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(preview.balance, 134.67)
  assert.equal(preview.price, 1)
  const paid = await shop.collectDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(paid.balance, 134.67)
  assert.deepEqual(contributions, [{ playerId: 'user-1', amount: 1 }])
  const blue = await shop.quoteDanmaku('token-1', { itemId: 'blue-1', idempotencyKey: 'danmaku-key-2' })
  assert.equal(blue.balance, 80.67)
  await shop.releaseDanmaku('token-1', { idempotencyKey: 'danmaku-key-2' })
  await assert.rejects(shop.quoteDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-3' }), (error) => error.status === 402 && error.message === '余额不足，请先充值')
})

test('platform items may use a two-decimal KK price', async () => {
  const { shop } = fixture(catalogClient({
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1.5 }] } } },
    wallet: { async getBalance() { return { balance: 10.25, currency: 'diamonds' } } },
  }))
  await shop.save({ items: [{ itemId: 'plain-1', enabled: true, seconds: 0 }] })
  assert.deepEqual(await shop.publicList(), { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1.5, seconds: 0, emoji: '' }] })
  const preview = await shop.quoteDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(preview.price, 1.5)
  assert.equal(preview.balance, 8.75)
})

test('collect retries a transient Funloom failure and then charges', async () => {
  let calls = 0
  const { shop, contributions, spends } = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }] } } },
    items: {
      async exchange() {
        calls += 1
        if (calls === 1) throw new Error('fetch failed')
        return { balance: 49, itemName: '普通弹幕' }
      },
    },
  }))
  await shop.save({ items: [{ itemId: 'plain-1', enabled: true, seconds: 0 }] })
  await shop.wallet('token-1')
  await shop.quoteDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  const paid = await shop.collectDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(calls, 2)
  assert.equal(paid.balance, 49)
  assert.deepEqual(contributions, [{ playerId: 'user-1', amount: 1 }])
  assert.equal(spends.at(-1).status, 'charged')
  assert.equal(spends.at(-1).price, 1)
})

test('a transient collect failure keeps the hold for a later retry', async () => {
  let calls = 0
  const { shop, contributions } = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }] } } },
    items: {
      async exchange() {
        calls += 1
        if (calls <= 3) throw new Error('fetch failed')
        return { balance: 49, itemName: '普通弹幕' }
      },
    },
  }))
  await shop.save({ items: [{ itemId: 'plain-1', enabled: true, seconds: 0 }] })
  await shop.wallet('token-1')
  await shop.quoteDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  await assert.rejects(shop.collectDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' }), (error) => error.status === 502)
  assert.equal(calls, 3)
  const paid = await shop.collectDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(paid.balance, 49)
  assert.deepEqual(contributions, [{ playerId: 'user-1', amount: 1 }])
})

test('collect does not retry an insufficient balance error', async () => {
  let calls = 0
  const { shop, contributions } = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'green-1', name: '绿色弹幕', exchangePrice: 30 }] } } },
    items: {
      async exchange() {
        calls += 1
        throw new FunloomApiError({ status: 402, code: 'INSUFFICIENT_DIAMONDS', message: 'nope' })
      },
    },
  }))
  await shop.save({ items: [{ itemId: 'green-1', enabled: true, seconds: 90 }] })
  await shop.wallet('token-1')
  await shop.quoteDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' })
  await assert.rejects(shop.collectDanmaku('token-1', { itemId: 'green-1', idempotencyKey: 'danmaku-key-1' }), (error) => error.status === 402)
  assert.equal(calls, 1)
  assert.deepEqual(contributions, [])
})

test('a quoted hold survives a new shop and can still be collected', async () => {
  const first = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }] } } },
    items: { async exchange() { return { balance: 49, itemName: '普通弹幕' } } },
  }))
  await first.shop.save({ items: [{ itemId: 'plain-1', enabled: true, seconds: 0 }] })
  await first.shop.wallet('token-1')
  await first.shop.quoteDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  const next = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }] } } },
    items: {
      async exchange(request) {
        assert.equal(request.idempotencyKey, 'danmaku-key-1')
        return { balance: 49, itemName: '普通弹幕' }
      },
    },
  }), { root: first.root, store: first.store, contributions: first.contributions })
  const paid = await next.shop.collectDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  assert.equal(paid.balance, 49)
  assert.deepEqual(first.contributions, [{ playerId: 'user-1', amount: 1 }])
})

test('startup recovery charges leftover ordinary holds', async () => {
  const first = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }] } } },
    items: { async exchange() { throw new Error('unused') } },
  }))
  await first.shop.save({ items: [{ itemId: 'plain-1', enabled: true, seconds: 0 }] })
  await first.shop.wallet('token-1')
  await first.shop.quoteDanmaku('token-1', { itemId: 'plain-1', idempotencyKey: 'danmaku-key-1' })
  let charged = 0
  const next = fixture(catalogClient({
    wallet: { async getBalance() { return { balance: 50, currency: 'diamonds' } } },
    app: { async getConfig() { return { items: [{ itemId: 'plain-1', name: '普通弹幕', exchangePrice: 1 }] } } },
    items: {
      async exchange() {
        charged += 1
        return { balance: 49, itemName: '普通弹幕' }
      },
    },
  }), { root: first.root, store: first.store })
  await next.shop.recoverHolds()
  assert.equal(charged, 1)
})

test('dropping pending holds does not charge Funloom', async () => {
  const asked = []
  const { shop } = fixture({
    app: { async getConfig() { return { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10 }] } } },
    items: {
      async exchange(request) {
        asked.push(request)
        return { balance: 90, itemName: '玫瑰' }
      },
    },
    wallet: { async getBalance() { return { balance: 100, currency: 'diamonds' } } },
  })
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  await shop.quoteDanmaku('token-1', { itemId: 'rose', idempotencyKey: 'hold-key-1' })
  shop.dropPendingHolds()
  await shop.recoverHolds()
  assert.deepEqual(asked, [])
})
