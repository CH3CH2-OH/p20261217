import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { WebSocket } from 'ws'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'
import { attachHub, audienceSnapshot, visibleDanmaku } from '../src/hub.js'
import { createLiveStatus } from '../src/liveStatus.js'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { packFinishedFlvs } from '../src/recordMp4.js'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createRecordBurnQueue } from '../src/recordBurnQueue.js'
import { buildZip } from '../src/recordZip.js'
import { adminLogin, adminUsersFor } from './adminAuth.js'

async function start(viewer = () => null, extra = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '主播', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  const billing = { read: async () => {}, ret: async () => {} }
  const room = createLiveRoom({
    dialoguePolicy: extra.dialoguePolicy,
    onRead: (line) => billing.read(line),
    onSettled: (line) => billing.read(line),
    onReturn: (line, reason) => billing.ret(line, reason),
    openSession: async () => {
      let listener = () => {}
      return {
        sessionId: 'sess_1', ready: async () => {},
        userText: async () => {
          if (extra.autoSpeak) listener({ type: 'speech.started', say: '回应', start: 0, end: 0 })
        },
        subscribe: (fn) => { listener = fn; return () => {} },
        close: async () => {},
      }
    },
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], adminUsers: adminUsersFor(root) })
  const hub = attachHub(server, {
    room,
    allowedOrigins: ['http://localhost:5173'],
    viewer,
    chargeDanmaku: extra.chargeDanmaku,
    quoteDanmaku: extra.quoteDanmaku,
    collectDanmaku: extra.collectDanmaku,
    releaseDanmaku: extra.releaseDanmaku,
    now: extra.now,
    virtualOnline: extra.virtualOnline,
    moderateChat: extra.moderateChat,
    chatMute: extra.chatMute,
  })
  billing.read = (line) => hub.readDanmaku?.(line)
  billing.ret = (line, reason) => hub.returnDanmaku?.(line, reason)
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  return { base, room, store, hub, headers }
}

test('live flv paths are proxied and hls paths are gone', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-http-flv-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const room = createLiveRoom({
    openSession: async () => ({ sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }),
  })
  const missingMedia = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root),
  })
  const missingBase = await listen(missingMedia)
  assert.equal((await fetch(missingBase + '/media/live.flv')).status, 404)
  assert.equal((await fetch(missingBase + '/media/role-test.flv')).status, 404)
  assert.equal((await fetch(missingBase + '/media/live.m3u8')).status, 404)
  assert.equal((await fetch(missingBase + '/media/role-test.m3u8')).status, 404)
  assert.equal((await fetch(missingBase + '/media/hls/live/init.mp4')).status, 404)
  assert.equal((await fetch(missingBase + '/api/playback-debug', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404)
  missingMedia.close()

  const upstream = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'video/x-flv' })
    res.end('FLV')
  })
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const flvPort = upstream.address().port
  const flvApp = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root),
    media: { httpPort: flvPort, streamName: () => 'livekey', testStreamName: () => 'testkey' },
  })
  const flvBase = await listen(flvApp)
  const liveFlv = await fetch(flvBase + '/media/live.flv')
  assert.equal(liveFlv.status, 200)
  assert.equal(liveFlv.headers.get('content-type'), 'video/x-flv')
  assert.equal(await liveFlv.text(), 'FLV')
  const roleFlv = await fetch(flvBase + '/media/role-test.flv')
  assert.equal(roleFlv.status, 200)
  assert.equal(await roleFlv.text(), 'FLV')
  upstream.close()
  flvApp.close()
})

test('live start and stop need an admin session', async () => {
  const { base, headers } = await start()
  const started = await fetch(base + '/api/live', { method: 'POST', headers })
  assert.equal(started.status, 200)
  assert.equal((await started.json()).playbackUrl, '/media/live.flv')
  const stop = await fetch(base + '/api/live', { method: 'DELETE', headers })
  assert.equal(stop.status, 200)
  assert.equal((await stop.json()).status, 'idle')
})

test('chat before hello is rejected', async () => {
  const { base, headers } = await start()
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

function waitFor(socket, type, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('message', onMessage)
      reject(new Error(`timeout waiting for ${type}`))
    }, timeoutMs)
    function onMessage(data) {
      const message = JSON.parse(data.toString())
      if (message.type !== type) return
      clearTimeout(timer)
      socket.off('message', onMessage)
      resolve(message)
    }
    socket.on('message', onMessage)
  })
}

