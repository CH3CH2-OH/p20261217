import test from 'node:test'
import assert from 'node:assert/strict'
import { createLiveRoom } from '../src/liveRoom.js'
import { registerDialoguePolicy } from '../src/dialoguePolicy.js'

const config = {
  apiKey: 'gw_live_secret',
  image: 'https://example.com/a.png',
  description: '外貌',
  voice: '声音',
  persona: '人设',
  aspectRatio: 'auto',
  ingestHost: '203.0.113.10',
  streamKey: 'roomkey',
}
const player = { playerId: 'p1', nickname: '甲', avatarUrl: null }

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

test('second start is rejected and ready failure closes the session', async () => {
  const gate = deferred()
  let closed = 0
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: () => gate.promise,
      userText: async () => {},
      subscribe: () => () => {},
      close: async () => { closed += 1 },
    }),
  })
  const first = room.start(config)
  await Promise.resolve()
  await assert.rejects(room.start(config), (error) => error.status === 409)
  gate.reject(new Error('not ready'))
  await assert.rejects(first, (error) => error.status === 502)
  assert.equal(closed, 1)
  assert.equal(room.getState().status, 'idle')
})

test('only the host can stop, and chat is validated before userText', async () => {
  const sent = []
  const events = []
  let listener
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async (text) => sent.push(text),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(config)
  assert.equal(room.getState().playbackUrl, '/media/live.flv')
  await assert.rejects(room.chat(player, '   '), /评论不能为空/)
  await assert.rejects(room.chat(player, '字'.repeat(201)), /评论不能超过 200 字/)
  await room.chat(player, ' 你好 ')
  assert.deepEqual(sent, ['你好'])
  listener({ type: 'speech.started', say: '欢迎', start: 1, end: 2 })
  listener({ type: 'speech.started', say: '欢迎', start: 3, end: 4 })
  assert.equal(events.filter((event) => event.type === 'chat' && event.from === 'character').length, 2)
  await room.stop()
  assert.equal(room.getState().status, 'idle')
})

function fakeTime() {
  let clock = 0
  const queue = []
  let nextId = 1
  return {
    now: () => clock,
    schedule(fn, ms) {
      const id = nextId++
      queue.push({ id, at: clock + ms, fn })
      return id
    },
    cancel(id) {
      const index = queue.findIndex((item) => item.id === id)
      if (index >= 0) queue.splice(index, 1)
    },
    async advance(ms) {
      clock += ms
      for (;;) {
        queue.sort((left, right) => left.at - right.at)
        const due = queue.find((item) => item.at <= clock)
        if (!due) break
        queue.splice(queue.indexOf(due), 1)
        due.fn()
        await Promise.resolve()
      }
    },
  }
}

test('only the latest viewer line is sent, and the next waits until the host finishes', async () => {
  const sent = []
  const time = fakeTime()
  let listener
  const room = createLiveRoom({
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async (text, name) => sent.push({ text, name }),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.start(config)
  await room.chat(player, '第一句')
  await room.chat({ playerId: 'p2', nickname: '乙', avatarUrl: null }, '第二句')
  await room.chat({ playerId: 'p3', nickname: '丙', avatarUrl: null }, '第三句')
  assert.deepEqual(sent, [{ text: '第一句', name: '甲' }])
  listener({ type: 'speech.started', say: '回应', start: 0, end: 2 })
  await time.advance(1999)
  assert.equal(sent.length, 1)
  await time.advance(1)
  assert.deepEqual(sent[1], { text: '第三句', name: '丙' })
})

test('a quiet host releases the next viewer line after 15 seconds', async () => {
  const sent = []
  const time = fakeTime()
  const room = createLiveRoom({
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async (text, name) => sent.push({ text, name }),
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  await room.start(config)
  await room.chat(player, '第一句')
  await room.chat({ playerId: 'p2', nickname: '乙', avatarUrl: null }, '后一句')
  await time.advance(14999)
  assert.deepEqual(sent, [{ text: '第一句', name: '甲' }])
  await time.advance(1)
  assert.deepEqual(sent[1], { text: '后一句', name: '乙' })
})

test('the room uses the selected dialogue policy', async () => {
  registerDialoguePolicy('hold-all', () => ({
    offer() {},
    spoken() {},
    reset() {},
  }))
  const sent = []
  const events = []
  const room = createLiveRoom({
    dialoguePolicy: 'hold-all',
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async (text) => sent.push(text),
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(config)
  await room.chat(player, '只在公屏')
  assert.deepEqual(sent, [])
  assert.equal(events.filter((event) => event.type === 'chat' && event.text === '只在公屏').length, 1)
})

test('public chat works while idle and is not sent to Guhwoo', async () => {
  let opened = 0
  const events = []
  const room = createLiveRoom({ openSession: async () => { opened += 1 } })
  room.subscribe((event) => events.push(event))
  await room.chat(player, '没开播也能说')
  assert.equal(opened, 0)
  assert.deepEqual(events.filter((event) => event.type === 'chat'), [{
    type: 'chat',
    from: 'viewer',
    playerId: 'p1',
    nickname: '甲',
    avatarUrl: null,
    text: '没开播也能说',
  }])
})

test('live controls are rejected while idle and forwarded while live', async () => {
  const sent = []
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async () => {},
      command: (message) => sent.push(message),
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  assert.throws(() => room.control({ type: 'cancel' }), (error) => error.status === 409)
  await room.start(config)
  assert.deepEqual(room.control({ type: 'cancel' }), { ok: true })
  assert.deepEqual(sent, [{ type: 'cancel' }])
})

test('direct watch details stay on the admin state', async () => {
  let listener
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      whepUrl: 'https://play.example/whep',
      ready: async () => {},
      userText: async () => {},
      command() {},
      sessionInfo: async () => ({ billedSeconds: 3, image: 'sofa', rtmp: null }),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.start(config)
  listener({ type: 'rtmp.status', index: 0, host: 'live.example', state: 'live' })
  listener({ type: 'session.warning', warning: 'stall', seconds: 2 })
  assert.equal(room.getState().whepUrl, undefined)
  const admin = await room.adminState()
  assert.equal(admin.whepUrl, 'https://play.example/whep')
  assert.equal(admin.billedSeconds, 3)
  assert.equal(admin.image, 'sofa')
  assert.equal(admin.warning, '画面停顿 2 秒')
  assert.equal(admin.rtmp[0].host, 'live.example')
})

test('incomplete config does not open a session', async () => {
  let opened = 0
  const room = createLiveRoom({ openSession: async () => { opened += 1 } })
  await assert.rejects(room.start({ ...config, apiKey: '' }), /请先在管理后台完成 Guhwoo 配置/)
  assert.equal(opened, 0)
})
