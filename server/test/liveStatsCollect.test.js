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
import { createLiveStats } from '../src/liveStats.js'
import { adminUsersFor } from './adminAuth.js'

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

test('watch visits, live round stats, danmaku and charged income are collected', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const liveStats = createLiveStats({
    file: path.join(root, 'data', 'liveStats.json'),
    now: () => new Date().toISOString(),
    timeZone: () => 'Asia/Shanghai',
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root), liveStats,
  })
  const hub = attachHub(server, {
    room,
    allowedOrigins: ['http://localhost:5173'],
    viewer: (token) => token === 'tok-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null,
    onWatch: (visitor) => liveStats.recordVisit(visitor),
    onDanmaku: (tier) => liveStats.recordDanmaku(tier),
  })
  const base = await listen(server)
  const guest = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: 'http://localhost:5173' } })
  let user = null
  try {
    await new Promise((resolve) => guest.on('open', resolve))
    guest.send(JSON.stringify({ type: 'watch' }))
    await wait(50)
    liveStats.beginRound({ sessionId: 'sess_1', hostName: '主播', roleId: 'role-a' })
    for (const visitor of hub.watchingVisitors()) liveStats.recordVisit(visitor)
    user = new WebSocket(base.replace('http', 'ws') + '/ws', { headers: { origin: 'http://localhost:5173' } })
    await new Promise((resolve) => user.on('open', resolve))
    user.send(JSON.stringify({ type: 'hello', chatToken: 'tok-1' }))
    await wait(50)
    user.send(JSON.stringify({ type: 'hello', chatToken: 'tok-1' }))
    await wait(50)
    await room.start({ apiKey: 'k', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10', streamKey: 'stream' })
    user.send(JSON.stringify({ type: 'chat', text: '你好' }))
    await wait(80)
    liveStats.recordIncome(30)
    const during = liveStats.query({})
    assert.equal(during.uv >= 2, true)
    assert.equal(during.current.uniqueViewers >= 2, true)
    assert.equal(during.current.danmaku.plain, 1)
    assert.equal(during.current.income, 30)
    await room.stop()
    liveStats.finishRound()
    const after = liveStats.query({})
    assert.equal(after.current, null)
    assert.equal(after.rounds[0].danmakuTotal, 1)
  } finally {
    guest.close()
    user?.close()
    server.close()
  }
})