test('several logged-in viewers can speak and everyone sees each message', async () => {
  const { base, headers } = await start((token) => {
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
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
    : null)
  await fetch(base + '/api/live', { method: 'POST', headers })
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

test('logging in after watching as a guest still receives the current public chat and host caption', async () => {
  const { base, headers } = await start((token) => {
    if (token === 'token-1') return { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
    if (token === 'token-2') return { id: 'user-2', nickname: '小红', avatarUrl: 'https://cdn.example/b.png' }
    return null
  }, { autoSpeak: true })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  speaker.send(JSON.stringify({ type: 'chat', text: '登录前还在' }))
  await waitFor(guest, 'speech')
  guest.close()
  const member = await openSocket(base)
  try {
    const joined = waitFor(member, 'live.state')
    member.send(JSON.stringify({ type: 'hello', chatToken: 'token-2' }))
    const state = await joined
    assert.equal(state.caption, '回应')
    assert.equal(state.replyTo?.text, '登录前还在')
    assert.equal(state.chats.some((item) => item.text === '登录前还在'), true)
    assert.equal(state.chats.some((item) => item.from === 'character' && item.text === '回应'), true)
  } finally {
    speaker.close()
    member.close()
  }
})

test('the room reports who is watching and drops them when they leave', async () => {
  const { base, headers } = await start((token) => token === 'token-a'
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

test('a tiered danmaku is shown from the known balance before the charge finishes', async () => {
  const charges = []
  let finishCharge = () => {}
  const gate = new Promise((resolve) => { finishCharge = resolve })
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: '' }
    : null, {
    quoteDanmaku: async (token, body) => {
      if (body.itemId === 'poor') throw Object.assign(new Error('余额不足，请先充值'), { status: 402 })
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async (token, body) => {
      charges.push({ token, itemId: body.itemId, idempotencyKey: body.idempotencyKey })
      if (body.itemId === 'late-poor') {
        await gate
        throw Object.assign(new Error('余额不足，请先充值'), { status: 402, balance: 100 })
      }
      await gate
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    releaseDanmaku: async () => ({ balance: 100, currency: 'diamonds' }),
    dialoguePolicy: 'reading',
    autoSpeak: true,
  })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  const offAir = waitFor(speaker, 'error')
  speaker.send(JSON.stringify({ type: 'chat', text: '未开播', itemId: 'green-1', idempotencyKey: 'danmaku-key-0' }))
  assert.equal((await offAir).error, '当前没有直播')
  assert.equal(charges.length, 0)
  await fetch(base + '/api/live', { method: 'POST', headers })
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
  assert.equal(paid.id, 'danmaku-key-1')
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(charges, [])
  await new Promise((resolve) => setTimeout(resolve, 2200))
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
  assert.equal(charges.length, 1)
  const empty = waitFor(speaker, 'error')
  speaker.send(JSON.stringify({ type: 'chat', text: '   ', itemId: 'green-1', idempotencyKey: 'danmaku-key-3' }))
  assert.equal((await empty).error, '评论不能为空')
  assert.equal(charges.length, 1)
  const returned = waitFor(speaker, 'danmaku.returned', 4000)
  const lateChat = waitFor(guest, 'chat')
  speaker.send(JSON.stringify({ type: 'chat', text: '先上屏', itemId: 'late-poor', idempotencyKey: 'danmaku-key-4' }))
  assert.equal((await lateChat).id, 'danmaku-key-4')
  finishCharge()
  assert.equal((await returned).id, 'danmaku-key-4')
  guest.close()
  speaker.close()
})

test('the off-air viewer count keeps the highest audience from the last live', async () => {
  const { base, store, hub, headers } = await start(() => null, { virtualOnline: () => 4 })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const first = await openSocket(base, '203.0.113.10')
  const second = await openSocket(base, '203.0.113.11')
  const full = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('观众人数没有到 6')), 2000)
    first.on('message', (data) => {
      const message = JSON.parse(data.toString())
      if (message.type === 'audience' && message.count === 6) {
        clearTimeout(timer)
        resolve(message)
      }
    })
  })
  first.send(JSON.stringify({ type: 'watch' }))
  second.send(JSON.stringify({ type: 'watch' }))
  await full
  hub.resetSessionStats()
  hub.capturePeak()
  const dropped = waitFor(second, 'audience')
  first.close()
  const after = await dropped
  assert.equal(after.count, 5)
  assert.equal(hub.sessionStats().viewers, 6)
  store.beginBroadcast(new Date('2026-12-18T02:00:00Z'))
  const record = store.finishBroadcast(new Date('2026-12-18T02:10:00Z'), hub.sessionStats())
  assert.equal(record.viewers, 6)
  await fetch(base + '/api/live', { method: 'DELETE', headers })
  const body = await (await fetch(base + '/api/live')).json()
  assert.equal(body.status, 'idle')
  assert.equal(body.records[0].viewers, 6)
  second.close()
})

test('audience lists the bigger KK contribution first', () => {
  const sockets = [
    { readyState: 1, watching: true, ip: '203.0.113.1', player: { playerId: 'user-a', nickname: '甲', avatarUrl: '' } },
    { readyState: 1, watching: true, ip: '203.0.113.2', player: { playerId: 'user-b', nickname: '乙', avatarUrl: '' } },
  ]
  const event = audienceSnapshot(sockets, 0, new Map([['user-a', 50], ['user-b', 200]]))
  assert.deepEqual(event.viewers.map((viewer) => [viewer.nickname, viewer.contribution]), [['乙', 200], ['甲', 50]])
})

test('audience contribution accepts two-decimal KK amounts', async () => {
  const { base, hub, headers } = await start((token) => token === 'token-a'
    ? { id: 'user-a', nickname: '甲', avatarUrl: '' }
    : null)
  await fetch(base + '/api/live', { method: 'POST', headers })
  const speaker = await openSocket(base)
  try {
    speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-a' }))
    await nextMessage(speaker)
    const updated = Promise.race([
      waitFor(speaker, 'audience'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('contribution not published')), 500)),
    ])
    hub.addContribution('user-a', 1.5)
    const event = await updated
    assert.equal(event.viewers.find((viewer) => viewer.playerId === 'user-a').contribution, 1.5)
  } finally {
    speaker.close()
  }
})

test('the same account counts once and guests are grouped by address', async () => {
  const { base, headers } = await start((token) => token === 'token-a'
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

test('a later login for the same account kicks the earlier socket', async () => {
  const { base, hub, headers } = await start((token) => {
    if (token === 'token-a' || token === 'token-b') return { id: 'user-a', nickname: '甲', avatarUrl: '' }
    return null
  })
  const first = await openSocket(base, '203.0.113.10')
  const second = await openSocket(base, '198.51.100.8')
  const firstReady = waitFor(first, 'live.state')
  first.send(JSON.stringify({ type: 'hello', chatToken: 'token-a' }))
  await firstReady
  const kicked = waitFor(first, 'session.replaced')
  const secondReady = waitFor(second, 'live.state')
  second.send(JSON.stringify({ type: 'hello', chatToken: 'token-b' }))
  await secondReady
  const notice = await kicked
  assert.equal(notice.message, '再其他端登陆了')
  const denied = waitFor(first, 'error')
  first.send(JSON.stringify({ type: 'chat', text: '还在吗' }))
  assert.equal((await denied).error, '请先完成登录')
  first.close()
  second.close()
})

test('kickAccount notifies a logged-in socket that the account signed in elsewhere', async () => {
  const { base, hub, headers } = await start((token) => token === 'token-a'
    ? { id: 'user-a', nickname: '甲', avatarUrl: '' }
    : null)
  const socket = await openSocket(base)
  const ready = waitFor(socket, 'live.state')
  socket.send(JSON.stringify({ type: 'hello', chatToken: 'token-a' }))
  await ready
  const kicked = waitFor(socket, 'session.replaced')
  hub.kickAccount('user-a')
  assert.equal((await kicked).message, '再其他端登陆了')
  const denied = waitFor(socket, 'error')
  socket.send(JSON.stringify({ type: 'chat', text: '还在吗' }))
  assert.equal((await denied).error, '请先完成登录')
  socket.close()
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

test('temporary live preview reports conflicts and start can interrupt', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T01:00:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '测试主播', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleA = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleA, { hostName: '主播A', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  store.saveSchedule({
    enabled: false, startTime: '09:00', endTime: '22:00', timezone: 'Asia/Shanghai',
    plans: [{ id: 'hosta', kind: 'weekly', roleId: roleA, weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true }],
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], adminUsers: adminUsersFor(root) })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const preview = await fetch(base + '/api/admin/temp-live/preview', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'role', roleId: roleA, startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }),
  })
  assert.equal(preview.status, 200)
  assert.equal((await preview.json()).conflicts[0].planId, 'hosta')
  await fetch(base + '/api/live', { method: 'POST', headers })
  assert.equal(room.getState().status, 'live')
  const blocked = await fetch(base + '/api/admin/temp-live', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'role', roleId: roleA, startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }),
  })
  assert.equal(blocked.status, 409)
  assert.equal((await blocked.json()).error, '排期冲突')
  const started = await fetch(base + '/api/admin/temp-live', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'role', roleId: roleA, startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00', confirmConflicts: true }),
  })
  assert.equal(started.status, 200)
  assert.equal(store.loadSchedule().tempLive.source, 'role')
  assert.equal(room.getState().status, 'live')
  const live = await (await fetch(base + '/api/live')).json()
  assert.equal(live.hostName, '主播A')
})

