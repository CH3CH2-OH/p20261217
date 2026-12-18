import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'
import { attachHub, audienceSnapshot, visibleDanmaku } from '../src/hub.js'

async function start(viewer = () => null, extra = {}) {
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
  attachHub(server, { room, allowedOrigins: ['http://localhost:5173'], viewer, chargeDanmaku: extra.chargeDanmaku, now: extra.now })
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

function openSocket(base, ip = '') {
  const socket = new WebSocket(base.replace('http', 'ws') + '/ws', {
    headers: ip ? { 'x-forwarded-for': ip } : undefined,
  })
  return new Promise((resolve) => socket.once('open', () => resolve(socket)))
}

function nextMessage(socket) {
  return new Promise((resolve) => socket.once('message', (data) => resolve(JSON.parse(data.toString()))))
}

function waitFor(socket, type) {
  return new Promise((resolve) => {
    function onMessage(data) {
      const message = JSON.parse(data.toString())
      if (message.type !== type) return
      socket.off('message', onMessage)
      resolve(message)
    }
    socket.on('message', onMessage)
  })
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
  const seen = waitFor(guest, 'chat')
  speaker.send(JSON.stringify({ type: 'chat', text: '大家好' }))
  const chat = await seen
  assert.equal(chat.type, 'chat')
  assert.equal(chat.nickname, '小明')
  assert.equal(chat.text, '大家好')
  guest.close()
  speaker.close()
})

test('the room reports who is watching and drops them when they leave', async () => {
  const { base } = await start((token) => token === 'token-a'
    ? { id: 'user-a', nickname: '甲', avatarUrl: 'https://cdn.example/a.png' }
    : null)
  const guest = await openSocket(base)
  const member = await openSocket(base)
  const guestAudience = waitFor(guest, 'audience')
  guest.send(JSON.stringify({ type: 'watch' }))
  const first = await guestAudience
  assert.equal(first.count, 1)
  assert.deepEqual(first.viewers, [{ playerId: '', nickname: '游客', avatarUrl: '', contribution: 0 }])
  const bothPromise = waitFor(guest, 'audience')
  member.send(JSON.stringify({ type: 'hello', chatToken: 'token-a' }))
  const both = await bothPromise
  assert.deepEqual(both.viewers, [
    { playerId: '', nickname: '游客', avatarUrl: '', contribution: 0 },
    { playerId: 'user-a', nickname: '甲', avatarUrl: 'https://cdn.example/a.png', contribution: 0 },
  ])
  const left = waitFor(member, 'audience')
  guest.close()
  const after = await left
  assert.equal(after.count, 1)
  assert.deepEqual(after.viewers, [{ playerId: 'user-a', nickname: '甲', avatarUrl: 'https://cdn.example/a.png', contribution: 0 }])
  member.close()
})

test('virtual viewers increase the count and appear with names and avatars', () => {
  const sockets = [{ readyState: 1, watching: true, ip: '203.0.113.10', player: null }]
  const event = audienceSnapshot(sockets, 3)
  assert.equal(event.count, 4)
  assert.equal(event.viewers[0].nickname, '游客')
  assert.deepEqual(event.viewers.slice(1).map((viewer) => viewer.nickname), ['林晓彤', '陈子轩', '周雨桐'])
  assert.ok(event.viewers[1].avatarUrl.startsWith('data:image/svg+xml'))
  assert.equal(audienceSnapshot([], 3).viewers[0].nickname, '林晓彤')
  assert.equal(audienceSnapshot(sockets, 0).viewers.length, 1)
})

test('a tiered danmaku charges before it is shown and a failed charge stays off the screen', async () => {
  const charges = []
  const { base } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: '' }
    : null, {
    chargeDanmaku: async (token, body) => {
      charges.push({ token, itemId: body.itemId, idempotencyKey: body.idempotencyKey })
      if (body.itemId === 'poor') throw Object.assign(new Error('余额不足，请先充值'), { status: 402 })
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
  })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  const chatPromise = waitFor(guest, 'chat')
  const paidPromise = waitFor(speaker, 'danmaku.paid')
  speaker.send(JSON.stringify({ type: 'chat', text: '加油', itemId: 'green-1', idempotencyKey: 'danmaku-key-1', tier: 'red', price: 1 }))
  const [chat, paid] = await Promise.all([chatPromise, paidPromise])
  assert.equal(chat.tier, 'green')
  assert.equal(chat.price, 30)
  assert.equal(chat.seconds, 90)
  assert.equal(chat.text, '加油')
  assert.equal(paid.balance, 70)
  assert.equal(paid.price, 30)
  assert.deepEqual(charges, [{ token: 'token-1', itemId: 'green-1', idempotencyKey: 'danmaku-key-1' }])
  const failed = waitFor(speaker, 'error')
  let extraChat = false
  guest.on('message', (data) => {
    if (JSON.parse(data.toString()).type === 'chat') extraChat = true
  })
  speaker.send(JSON.stringify({ type: 'chat', text: '没钱', itemId: 'poor', idempotencyKey: 'danmaku-key-2' }))
  const error = await failed
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(error.error, '余额不足，请先充值')
  assert.equal(extraChat, false)
  const skipped = waitFor(speaker, 'error')
  speaker.send(JSON.stringify({ type: 'chat', text: '白嫖', tier: 'red', price: 99 }))
  assert.equal((await skipped).error, '请选择弹幕挡位')
  assert.equal(charges.length, 2)
  const empty = waitFor(speaker, 'error')
  speaker.send(JSON.stringify({ type: 'chat', text: '   ', itemId: 'green-1', idempotencyKey: 'danmaku-key-3' }))
  assert.equal((await empty).error, '评论不能为空')
  assert.equal(charges.length, 2)
  guest.close()
  speaker.close()
})

