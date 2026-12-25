import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createFunloomLogin } from '../src/funloomLogin.js'
import { createApp, listen } from '../src/http.js'
import { FunloomApiError } from '@funloom/sdk/errors'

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

function savedStore() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom(funloomPayload())
  return store
}

function localAvatars() {
  return {
    async localize(url) {
      const value = String(url || '')
      if (!value) return ''
      if (value.startsWith('/media/avatars/')) return value
      return '/media/avatars/' + Buffer.from(value).toString('hex').slice(0, 64).padEnd(64, 'a') + '.png'
    },
    fileForPublic() {
      return null
    },
  }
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

test('exchange records the wallet balance at login', async () => {
  const seen = []
  const login = createFunloomLogin(savedStore(), {
    onLogin(profile) { seen.push(profile) },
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
        wallet: {
          async getBalance(request) {
            assert.equal(request.funloomUserId, 'user-1')
            return { balance: 1821, currency: 'diamonds' }
          },
        },
      }
    },
  })
  await login.exchange({ code: 'auth-code', externalUserId: 'viewer-abcdef12' })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].id, 'user-1')
  assert.equal(seen[0].loginBalance, 1821)
})

test('login still succeeds when the wallet balance cannot be read', async () => {
  const seen = []
  const login = createFunloomLogin(savedStore(), {
    onLogin(profile) { seen.push(profile) },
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
        wallet: {
          async getBalance() {
            throw new Error('fetch failed')
          },
        },
      }
    },
  })
  const profile = await login.exchange({ code: 'auth-code', externalUserId: 'viewer-abcdef12' })
  assert.equal(profile.nickname, '小明')
  assert.equal(seen[0].loginBalance, null)
})

test('exchange returns the Funloom nickname and avatar', async () => {
  const login = createFunloomLogin(savedStore(), {
    avatarStore: localAvatars(),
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
  assert.equal(profile.appId, 'app-1')
  assert.equal(profile.nickname, '小明')
  assert.match(profile.avatarUrl, /^\/media\/avatars\/[a-f0-9]{64}\.png$/)
  assert.equal(login.viewer(profile.chatToken).nickname, '小明')
  assert.equal(login.viewer(profile.chatToken).avatarUrl, profile.avatarUrl)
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
    avatarStore: localAvatars(),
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
  assert.equal(body.appId, 'app-1')
  assert.match(body.avatarUrl, /^\/media\/avatars\/[a-f0-9]{64}\.png$/)
  assert.equal(typeof body.chatToken, 'string')
  assert.equal(JSON.stringify(body).includes('fls_secretvalue'), false)
})

test('a saved chat token can read the login account', async () => {
  const login = createFunloomLogin(savedStore(), {
    avatarStore: localAvatars(),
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
  const meBody = await me.json()
  assert.equal(meBody.id, 'user-1')
  assert.equal(meBody.nickname, '小明')
  assert.match(meBody.avatarUrl, /^\/media\/avatars\/[a-f0-9]{64}\.png$/)
})

test('saved remote avatars are localized before they are shown again', async () => {
  const viewersFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'viewers-')), 'viewers.json')
  fs.writeFileSync(viewersFile, JSON.stringify({
    'token-1': { id: 'user-1', nickname: '小明', avatarUrl: 'http://neo.kurangames.cn/files/a.png' },
  }))
  const login = createFunloomLogin(savedStore(), {
    viewersFile,
    avatarStore: localAvatars(),
    createClient() { throw new Error('unused') },
  })
  await login.localizeSavedAvatars()
  assert.match(login.viewer('token-1').avatarUrl, /^\/media\/avatars\/[a-f0-9]{64}\.png$/)
})

test('clearing viewers invalidates existing chat tokens', async () => {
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
        wallet: { async getBalance() { return { balance: 10 } } },
      }
    },
  })
  const session = await login.exchange({ code: 'code-1' })
  assert.equal(login.viewer(session.chatToken).id, 'user-1')
  login.clearViewers()
  assert.equal(login.viewer(session.chatToken), null)
})