test('temporary live for a role opens that role image and faces', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '测试主播', image: 'https://example.com/tools.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleA = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleA, {
    hostName: '草稿角色',
    image: 'https://example.com/draft.webp',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    gender: '女', published: true,
    active: true,
    faces: [
      { name: '差分1', image: 'data:image/jpeg;base64,YQ==', opening: true },
      { name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
    ],
  })
  const roleB = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleB, {
    hostName: '豆包',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    gender: '女', published: true,
    faces: [
      { name: '厨房', image: 'data:image/jpeg;base64,Yg==', opening: false },
      { name: '扑克牌', image: 'data:image/png;base64,aGVsbG8=', opening: true },
    ],
  })
  let opened = null
  const room = createLiveRoom({
    openSession: async (config) => {
      const liveScenes = store.prepareLiveScenes()
      opened = { image: config.image, hostName: config.hostName, startImage: liveScenes.startImage, scenes: liveScenes.scenes }
      return {
        sessionId: 'sess_role', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
      }
    },
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], adminUsers: adminUsersFor(root) })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const started = await fetch(base + '/api/admin/temp-live', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'role', roleId: roleB, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
  })
  assert.equal(started.status, 200)
  assert.equal(opened.image, 'data:image/png;base64,aGVsbG8=')
  assert.equal(opened.hostName, '豆包')
  assert.equal(opened.startImage, '')
  assert.equal(opened.scenes[0].description, '厨房')
  assert.equal(opened.scenes.length, 1)
  assert.equal(store.loadOfficialGuhwoo().image, 'data:image/png;base64,aGVsbG8=')
})

test('a later viewer receives danmaku that is still on screen', async () => {
  let clock = 1_000_000
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
    : null, {
    now: () => clock,
    chargeDanmaku: async () => ({ tier: 'green', seconds: 30, price: 20, name: '绿色弹幕' }),
  })
  await fetch(base + '/api/live', { method: 'POST', headers })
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
    id: 'danmaku-key-1',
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

test('starting a new live does not replay the previous danmaku', async () => {
  let clock = 2_000_000
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: 'https://cdn.example/a.png' }
    : null, {
    now: () => clock,
    chargeDanmaku: async () => ({ tier: 'green', seconds: 30, price: 20, name: '绿色弹幕' }),
  })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  speaker.send(JSON.stringify({ type: 'chat', text: '上一场弹幕', itemId: 'green-1', idempotencyKey: 'danmaku-key-prev' }))
  await waitFor(speaker, 'chat')
  await fetch(base + '/api/live', { method: 'DELETE', headers })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const late = await openSocket(base)
  const lateMessages = []
  late.on('message', (data) => lateMessages.push(JSON.parse(data.toString())))
  late.send(JSON.stringify({ type: 'watch' }))
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.equal(lateMessages.some((message) => message.type === 'danmaku'), false)
  speaker.close()
  late.close()
})

test('admin live rejects tools test and still starts official live', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '测试主播', image: 'https://example.com/tools.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], adminUsers: adminUsersFor(root) })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const started = await fetch(base + '/api/admin/temp-live', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'tools', startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
  })
  assert.equal(started.status, 400)
  assert.equal((await started.json()).error, '开播时间不正确')
  const official = await fetch(base + '/api/admin/temp-live', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'role', roleId, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
  })
  assert.equal(official.status, 200)
  const officialLive = await (await fetch(base + '/api/admin/live', { headers })).json()
  assert.equal(officialLive.status, 'live')
  assert.equal(officialLive.source, 'role')
})