test('audience lists the bigger KK contribution first', () => {
  const sockets = [
    { readyState: 1, watching: true, ip: '203.0.113.1', player: { playerId: 'user-a', nickname: '甲', avatarUrl: '' } },
    { readyState: 1, watching: true, ip: '203.0.113.2', player: { playerId: 'user-b', nickname: '乙', avatarUrl: '' } },
  ]
  const event = audienceSnapshot(sockets, 0, new Map([['user-a', 50], ['user-b', 200]]))
  assert.deepEqual(event.viewers.map((viewer) => [viewer.nickname, viewer.contribution]), [['乙', 200], ['甲', 50]])
})

test('the same account counts once and guests are grouped by address', async () => {
  const { base } = await start((token) => token === 'token-a'
    ? { id: 'user-a', nickname: '甲', avatarUrl: '' }
    : null)
  const home = await openSocket(base, '203.0.113.10')
  const homeAgain = await openSocket(base, '::ffff:203.0.113.10')
  const away = await openSocket(base, '203.0.113.20')
  const firstAccount = await openSocket(base, '203.0.113.10')
  const secondAccount = await openSocket(base, '198.51.100.8')
  const firstAudience = waitFor(home, 'audience')
  home.send(JSON.stringify({ type: 'watch' }))
  assert.equal((await firstAudience).count, 1)
  const stillOne = waitFor(home, 'audience')
  homeAgain.send(JSON.stringify({ type: 'watch' }))
  assert.equal((await stillOne).count, 1)
  const twoGuests = waitFor(home, 'audience')
  away.send(JSON.stringify({ type: 'watch' }))
  const guests = await twoGuests
  assert.equal(guests.count, 2)
  assert.deepEqual(guests.viewers, [
    { playerId: '', nickname: '游客', avatarUrl: '', contribution: 0 },
    { playerId: '', nickname: '游客', avatarUrl: '', contribution: 0 },
  ])
  const withAccount = waitFor(home, 'audience')
  firstAccount.send(JSON.stringify({ type: 'hello', chatToken: 'token-a' }))
  secondAccount.send(JSON.stringify({ type: 'hello', chatToken: 'token-a' }))
  const counted = await withAccount
  assert.equal(counted.count, 3)
  assert.equal(counted.viewers.filter((viewer) => viewer.nickname === '甲').length, 1)
  home.close()
  homeAgain.close()
  away.close()
  firstAccount.close()
  secondAccount.close()
})

test('visible danmaku keeps chips that have not expired', () => {
  const items = [
    { tier: 'blue', seconds: 10, sentAt: 1000, text: '旧' },
    { tier: 'red', seconds: 10, sentAt: 5000, text: '新' },
    { tier: 'green', seconds: 0, sentAt: 1000, text: '常驻' },
    { text: '公屏' },
  ]
  assert.deepEqual(visibleDanmaku(items, 11000).map((item) => item.text), ['新', '常驻'])
  const many = Array.from({ length: 21 }, (_, index) => ({
    tier: 'yellow', seconds: 30, sentAt: 1000 + index, text: `第${index}`,
  }))
  assert.deepEqual(visibleDanmaku(many, 2000).map((item) => item.text), Array.from({ length: 20 }, (_, index) => `第${index + 1}`))
})

test('a later viewer receives danmaku that is still on screen', async () => {
  let clock = 1_000_000
  const { base } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
    : null, {
    now: () => clock,
    chargeDanmaku: async () => ({ tier: 'green', seconds: 30, price: 20, name: '绿色弹幕' }),
  })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  speaker.send(JSON.stringify({ type: 'chat', text: '还在', itemId: 'green-1', idempotencyKey: 'danmaku-key-1' }))
  await waitFor(speaker, 'chat')
  speaker.send(JSON.stringify({ type: 'chat', text: '只在公屏' }))
  await waitFor(speaker, 'chat')
  clock += 31_000
  const expired = await openSocket(base)
  const expiredMessages = []
  expired.on('message', (data) => expiredMessages.push(JSON.parse(data.toString())))
  expired.send(JSON.stringify({ type: 'watch' }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(expiredMessages.some((message) => message.type === 'danmaku'), false)
  clock = 1_000_000
  const late = await openSocket(base)
  const lateMessages = []
  late.on('message', (data) => lateMessages.push(JSON.parse(data.toString())))
  late.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(lateMessages.filter((message) => message.type === 'danmaku'), [{
    type: 'danmaku',
    nickname: '小明',
    avatarUrl: 'https://cdn.example/a.png',
    text: '还在',
    tier: 'green',
    seconds: 30,
    price: 20,
    sentAt: 1_000_000,
  }])
  speaker.close()
  expired.close()
  late.close()
})
