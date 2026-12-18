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
      ingestHost: '203.0.113.10',
      hostName: 'Aster',
    }),
  })
  const body = await saved.json()
  assert.equal(body.hostName, 'Aster')
  assert.equal(body.apiKeyMask, '••••cret')
  assert.equal(JSON.stringify(body).includes('gw_live_secret'), false)
  const pub = await (await fetch(base + '/api/guhwoo')).json()
  assert.equal(pub.configured, true)
  assert.equal(pub.hostName, 'Aster')
  assert.equal(pub.language, 'zh')
  assert.equal(pub.brain, 'hosted')
  assert.equal(JSON.stringify(pub).includes('rtmp://'), false)
})