test('role test stays off the public live', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const activeId = store.createRole().roles[0].id
  store.saveRole(activeId, { hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const draftId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(draftId, { hostName: '新角色', image: 'https://example.com/new.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: false })
  const opened = []
  function roomFor(playbackPath) {
    return createLiveRoom({
      playbackPath,
      openSession: async (config) => {
        opened.push({ apiKey: config.apiKey, image: config.image, playbackPath })
        return { sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
      },
    })
  }
  const room = roomFor('/media/live.flv')
  const roleTest = roomFor('/media/role-test.flv')
  await room.start(store.loadOfficialGuhwoo())
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, roleTest,
    voices: async () => [],
    adminUsers: adminUsersFor(root),
    media: { httpPort: 8000, streamName: () => store.loadGuhwoo().streamKey, testStreamName: () => store.loadAccount().testStreamKey },
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const started = await fetch(base + '/api/admin/role-test', { method: 'POST', headers, body: JSON.stringify({ roleId: draftId }) })
  const body = await started.json()
  assert.equal(started.status, 200)
  assert.equal(body.status, 'live')
  assert.equal(body.playbackUrl, '/media/role-test.flv')
  assert.equal(body.hostName, '新角色')
  assert.equal(opened.at(-1).apiKey, 'gw_live_testkey')
  assert.equal(opened.at(-1).image, 'https://example.com/new.jpg')
  const official = await fetch(base + '/api/live').then((response) => response.json())
  assert.equal(official.status, 'live')
  assert.equal(official.hostName, '豆包')
  assert.equal(official.playbackUrl, '/media/live.flv')
  assert.equal(store.listRoles().roles.find((role) => role.active).name, '豆包')
})

test('role test chat reaches the host without charging', async () => {
  const sent = []
  let listener = () => {}
  const charges = []
  const refunds = []
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    dialoguePolicy: 'reading',
    onRead: async () => { charges.push('read') },
    onReturn: () => { refunds.push('return') },
    openSession: async () => ({
      sessionId: 'sess',
      ready: async () => {},
      userText: async (text) => { sent.push(text) },
      subscribe(fn) { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await roleTest.start({ apiKey: 'gw', image: 'https://example.com/a.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10', streamKey: 'testkey' })
  const server = createApp({
    store: { roleTestConfig() { return {} } },
    adminToken: '',
    allowedOrigins: ['http://localhost:5173'],
    room: createLiveRoom({ openSession: async () => { throw new Error('official') } }),
    roleTest,
    voices: async () => [],
    adminUsers: adminUsersFor(),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const low = await fetch(base + '/api/admin/role-test/chat', { method: 'POST', headers, body: JSON.stringify({ text: '低档', tier: 'blue', seconds: 30, price: 1 }) })
  const high = await fetch(base + '/api/admin/role-test/chat', { method: 'POST', headers, body: JSON.stringify({ text: '高档', tier: 'red', seconds: 30, price: 9 }) })
  assert.equal(low.status, 200)
  assert.equal(high.status, 200)
  assert.deepEqual(sent, ['低档'])
  listener({ type: 'speech.started', say: '收到低档', start: 0, end: 0 })
  await new Promise((resolve) => setTimeout(resolve, 2100))
  assert.deepEqual(sent, ['低档', '高档'])
  assert.deepEqual(charges, ['read'])
  assert.deepEqual(refunds, [])
  assert.equal(roleTest.getState().caption, '收到低档')
  assert.equal(roleTest.getState().chats.some((item) => item.text === '高档'), true)
  const highLine = roleTest.getState().chats.find((item) => item.text === '高档')
  assert.equal(highLine.nickname, '测试')
  assert.equal(highLine.tier, 'red')
  assert.equal(highLine.price, 9)
  assert.equal(highLine.seconds, 30)
  assert.equal(Number.isInteger(highLine.sentAt), true)
})

test('overlapping role test starts do not open a second Guhwoo session', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  let open = 0
  let created = 0
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    openSession: async () => {
      if (open >= 1) throw Object.assign(new Error('your plan allows 1 concurrent session(s)'), { status: 429 })
      open += 1
      created += 1
      await new Promise((resolve) => setTimeout(resolve, 40))
      return {
        sessionId: `sess_${created}`,
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: async () => { open -= 1 },
      }
    },
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'],
    room: createLiveRoom({ openSession: async () => { throw new Error('official') } }),
    roleTest,
    voices: async () => [],
    adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const body = JSON.stringify({ roleId })
  const [first, second] = await Promise.all([
    fetch(base + '/api/admin/role-test', { method: 'POST', headers, body }),
    fetch(base + '/api/admin/role-test', { method: 'POST', headers, body }),
  ])
  const firstBody = await first.json()
  const secondBody = await second.json()
  assert.equal(first.status, 200)
  assert.equal(second.status, 200)
  assert.equal(firstBody.status, 'live')
  assert.equal(secondBody.status, 'live')
  assert.equal(created, 2)
  assert.equal(open, 1)
  await fetch(base + '/api/admin/role-test', { method: 'DELETE', headers })
})

test('role test status lists SDK stages while the session is starting', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '新角色', image: 'https://example.com/new.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: false })
  let release
  const waiting = new Promise((resolve) => { release = resolve })
  const room = createLiveRoom({
    openSession: async () => ({ sessionId: 'official', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }),
  })
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    openSession: async (config) => {
      config.onProgress?.('正在创建会话')
      await waiting
      config.onEvent?.({ type: 'session.ready' })
      return { sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
    },
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, roleTest, voices: async () => [], adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const pending = fetch(base + '/api/admin/role-test', { method: 'POST', headers, body: JSON.stringify({ roleId }) })
  try {
    let mid = null
    for (let i = 0; i < 40; i += 1) {
      mid = await fetch(base + '/api/admin/role-test', { headers }).then((response) => response.json())
      if (mid.status === 'starting') break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(mid.status, 'starting')
    assert.equal(mid.playbackUrl, null)
    assert.equal((mid.stages || []).some((item) => item.text === '正在创建会话'), true)
    release()
    const started = await pending
    const body = await started.json()
    assert.equal(started.status, 200)
    assert.equal(body.status, 'live')
    assert.equal((body.stages || []).some((item) => item.text === '真正在开播'), true)
  } finally {
    release()
    await pending.catch(() => {})
  }
})

test('official live status lists SDK stages while temp live is starting', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  let release
  const waiting = new Promise((resolve) => { release = resolve })
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onProgress?.('正在创建会话')
      await waiting
      config.onEvent?.({ type: 'session.ready' })
      return { sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
    },
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const pending = fetch(base + '/api/admin/temp-live', {
    method: 'POST',
    headers,
    body: JSON.stringify({ source: 'role', roleId, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
  })
  try {
    let mid = null
    for (let i = 0; i < 40; i += 1) {
      mid = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
      if (mid.status === 'starting') break
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    assert.equal(mid.status, 'starting')
    assert.equal((mid.stages || []).some((item) => item.text === '正在创建会话'), true)
    release()
    const started = await pending
    const body = await started.json()
    assert.equal(started.status, 200)
    const live = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
    assert.equal(live.status, 'live')
    assert.equal((live.stages || []).some((item) => item.text === '真正在开播'), true)
    assert.equal((body.stages || live.stages || []).some((item) => item.text === '真正在开播'), true)
  } finally {
    release()
    await pending.catch(() => {})
    server.close()
  }
})

test('starting another role stops the current test before opening a new session', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const firstId = store.createRole().roles[0].id
  store.saveRole(firstId, { hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const secondId = store.createRole().roles.find((role) => role.id !== firstId).id
  store.saveRole(secondId, { hostName: '新角色', image: 'https://example.com/new.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: false })
  let held = 0
  let peak = 0
  const opened = []
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    openSession: async (config) => {
      if (held > 0) throw Object.assign(new Error('your plan allows 1 concurrent session(s)'), { status: 429 })
      held += 1
      peak = Math.max(peak, held)
      opened.push(config.hostName)
      return {
        sessionId: `sess_${opened.length}`,
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: async () => { setTimeout(() => { held -= 1 }, 40) },
      }
    },
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'],
    room: createLiveRoom({ openSession: async () => { throw new Error('official') } }),
    roleTest,
    voices: async () => [],
    adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const first = await fetch(base + '/api/admin/role-test', { method: 'POST', headers, body: JSON.stringify({ roleId: firstId }) })
  assert.equal(first.status, 200)
  const second = await fetch(base + '/api/admin/role-test', { method: 'POST', headers, body: JSON.stringify({ roleId: secondId }) })
  const body = await second.json()
  assert.equal(second.status, 200)
  assert.equal(body.status, 'live')
  assert.equal(body.hostName, '新角色')
  assert.equal(body.roleId, secondId)
  assert.equal(peak, 1)
  assert.deepEqual(opened, ['豆包', '新角色'])
  const state = await fetch(base + '/api/admin/role-test', { headers }).then((response) => response.json())
  assert.equal(state.status, 'live')
  assert.equal(state.roleId, secondId)
  assert.equal(state.hostName, '新角色')
})

test('role test refuses to share the official key while official live is running', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_same', testApiKey: 'gw_live_same' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const room = createLiveRoom({
    openSession: async () => ({ sessionId: 'official', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }),
  })
  await room.start(store.loadOfficialGuhwoo())
  let opened = 0
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    openSession: async () => { opened += 1; throw new Error('should not open') },
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, roleTest, voices: async () => [], adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const started = await fetch(base + '/api/admin/role-test', { method: 'POST', headers, body: JSON.stringify({ roleId }) })
  const body = await started.json()
  assert.equal(started.status, 409)
  assert.match(body.error, /同一把|测试 key|并发/)
  assert.equal(opened, 0)
  assert.equal(room.getState().status, 'live')
})

test('role test stops itself 5 seconds after the admin page stops watching', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '新角色', image: 'https://example.com/new.jpg', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: false })
  const room = createLiveRoom({
    openSession: async () => ({ sessionId: 'official', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }),
  })
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    openSession: async () => ({ sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }),
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, roleTest, voices: async () => [], adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  const started = await fetch(base + '/api/admin/role-test', { method: 'POST', headers, body: JSON.stringify({ roleId }) })
  assert.equal(started.status, 200)
  assert.equal(roleTest.getState().status, 'live')
  await fetch(base + '/api/admin/role-test', { headers })
  await new Promise((resolve) => setTimeout(resolve, 3500))
  assert.equal(roleTest.getState().status, 'live')
  await new Promise((resolve) => setTimeout(resolve, 2500))
  assert.equal(roleTest.getState().status, 'idle')
})

test('blocked viewer chat is not broadcast', async () => {
  const { base, headers } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    moderateChat: async (text) => ({ allow: text !== '坏评论' }),
  })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  const denied = waitFor(speaker, 'error')
  let seen = false
  guest.on('message', (data) => {
    if (JSON.parse(data.toString()).type === 'chat') seen = true
  })
  try {
    speaker.send(JSON.stringify({ type: 'chat', text: '坏评论' }))
    assert.equal((await denied).error, '评论未通过审核')
    await new Promise((resolve) => setTimeout(resolve, 40))
    assert.equal(seen, false)
    const chatPromise = waitFor(guest, 'chat')
    speaker.send(JSON.stringify({ type: 'chat', text: '大家好' }))
    assert.equal((await chatPromise).text, '大家好')
  } finally {
    guest.close()
    speaker.close()
  }
})

test('paid danmaku is moderated before quoting', async () => {
  const quotes = []
  const { base, headers } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    moderateChat: async (text) => ({ allow: text !== '坏弹幕' }),
    quoteDanmaku: async (token, body) => {
      quotes.push(body)
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async () => ({ balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }),
    releaseDanmaku: async () => ({ balance: 100, currency: 'diamonds' }),
  })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  const denied = waitFor(speaker, 'error')
  try {
    speaker.send(JSON.stringify({ type: 'chat', text: '坏弹幕', itemId: 'green-1', idempotencyKey: 'danmaku-key-block' }))
    assert.equal((await denied).error, '评论未通过审核')
    assert.equal(quotes.length, 0)
  } finally {
    speaker.close()
  }
})

test('moderation failure still broadcasts the comment', async () => {
  const { base, headers } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    moderateChat: async () => { throw new Error('tencent down') },
  })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  guest.send(JSON.stringify({ type: 'watch' }))
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await Promise.all([nextMessage(guest), nextMessage(speaker)])
  const chatPromise = waitFor(guest, 'chat')
  try {
    speaker.send(JSON.stringify({ type: 'chat', text: '审核挂了也要发出' }))
    assert.equal((await chatPromise).text, '审核挂了也要发出')
  } finally {
    guest.close()
    speaker.close()
  }
})

test('a muted viewer cannot send chat or paid danmaku', async () => {
  const quotes = []
  const { base, headers } = await start((token) => token === 'token-1' ? { id: 'user-1', nickname: '小明', avatarUrl: '' } : null, {
    chatMute: (playerId) => playerId === 'user-1'
      ? { muted: true, notice: '禁止发言 10分钟，原因：因发言不当，被其他用户举报弹幕' }
      : { muted: false },
    quoteDanmaku: async (token, body) => {
      quotes.push(body)
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async () => ({ balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }),
    releaseDanmaku: async () => ({ balance: 100, currency: 'diamonds' }),
  })
  await fetch(base + '/api/live', { method: 'POST', headers })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  const denied = waitFor(speaker, 'error')
  try {
    speaker.send(JSON.stringify({ type: 'chat', text: '大家好' }))
    assert.equal((await denied).error, '禁止发言 10分钟，原因：因发言不当，被其他用户举报弹幕')
    const paidDenied = waitFor(speaker, 'error')
    speaker.send(JSON.stringify({ type: 'chat', text: '付费弹幕', itemId: 'green-1', idempotencyKey: 'muted-danmaku' }))
    assert.equal((await paidDenied).error, '禁止发言 10分钟，原因：因发言不当，被其他用户举报弹幕')
    assert.equal(quotes.length, 0)
  } finally {
    speaker.close()
  }
})

test('role test chat stays off the viewer moderation hook', () => {
  const index = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  const http = fs.readFileSync(new URL('../src/http.js', import.meta.url), 'utf8')
  const roleChat = http.slice(http.indexOf('/api/admin/role-test/chat'), http.indexOf('/api/funloom'))
  assert.match(index, /moderateChat:/)
  assert.equal(roleChat.includes('moderateChat'), false)
})

test('official live writes a status snapshot that another admin read can see, then deletes it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const liveStatus = createLiveStatus({ dataDir })
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onProgress?.('正在创建会话')
      config.onEvent?.({ type: 'session.ready' })
      return { sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
    },
  })
  room.subscribe((event) => {
    if (event.type !== 'live.state' || store.liveSource() === 'tools') return
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({
        status: event.status,
        hostName: '正式主播',
        stage: event.stage || '',
        stages: event.stages || [],
      })
      return
    }
    if (event.status === 'closing' || event.status === 'idle') liveStatus.clear()
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], liveStatus, adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  try {
    const started = await fetch(base + '/api/admin/temp-live', {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: 'role', roleId, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
    })
    assert.equal(started.status, 200)
    const live = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
    assert.equal(live.status, 'live')
    assert.equal(live.hostName, '正式主播')
    assert.equal((live.stages || []).some((item) => item.text === '正在创建会话'), true)
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), true)
    const stopped = await fetch(base + '/api/live', { method: 'DELETE', headers })
    assert.equal(stopped.status, 200)
    const idle = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
    assert.equal(idle.status, 'idle')
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), false)
  } finally {
    server.close()
  }
})

