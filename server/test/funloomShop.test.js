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
  const contributions = []
  const shop = createFunloomShop(store, {
    viewer(token) {
      if (token === 'token-1') return { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
      return null
    },
  }, {
    productsFile: path.join(root, 'data', 'products.json'),
    allowedOrigins: ['http://localhost:5173'],
    broadcast(event) { events.push(event) },
    onContribution(entry) { contributions.push(entry) },
    createClient() { return client },
  })
  return { shop, events, contributions, file: path.join(root, 'data', 'products.json') }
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
  assert.deepEqual(await shop.publicList(), { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10, seconds: 0, emoji: '🌹' }] })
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
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], shop, adminUsers: adminUsersFor(root) })
  broadcast = attachHub(server, { room, allowedOrigins: ['http://localhost:5173'], viewer: login.viewer }).broadcast
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const listedAdmin = await fetch(base + '/api/admin/products', { headers })
  assert.equal(listedAdmin.status, 200)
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
