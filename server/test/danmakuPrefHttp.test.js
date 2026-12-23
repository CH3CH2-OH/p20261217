import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createDanmakuPrefStore } from '../src/danmakuPrefStore.js'
import { createApp, listen } from '../src/http.js'
import { adminUsersFor } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'danmaku-pref-http-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const prefs = createDanmakuPrefStore({ dataDir: path.join(root, 'data') })
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    danmakuPrefs: prefs,
    funloomLogin: {
      viewer: (token) => (token === 'tok' ? { id: 'p1', nickname: '甲', avatarUrl: '' } : token === 'tok-2' ? { id: 'p2', nickname: '小北', avatarUrl: '' } : null),
    },
    adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  return { base, prefs, server }
}

test('a signed-in viewer can save and reload a default danmaku', async () => {
  const { base, server } = await start()
  const denied = await fetch(base + '/api/danmaku-default')
  assert.equal(denied.status, 401)
  const empty = await fetch(base + '/api/danmaku-default', { headers: { 'x-chat-token': 'tok' } })
  assert.equal(empty.status, 200)
  assert.deepEqual(await empty.json(), { itemId: '' })
  const saved = await fetch(base + '/api/danmaku-default', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'tok' },
    body: JSON.stringify({ itemId: 'item_blue' }),
  })
  assert.equal(saved.status, 200)
  assert.deepEqual(await saved.json(), { itemId: 'item_blue' })
  const again = await fetch(base + '/api/danmaku-default', { headers: { 'x-chat-token': 'tok' } })
  assert.deepEqual(await again.json(), { itemId: 'item_blue' })
  const other = await fetch(base + '/api/danmaku-default', { headers: { 'x-chat-token': 'tok-2' } })
  assert.deepEqual(await other.json(), { itemId: '' })
  const cleared = await fetch(base + '/api/danmaku-default', {
    method: 'PUT',
    headers: { 'content-type': 'application/json', 'x-chat-token': 'tok' },
    body: JSON.stringify({ itemId: '' }),
  })
  assert.deepEqual(await cleared.json(), { itemId: '' })
  server.close()
})