test('closing official live clears the snapshot and admin live reports closing', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const liveStatus = createLiveStatus({ dataDir })
  let finishClose
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onProgress?.('正在创建会话')
      config.onEvent?.({ type: 'session.ready' })
      return {
        sessionId: 'sess',
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: () => new Promise((resolve) => { finishClose = resolve }),
      }
    },
  })
  room.subscribe((event) => {
    if (event.type !== 'live.state' || store.liveSource() === 'tools') return
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({
        status: event.status,
        hostName: '正式主播',
        stage: event.stage || '',
        stages: event.stages || [],
      })
      return
    }
    if (event.status === 'closing' || event.status === 'idle') liveStatus.clear()
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], liveStatus, adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  try {
    const started = await fetch(base + '/api/admin/temp-live', {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: 'role', roleId, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
    })
    assert.equal(started.status, 200)
    const stopping = fetch(base + '/api/live', { method: 'DELETE', headers })
    let closing = null
    for (let attempt = 0; attempt < 20; attempt += 1) {
      closing = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
      if (room.getState().status === 'closing') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(room.getState().status, 'closing')
    assert.equal(closing.status, 'closing')
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), false)
    const watch = await fetch(base + '/api/live').then((response) => response.json())
    assert.equal(watch.status, 'closing')
    finishClose()
    assert.equal((await stopping).status, 200)
    const idle = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
    assert.equal(idle.status, 'idle')
  } finally {
    finishClose?.()
    server.close()
  }
})

test('stopping while the official live is still starting reports closing to watchers', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  let finishStart
  const room = createLiveRoom({
    openSession: async () => {
      await new Promise((resolve) => { finishStart = resolve })
      return {
        sessionId: 'sess',
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: async () => {},
      }
    },
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  try {
    const starting = fetch(base + '/api/live', { method: 'POST', headers })
    for (let attempt = 0; attempt < 20; attempt += 1) {
      if (room.getState().status === 'starting') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(room.getState().status, 'starting')
    const stopping = fetch(base + '/api/live', { method: 'DELETE', headers })
    let watch = null
    for (let attempt = 0; attempt < 20; attempt += 1) {
      watch = await fetch(base + '/api/live').then((response) => response.json())
      if (watch.status === 'closing') break
      await new Promise((resolve) => setTimeout(resolve, 10))
    }
    assert.equal(watch.status, 'closing')
    finishStart()
    assert.equal((await starting).status, 200)
    assert.equal((await stopping).status, 200)
  } finally {
    finishStart?.()
    server.close()
  }
})

test('official live snapshot is cleared when the room starts closing', () => {
  const index = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.match(index, /event\.status === 'closing' \|\| event\.status === 'idle'/)
})

test('rejected tools live does not write the official status snapshot', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret', testApiKey: 'gw_test_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_test_secret', hostName: '测试主播', image: 'https://example.com/tools.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const liveStatus = createLiveStatus({ dataDir })
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onEvent?.({ type: 'session.ready' })
      return { sessionId: 'sess-tools', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
    },
  })
  room.subscribe((event) => {
    if (event.type !== 'live.state' || store.liveSource() === 'tools') return
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({ status: event.status, hostName: '测试主播', stage: event.stage || '', stages: event.stages || [] })
      return
    }
    if (event.status === 'closing' || event.status === 'idle') liveStatus.clear()
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], liveStatus, adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  try {
    const started = await fetch(base + '/api/admin/temp-live', {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: 'tools', startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
    })
    assert.equal(started.status, 400)
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), false)
  } finally {
    await fetch(base + '/api/live', { method: 'DELETE', headers }).catch(() => {})
    server.close()
  }
})

