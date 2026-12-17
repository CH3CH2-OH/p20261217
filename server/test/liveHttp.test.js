import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'
import { attachHub } from '../src/hub.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto',
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', whepUrl: 'https://play.example/whep', ready: async () => {},
      userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [] })
  attachHub(server, { room, allowedOrigins: ['http://localhost:5173'] })
  const base = await listen(server)
  return { base, room, store }
}

test('start uses saved config and a stranger cannot stop', async () => {
  const { base } = await start()
  const denied = await fetch(base + '/api/live', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: 'p1', nickname: '甲', avatarUrl: null, image: 'https://evil.example/x.png' }),
  })
  assert.equal(denied.status, 200)
  assert.equal((await denied.json()).whepUrl, 'https://play.example/whep')
  const stop = await fetch(base + '/api/live', {
    method: 'DELETE', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: 'p2' }),
  })
  assert.equal(stop.status, 403)
})

test('chat before hello is rejected', async () => {
  const { base } = await start()
  const ws = new WebSocket(base.replace('http', 'ws') + '/ws')
  await new Promise((resolve) => ws.once('open', resolve))
  ws.send(JSON.stringify({ type: 'chat', text: '你好' }))
  const message = await new Promise((resolve) => ws.once('message', (data) => resolve(JSON.parse(data.toString()))))
  assert.equal(message.error, '请先完成登录')
  ws.close()
})
