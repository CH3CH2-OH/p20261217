import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createFunloomLogin } from '../src/funloomLogin.js'
import { createApp, listen } from '../src/http.js'
import { FunloomApiError } from '@funloom/sdk/errors'

function savedStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom({
    appId: 'app-1',
    appSecret: 'fls_secretvalue',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  })
  return store
}

test('login config exposes browser fields and hides the secret', () => {
  const login = createFunloomLogin(savedStore(), { createClient() { throw new Error('unused') } })
  const config = login.config()
  assert.deepEqual(config, {
    configured: true,
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
  })
  assert.equal(JSON.stringify(config).includes('fls_secretvalue'), false)
})

test('exchange returns the Funloom nickname and avatar', async () => {
  const login = createFunloomLogin(savedStore(), {
    createClient(options) {
      assert.equal(options.appSecret, 'fls_secretvalue')
      return {
        auth: {
          async exchangeCode() {
            return { link: { funloomUserId: 'user-1' }, profileAccessToken: 'profile-token' }
          },
          async getUserProfile() {
            return { nickname: '小明', avatarUrl: '/files/a.png' }
          },
        },
      }
    },
  })
  const profile = await login.exchange({ code: 'auth-code', externalUserId: 'viewer-abcdef12' })
  assert.equal(profile.id, 'user-1')
  assert.equal(profile.nickname, '小明')
  assert.equal(profile.avatarUrl, 'http://neo.kurangames.cn/files/a.png')
  assert.equal(login.viewer(profile.chatToken).nickname, '小明')
  assert.equal(login.viewer('other'), null)
})

test('a second login for the same account invalidates the previous chat token', async () => {
  const login = createFunloomLogin(savedStore(), {
    createClient() {
      return {
        auth: {
          async exchangeCode() {
            return { link: { funloomUserId: 'user-1' }, profileAccessToken: 'profile-token' }
          },
          async getUserProfile() {
            return { nickname: '小明', avatarUrl: '' }
          },
        },
      }
    },
  })
  const first = await login.exchange({ code: 'auth-code-1', externalUserId: 'viewer-abcdef12' })
  const second = await login.exchange({ code: 'auth-code-2', externalUserId: 'viewer-abcdef99' })
  assert.equal(login.viewer(first.chatToken), null)
  assert.equal(login.viewer(second.chatToken).id, 'user-1')
})

test('exchange reports an invalid Funloom code', async () => {
  const login = createFunloomLogin(savedStore(), {
    createClient() {
      return {
        auth: {
          async exchangeCode() {
            throw new FunloomApiError({ status: 400, code: 'AUTH_CODE_EXPIRED', message: 'expired' })
          },
          async getUserProfile() { return {} },
        },
      }
    },
  })
  await assert.rejects(login.exchange({ code: 'gone' }), (error) => {
    assert.equal(error.status, 400)
    assert.match(error.message, /授权已失效/)
    return true
  })
})

test('login route returns the profile and not the secret', async () => {
  const store = savedStore()
  const login = createFunloomLogin(store, {
    createClient() {
      return {
        auth: {
          async exchangeCode() {
            return { link: { funloomUserId: 'user-1' }, profileAccessToken: 'profile-token' }
          },
          async getUserProfile() {
            return { nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
          },
        },
      }
    },
  })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle' }) },
    voices: async () => [],
    assetsDir: null,
    funloomLogin: login,
  }))
  const config = await fetch(base + '/api/funloom/login')
  assert.equal((await config.json()).appId, 'app-1')
  const profile = await fetch(base + '/api/funloom/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code: 'auth-code', externalUserId: 'viewer-abcdef12' }),
  })
  const body = await profile.json()
  assert.equal(body.nickname, '小明')
  assert.equal(body.avatarUrl, 'https://cdn.example/a.png')
  assert.equal(typeof body.chatToken, 'string')
  assert.equal(JSON.stringify(body).includes('fls_secretvalue'), false)
})

test('a saved chat token can read the login account', async () => {
  const login = createFunloomLogin(savedStore(), {
    createClient() {
      return {
        auth: {
          async exchangeCode() {
            return { link: { funloomUserId: 'user-1' }, profileAccessToken: 'profile-token' }
          },
          async getUserProfile() {
            return { nickname: '小明', avatarUrl: '/files/a.png' }
          },
        },
      }
    },
  })
  const exchanged = await login.exchange({ code: 'auth-code', externalUserId: 'viewer-abcdef12' })
  const base = await listen(createApp({
    store: savedStore(),
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle' }) },
    voices: async () => [],
    funloomLogin: login,
  }))
  const missing = await fetch(base + '/api/funloom/me')
  assert.equal(missing.status, 401)
  const me = await fetch(base + '/api/funloom/me', { headers: { 'x-chat-token': exchanged.chatToken } })
  assert.equal(me.status, 200)
  assert.deepEqual(await me.json(), { id: 'user-1', nickname: '小明', avatarUrl: 'http://neo.kurangames.cn/files/a.png' })
})