test('ordinary danmaku is charged as soon as it is sent and does not wait for a reply', async () => {
  const charges = []
  let finishCharge = () => {}
  let finishSc = () => {}
  const gate = new Promise((resolve) => { finishCharge = resolve })
  const scGate = new Promise((resolve) => { finishSc = resolve })
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: '' }
    : null, {
    quoteDanmaku: async (_token, body) => {
      if (body.itemId === 'plain-1') return { balance: 99, currency: 'diamonds', tier: '', seconds: 0, price: 1, name: '普通弹幕' }
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async (_token, body) => {
      charges.push(body.idempotencyKey)
      if (body.itemId === 'plain-1') {
        await gate
        return { balance: 98, currency: 'diamonds', tier: '', seconds: 0, price: 1, name: '普通弹幕' }
      }
      await scGate
    },
    releaseDanmaku: async () => ({ balance: 100, currency: 'diamonds' }),
    dialoguePolicy: 'reading',
  })
  const guest = await openSocket(base)
  const speaker = await openSocket(base)
  try {
    guest.send(JSON.stringify({ type: 'watch' }))
    speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
    await Promise.all([nextMessage(guest), nextMessage(speaker)])
    await fetch(base + '/api/live', { method: 'POST', headers })
    const scChat = waitFor(guest, 'chat')
    speaker.send(JSON.stringify({ type: 'chat', text: '先占着主播', itemId: 'green-1', idempotencyKey: 'danmaku-key-sc' }))
    await scChat
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.deepEqual(charges, [])
    const chatPromise = waitFor(guest, 'chat')
    speaker.send(JSON.stringify({ type: 'chat', text: '先发出去', itemId: 'plain-1', idempotencyKey: 'danmaku-key-plain' }))
    const chat = await chatPromise
    assert.equal(chat.text, '先发出去')
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.deepEqual(charges, ['danmaku-key-plain'])
    finishCharge()
  } finally {
    finishCharge()
    finishSc()
    speaker.close()
    guest.close()
    await fetch(base + '/api/live', { method: 'DELETE', headers }).catch(() => {})
  }
})

test('an unread ordinary danmaku is charged and an unread SC is refunded', async () => {
  const charges = []
  const refunds = []
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: '' }
    : null, {
    quoteDanmaku: async (_token, body) => {
      if (body.itemId === 'plain-1') return { balance: 99, currency: 'diamonds', tier: '', seconds: 0, price: 1, name: '普通弹幕' }
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async (_token, body) => {
      charges.push(body.idempotencyKey)
      if (body.itemId === 'plain-1') return { balance: 99, currency: 'diamonds', tier: '', seconds: 0, price: 1, name: '普通弹幕' }
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    releaseDanmaku: async (_token, body) => {
      refunds.push(body.idempotencyKey)
      return { balance: 100, currency: 'diamonds' }
    },
    dialoguePolicy: 'reading',
  })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  await fetch(base + '/api/live', { method: 'POST', headers })
  const firstPaid = waitFor(speaker, 'danmaku.paid')
  speaker.send(JSON.stringify({ type: 'chat', text: '先读这条', itemId: 'green-1', idempotencyKey: 'danmaku-key-hold' }))
  await firstPaid
  await new Promise((resolve) => setTimeout(resolve, 30))
  const ordinaryPaid = waitFor(speaker, 'danmaku.paid')
  speaker.send(JSON.stringify({ type: 'chat', text: '普通未回', itemId: 'plain-1', idempotencyKey: 'danmaku-key-plain' }))
  await ordinaryPaid
  const scPaid = waitFor(speaker, 'danmaku.paid')
  speaker.send(JSON.stringify({ type: 'chat', text: 'SC未回', itemId: 'green-1', idempotencyKey: 'danmaku-key-sc' }))
  await scPaid
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(charges, ['danmaku-key-plain'])
  assert.deepEqual(refunds, [])
  const returned = waitFor(speaker, 'danmaku.returned')
  try {
    await fetch(base + '/api/live', { method: 'DELETE', headers })
    assert.equal((await returned).reason, 'ended')
    await new Promise((resolve) => setTimeout(resolve, 30))
    assert.deepEqual(charges, ['danmaku-key-plain'])
    assert.deepEqual(refunds.sort(), ['danmaku-key-hold', 'danmaku-key-sc'])
  } finally {
    speaker.close()
  }
})

test('an expired SC tells the sender the pin time ended and refunds once', async () => {
  const refunds = []
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: '' }
    : null, {
    quoteDanmaku: async (_token, body) => {
      if (body.itemId === 'hold-1') return { balance: 70, currency: 'diamonds', tier: 'blue', seconds: 90, price: 10, name: '蓝色弹幕' }
      return { balance: 40, currency: 'diamonds', tier: 'green', seconds: 1, price: 30, name: '绿色弹幕' }
    },
    collectDanmaku: async () => ({ balance: 70, currency: 'diamonds', tier: 'blue', seconds: 90, price: 10, name: '蓝色弹幕' }),
    releaseDanmaku: async (_token, body) => {
      refunds.push(body.idempotencyKey)
      return { balance: 100, currency: 'diamonds' }
    },
    dialoguePolicy: 'reading',
  })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  await fetch(base + '/api/live', { method: 'POST', headers })
  speaker.send(JSON.stringify({ type: 'chat', text: '先占着', itemId: 'hold-1', idempotencyKey: 'danmaku-key-hold' }))
  await waitFor(speaker, 'chat')
  const returned = waitFor(speaker, 'danmaku.returned', 3000)
  speaker.send(JSON.stringify({ type: 'chat', text: '会过期', itemId: 'green-1', idempotencyKey: 'danmaku-key-expire' }))
  const event = await returned
  assert.equal(event.id, 'danmaku-key-expire')
  assert.equal(event.reason, 'timeout')
  assert.equal(event.price, 30)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(refunds, ['danmaku-key-expire'])
  speaker.close()
  const again = await openSocket(base)
  again.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  const mine = await waitFor(again, 'danmaku.mine')
  assert.equal(mine.items.some((item) => item.id === 'danmaku-key-expire' && item.status === 'returned' && item.price === 30), true)
  again.close()
  await fetch(base + '/api/live', { method: 'DELETE', headers })
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(refunds.sort(), ['danmaku-key-expire', 'danmaku-key-hold'])
})

