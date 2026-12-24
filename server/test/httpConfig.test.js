import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin, adminUsersFor } from './adminAuth.js'

async function app() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  return { base, headers }
}

test('admin funloom routes stay closed until login', async () => {
  const { base, headers } = await app()
  assert.equal((await fetch(base + '/api/admin/funloom')).status, 401)
  const opened = await fetch(base + '/api/admin/funloom', { headers })
  assert.equal(opened.status, 200)
  const saved = await fetch(base + '/api/admin/funloom', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      appId: 'app-1',
      appSecret: 'fls_secretvalue',
      apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn',
      hostOrigin: '',
    }),
  })
  assert.equal(saved.status, 200)
  const adminBody = await saved.json()
  assert.equal(adminBody.appSecretMask, '••••alue')
  assert.equal('appSecret' in adminBody, false)
  const pub = await fetch(base + '/api/funloom')
  const pubBody = await pub.json()
  assert.deepEqual(pubBody, { configured: true, appId: 'app-1', hostOrigin: '' })
  assert.equal(JSON.stringify(pubBody).includes('fls_secretvalue'), false)
})

test('guhwoo admin response never contains the full key', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const saved = await fetch(base + '/api/admin/config', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      apiKey: 'gw_live_secret',
      image: 'https://example.com/a.png',
      description: '外貌',
      voice: '声音',
      persona: '人设',
      aspectRatio: 'auto',
      ingestHost: '203.0.113.10',
      hostName: 'Aster',
    }),
  })
  const body = await saved.json()
  assert.equal(body.ingestHost, '203.0.113.10')
  assert.match(body.rtmpUrl, /^rtmp:\/\/203\.0\.113\.10:1935\/live\//)
  assert.equal(JSON.stringify(body).includes('gw_live_secret'), false)
  const pub = await (await fetch(base + '/api/guhwoo')).json()
  assert.equal(pub.configured, false)
  assert.equal(pub.hostName, '')
  assert.equal('language' in pub, false)
  assert.equal(pub.brain, null)
  assert.equal(JSON.stringify(pub).includes('rtmp://'), false)
})

test('account keys return masks and stay off the public view', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const saved = await fetch(base + '/api/admin/account-keys', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' }),
  })
  const body = await saved.json()
  assert.equal(saved.status, 200)
  assert.deepEqual(body, { apiKeyMask: '••••cial', testApiKeyMask: '••••tkey' })
  assert.equal(JSON.stringify(body).includes('gw_live_'), false)
  const again = await fetch(base + '/api/admin/account-keys', { headers }).then((response) => response.json())
  assert.deepEqual(again, body)
  const pub = await fetch(base + '/api/guhwoo').then((response) => response.json())
  assert.equal(JSON.stringify(pub).includes('gw_live_'), false)
})

test('saving a role through admin updates the public ingest port', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'Aster',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    ingestHost: '203.0.113.10',
    ingestPort: 11913,
  })
  const roleId = store.createRole().roles[0].id
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const saved = await fetch(base + '/api/admin/roles/' + roleId, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      hostName: 'Aster',
      image: 'https://example.com/a.png',
      gender: '女',
      published: true,
      active: true,
      ingestHost: '203.0.113.10',
      ingestPort: 10206,
    }),
  })
  assert.equal(saved.status, 200)
  const detail = await (await fetch(base + '/api/admin/roles/' + roleId, { headers })).json()
  assert.equal(detail.ingestPort, 10206)
  assert.match(detail.rtmpUrl, /^rtmp:\/\/203\.0\.113\.10:10206\/live\//)
})

test('opening a role does not download embedded face pictures', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  const first = 'data:image/png;base64,aGVsbG8='
  const opening = 'data:image/jpeg;base64,YQ=='
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [
      { name: '举杯微笑', image: first, opening: false },
      { name: '扑克牌', image: opening, opening: true },
    ],
  })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const listed = await (await fetch(base + '/api/admin/roles', { headers })).json()
  const detail = await (await fetch(base + '/api/admin/roles/' + roleId, { headers })).json()
  assert.equal(listed.roles[0].image, `/api/admin/roles/${roleId}/faces/${detail.faces[1].id}`)
  assert.equal(detail.image, listed.roles[0].image)
  assert.equal(JSON.stringify(listed).includes(opening), false)
  assert.equal(detail.faces[1].name, '扑克牌')
  assert.equal(detail.faces[1].image.includes('base64'), false)
  assert.equal(detail.faces[1].image, `/api/admin/roles/${roleId}/faces/${detail.faces[1].id}`)
  const image = await fetch(base + detail.faces[1].image, { headers })
  assert.equal(image.status, 200)
  const saved = await fetch(base + '/api/admin/roles/' + roleId, {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      hostName: 'Aster',
      published: false,
      faces: detail.faces.map((face) => ({ id: face.id, name: face.name, image: face.image, opening: face.opening })),
    }),
  })
  assert.equal(saved.status, 200)
  assert.equal(store.roleDetail(roleId).faces[1].image, opening)
})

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
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const saved = await fetch(base + '/api/admin/tms', {
    method: 'PUT',
    headers,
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
  const again = await fetch(base + '/api/admin/tms', { headers }).then((response) => response.json())
  assert.deepEqual(again, body)
  const kept = await fetch(base + '/api/admin/tms', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat', region: 'ap-guangzhou' }),
  }).then((response) => response.json())
  assert.equal(kept.secretKeyMask, '••••-key')
  const missing = await fetch(base + '/api/admin/tms', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ enabled: true, secretId: '', secretKey: '', bizType: 'live_chat', region: 'ap-guangzhou' }),
  })
  assert.equal(missing.status, 400)
  assert.equal((await missing.json()).error, '请填写 SecretId')
})
