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