test('closing live refunds an unfinished SC reply and keeps a finished reply charged', async () => {
  const charges = []
  const refunds = []
  const { base, headers } = await start((token) => token === 'token-1'
    ? { id: 'user-1', nickname: '小明', avatarUrl: '' }
    : null, {
    quoteDanmaku: async () => ({ balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }),
    collectDanmaku: async (_token, body) => {
      charges.push(body.idempotencyKey)
      return { balance: 70, currency: 'diamonds', tier: 'green', seconds: 90, price: 30, name: '绿色弹幕' }
    },
    releaseDanmaku: async (_token, body) => {
      refunds.push(body.idempotencyKey)
      return { balance: 100, currency: 'diamonds' }
    },
    dialoguePolicy: 'reading',
    autoSpeak: true,
  })
  const speaker = await openSocket(base)
  speaker.send(JSON.stringify({ type: 'hello', chatToken: 'token-1' }))
  await nextMessage(speaker)
  await fetch(base + '/api/live', { method: 'POST', headers })
  speaker.send(JSON.stringify({ type: 'chat', text: '已说完', itemId: 'green-1', idempotencyKey: 'danmaku-key-done' }))
  await waitFor(speaker, 'speech')
  await new Promise((resolve) => setTimeout(resolve, 2200))
  assert.deepEqual(charges, ['danmaku-key-done'])
  const speaking = waitFor(speaker, 'speech')
  speaker.send(JSON.stringify({ type: 'chat', text: '还没说完', itemId: 'green-1', idempotencyKey: 'danmaku-key-open' }))
  await speaking
  const returned = waitFor(speaker, 'danmaku.returned')
  await fetch(base + '/api/live', { method: 'DELETE', headers })
  const event = await returned
  assert.equal(event.id, 'danmaku-key-open')
  assert.equal(event.reason, 'ended')
  assert.equal(event.price, 30)
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.deepEqual(charges, ['danmaku-key-done'])
  assert.deepEqual(refunds, ['danmaku-key-open'])
  speaker.close()
})

async function startWithRecordings() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-http-rec-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  fs.mkdirSync(avatarDir, { recursive: true })
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '主播', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  const roleDir = path.join(recordDir, 'roles', roleId)
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), '{"startedAt":1700000000000,"events":[]}\n')
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root), catalog, avatarDir, recordBurn: false,
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  return { base, headers, catalog, roleDir, roleId, recordDir }
}

function writeSampleFlv(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const result = spawnSync(createRequire(import.meta.url)('ffmpeg-static'), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'flv', file,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to write sample flv')
}

test('pending recordings require admin and stay hidden from public replay after burned upload', async () => {
  const { base, headers, roleDir, roleId } = await startWithRecordings()
  const flvId = `roles/${roleId}/1700000000000.flv`
  const mp4Id = `roles/${roleId}/1700000000000.mp4`
  const denied = await fetch(base + '/api/admin/recordings/pending')
  assert.equal(denied.status, 401)
  const pending = await fetch(base + '/api/admin/recordings/pending', { headers })
  assert.equal(pending.status, 200)
  const pendingBody = await pending.json()
  assert.equal(pendingBody.recordings[0].id, flvId)
  const packed = await fetch(base + '/api/admin/recordings/pack/' + encodeURIComponent(flvId), { headers })
  assert.equal(packed.status, 200)
  const pack = await packed.json()
  assert.equal(pack.files.some((item) => item.name.endsWith('.flv')), true)
  assert.equal(pack.files.some((item) => item.name.endsWith('.overlay.json')), true)
  const bad = await fetch(base + '/api/admin/recordings/burned/' + encodeURIComponent(flvId), {
    method: 'POST', headers: { authorization: headers.authorization }, body: Buffer.from('not-mp4'),
  })
  assert.equal(bad.status, 400)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.flv')), true)
  const uploaded = await fetch(base + '/api/admin/recordings/burned/' + encodeURIComponent(flvId), {
    method: 'POST', headers: { authorization: headers.authorization }, body: Buffer.from('....ftypisom'),
  })
  assert.equal(uploaded.status, 200)
  assert.equal((await uploaded.json()).id, mp4Id)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.flv')), false)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.overlay.json')), false)
  const live = await fetch(base + '/api/live')
  assert.deepEqual((await live.json()).replays, [])
  const shown = await fetch(base + '/api/admin/recordings/' + encodeURIComponent(mp4Id), {
    method: 'PUT', headers, body: JSON.stringify({ shown: true }),
  })
  assert.equal(shown.status, 200)
})

test('library export lists files and downloads the timeline', async () => {
  const { base, headers, roleId, recordDir, catalog, roleDir } = await startWithRecordings()
  writeSampleFlv(path.join(roleDir, '1700000000000.flv'))
  assert.equal(await packFinishedFlvs({ recordDir, catalog }), 1)
  const mp4Id = `roles/${roleId}/1700000000000.mp4`
  const denied = await fetch(base + '/api/admin/recordings/export/' + encodeURIComponent(mp4Id))
  assert.equal(denied.status, 401)
  const listed = await fetch(base + '/api/admin/recordings/export/' + encodeURIComponent(mp4Id), { headers })
  assert.equal(listed.status, 200)
  const body = await listed.json()
  assert.equal(body.overlay, true)
  assert.equal(body.files.some((item) => item.name === '1700000000000.mp4'), true)
  assert.equal(body.files.some((item) => item.name === '1700000000000.overlay.json'), true)
  const overlay = await fetch(base + '/api/admin/recordings/overlay/' + encodeURIComponent(mp4Id), { headers })
  assert.equal(overlay.status, 200)
  assert.match(await overlay.text(), /startedAt/)
  const packed = await fetch(base + '/api/admin/recordings/export-zip/' + encodeURIComponent(mp4Id), { headers })
  assert.equal(packed.status, 200)
  assert.match(packed.headers.get('content-disposition') || '', /1700000000000\.zip/)
  const zipBytes = Buffer.from(await packed.arrayBuffer())
  assert.equal(zipBytes.subarray(0, 2).toString(), 'PK')
})

test('uploading a role flv packs it to mp4', async () => {
  const { base, headers, roleId, recordDir } = await startWithRecordings()
  const flv = path.join(os.tmpdir(), `upload-${Date.now()}.flv`)
  writeSampleFlv(flv)
  const uploaded = await fetch(`${base}/api/admin/roles/${roleId}/recordings`, {
    method: 'POST',
    headers: { ...headers, 'x-filename': 'clip.flv' },
    body: fs.readFileSync(flv),
  })
  assert.equal(uploaded.status, 200)
  const body = await uploaded.json()
  assert.equal(body.recordings.some((item) => item.id.endsWith('.mp4') && item.source === 'upload'), true)
  assert.equal(fs.readdirSync(path.join(recordDir, 'roles', roleId)).some((name) => name.endsWith('.flv') && name !== '1700000000000.flv'), false)
})

async function startWithBurn({ recordBurn = true, enabled = false, burnEnv = null, burnClip = null } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-http-burn-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  fs.mkdirSync(recordDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  if (enabled) store.saveSchedule({ ...store.loadSchedule(), recordBurn: true })
  const burnQueue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir,
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => recordBurn && store.loadSchedule().recordBurn === true,
    burnClip: burnClip || (async () => ({ ok: true })),
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root), catalog, avatarDir, recordBurn, burnQueue, burnEnv,
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  return { base, headers, catalog, recordDir, avatarDir }
}

