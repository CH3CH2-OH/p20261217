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

async function start(viewer = () => null) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto', ingestHost: '203.0.113.10',
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {},
      userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [] })
  attachHub(server, { room, allowedOrigins: ['http://localhost:5173'], viewer })
  const base = await listen(server)
  return { base, room, store }
}

test('only the admin token can start and stop', async () => {
  const { base } = await start()
  const denied = await fetch(base + '/api/live', { method: 'POST' })
  assert.equal(denied.status, 401)
  const started = await fetch(base + '/api/live', { method: 'POST', headers: { authorization: 'Bearer secret' } })
  assert.equal(started.status, 200)
  assert.equal((await started.json()).playbackUrl, '/media/live.flv')
  const stop = await fetch(base + '/api/live', { method: 'DELETE', headers: { authorization: 'Bearer secret' } })
  assert.equal(stop.status, 200)
  assert.equal((await stop.json()).status, 'idle')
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

function openSocket(base) {
  const socket = new WebSocket(base.replace('http', 'ws') + '/ws')
  return new Promise((resolve) => socket.once('open', () => resolve(socket)))
}

function nextMessage(socket) {
  return new Promise((resolve) => socket.once('message', (data) => resolve(JSON.parse(data.toString()))))
}

test('several logged-in viewers can speak and everyone sees each message', async () => {
  const { base } = await start((token) => {
    if (token === 'token-a') return { id: 'user-a', nickname: '甲', avatarUrl: 'https://cdn.example/a.png' }
    if (token === 'token-b') return { id: 'user-b', nickname: '乙', avatarUrl: 'https://cdn.example/b.png' }
    return null
  })
  const guest = await openSocket(base)
  const first = await openSocket(base)
  const second = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  first.send(JSON.stringify({ type: 'hello', chatToken: 'token-a', nickname: '冒充甲' }))
  second.send(JSON.stringify({ type: 'hello', chatToken: 'token-b', nickname: '冒充乙' }))
  await Promise.all([nextMessage(guest), nextMessage(first), nextMessage(second)])
  const seen = []
  const enough = new Promise((resolve) => {
    guest.on('message', (data) => {
      const message = JSON.parse(data.toString())
      if (message.type !== 'chat') return
      seen.push(message)
      if (seen.length === 2) resolve()
    })
  })
  first.send(JSON.stringify({ type: 'chat', text: '甲先说' }))
  second.send(JSON.stringify({ type: 'chat', text: '乙接着说' }))
  await enough
  assert.deepEqual(seen.map((message) => [message.nickname, message.avatarUrl, message.text]), [
    ['甲', 'https://cdn.example/a.png', '甲先说'],
    ['乙', 'https://cdn.example/b.png', '乙接着说'],
  ])
  guest.close()
  first.close()
  second.close()
})

test('a guest sees the public chat and only a logged-in viewer can speak', async () => {
  const { base } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
    : null)
  await fetch(base + '/api/live', { method: 'POST', headers: { authorization: 'Bearer secret' } })
  const guest = new WebSocket(base.replace('http', 'ws') + '/ws')
  const speaker = new WebSocket(base.replace('http', 'ws') + '/ws')
  await Promise.all([guest, speaker].map((socket) => new Promise((resolve) => socket.once('open', resolve))))
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1', nickname: '冒充' }))
  await Promise.all([guest, speaker].map((socket) => new Promise((resolve) => socket.once('message', resolve))))
  const seen = new Promise((resolve) => guest.once('message', (data) => resolve(JSON.parse(data.toString()))))
  speaker.send(JSON.stringify({ type: 'chat', text: '大家好' }))
  const chat = await seen
  assert.equal(chat.type, 'chat')
  assert.equal(chat.nickname, '小明')
  assert.equal(chat.text, '大家好')
  guest.close()
  speaker.close()
})