test('burn routes stay closed when local burn is off', async () => {
  const { base, headers } = await startWithBurn({ recordBurn: false, enabled: true })
  const denied = await fetch(base + '/api/admin/burn', { headers })
  assert.equal(denied.status, 403)
})

test('burn env routes stay closed when local burn is off', async () => {
  const { base, headers } = await startWithBurn({ recordBurn: false, enabled: true })
  const denied = await fetch(base + '/api/admin/burn/env', { headers })
  assert.equal(denied.status, 403)
  const setup = await fetch(base + '/api/admin/burn/env/setup', { method: 'POST', headers })
  assert.equal(setup.status, 403)
})

test('burn env can be read and setup started when local burn is on', async () => {
  let started = 0
  const burnEnv = {
    snapshot: () => ({ ready: true, installing: false, step: 'encoder', encoder: 'h264_nvenc', error: '', message: '烧录环境已就绪', reboot: false }),
    start: async () => {
      started += 1
      return { ready: true, installing: false, step: 'encoder', encoder: 'h264_nvenc', error: '', message: '烧录环境已就绪', reboot: false }
    },
  }
  const { base, headers } = await startWithBurn({ recordBurn: true, enabled: true, burnEnv })
  const listed = await fetch(base + '/api/admin/burn/env', { headers })
  assert.equal(listed.status, 200)
  assert.equal((await listed.json()).encoder, 'h264_nvenc')
  const setup = await fetch(base + '/api/admin/burn/env/setup', { method: 'POST', headers })
  assert.equal(setup.status, 200)
  assert.equal(started, 1)
})

test('burn import writes the video and rejects a timeline without it', async () => {
  const { base, headers, catalog } = await startWithBurn({ recordBurn: true, enabled: true })
  const missing = await fetch(base + '/api/admin/burn/import', {
    method: 'POST',
    headers: { ...headers, 'x-filename': '1700000000000.overlay.json', 'x-recording-id': '1700000000000', 'x-kind': 'overlay' },
    body: Buffer.from('{"startedAt":1,"events":[]}'),
  })
  assert.equal(missing.status, 400)
  assert.match((await missing.json()).error, /1700000000000/)
  const video = await fetch(base + '/api/admin/burn/import', {
    method: 'POST',
    headers: { ...headers, 'x-filename': '1700000000000.flv', 'x-recording-id': '1700000000000', 'x-kind': 'video' },
    body: Buffer.from('flv-bytes'),
  })
  assert.equal(video.status, 200)
  assert.equal(catalog.fileForAdmin('live/import/1700000000000.flv') !== null, true)
  const overlay = await fetch(base + '/api/admin/burn/import', {
    method: 'POST',
    headers: { ...headers, 'x-filename': '1700000000000.overlay.json', 'x-recording-id': '1700000000000', 'x-kind': 'overlay' },
    body: Buffer.from('{"startedAt":1,"events":[]}'),
  })
  assert.equal(overlay.status, 200)
  const listed = await fetch(base + '/api/admin/burn', { headers })
  assert.equal(listed.status, 200)
  const body = await listed.json()
  assert.equal(body.items[0].id, 'live/import/1700000000000.flv')
  assert.deepEqual(body.items[0].layers, ['AI生成', '主播回复', '公屏', 'SC弹幕'])
})

test('burn import unpacks a library export zip and keeps the replay timeline', async () => {
  const { base, headers, catalog, avatarDir } = await startWithBurn({ recordBurn: true, enabled: true })
  const timeline = {
    startedAt: 1700000000000,
    events: [{ at: 1, type: 'danmaku.start', id: 'm1', nickname: '小明', avatarUrl: '/media/avatars/a.jpg', text: '你好', tier: 'blue', price: 10 }],
  }
  const zip = buildZip([
    { name: '1700000000000/1700000000000.mp4', bytes: Buffer.from('....ftypisom') },
    { name: '1700000000000/1700000000000.overlay.json', bytes: Buffer.from(JSON.stringify(timeline)) },
    { name: '1700000000000/avatars/a.jpg', bytes: Buffer.from('avatar-bytes') },
  ])
  const imported = await fetch(base + '/api/admin/burn/import', {
    method: 'POST',
    headers: { ...headers, 'x-filename': encodeURIComponent('1700000000000.zip'), 'x-recording-id': '1700000000000', 'x-kind': 'zip' },
    body: zip,
  })
  assert.equal(imported.status, 200, await imported.clone().text())
  const saved = await imported.json()
  assert.equal(saved.overlay, true)
  assert.equal(saved.events, 1)
  const video = catalog.fileForAdmin(saved.id)
  assert.equal(Boolean(video), true)
  const overlay = JSON.parse(fs.readFileSync(video.replace(/\.[^.]+$/, '.overlay.json'), 'utf8'))
  assert.equal(overlay.events[0].text, '你好')
  assert.equal(overlay.events[0].type, 'danmaku.start')
  assert.equal(fs.readFileSync(path.join(avatarDir, 'a.jpg'), 'utf8'), 'avatar-bytes')
  const listed = await fetch(base + '/api/admin/burn', { headers })
  const item = (await listed.json()).items.find((entry) => entry.id === saved.id)
  assert.deepEqual(item.layers, ['AI生成', '主播回复', '公屏', 'SC弹幕'])
})

test('deleting a burning recording stops the burn task', async () => {
  let finished = false
  let aborted = false
  let release = () => {}
  const gate = new Promise((resolve) => { release = resolve })
  const { base, headers, catalog, recordDir } = await startWithBurn({
    recordBurn: true,
    enabled: true,
    burnClip: async (id, control) => {
      await gate
      await control.waitIfPaused()
      if (control.paused()) {
        aborted = true
        return { ok: false, paused: true }
      }
      finished = true
      return { ok: true }
    },
  })
  fs.writeFileSync(path.join(recordDir, 'live-burn.flv'), 'flv-bytes')
  const id = catalog.list().find((entry) => entry.id === 'live-burn.flv').id
  const started = await fetch(base + '/api/admin/burn/start', {
    method: 'POST', headers, body: JSON.stringify({ id }),
  })
  assert.equal(started.status, 200)
  await new Promise((resolve) => setTimeout(resolve, 20))
  const burning = await fetch(base + '/api/admin/burn', { headers }).then((res) => res.json())
  assert.equal(burning.current, id)
  const removed = await fetch(base + '/api/admin/recordings/' + encodeURIComponent(id), {
    method: 'DELETE', headers,
  })
  assert.equal(removed.status, 200)
  release()
  await new Promise((resolve) => setTimeout(resolve, 30))
  assert.equal(aborted, true)
  assert.equal(finished, false)
  assert.equal(fs.existsSync(path.join(recordDir, 'live-burn.flv')), false)
  const listed = await fetch(base + '/api/admin/burn', { headers }).then((res) => res.json())
  assert.equal(listed.current, '')
  assert.equal(listed.items.some((entry) => entry.id === id), false)
})
