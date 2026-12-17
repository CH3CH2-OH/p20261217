import test from 'node:test'
import assert from 'node:assert/strict'
import { createLiveRoom } from '../src/liveRoom.js'

const config = {
  apiKey: 'gw_live_secret',
  image: 'https://example.com/a.png',
  description: '外貌',
  voice: '声音',
  persona: '人设',
  aspectRatio: 'auto',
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
      whepUrl: 'https://play.example/whep',
      ready: () => gate.promise,
      userText: async () => {},
      subscribe: () => () => {},
      close: async () => { closed += 1 },
    }),
  })
  const first = room.start(player, config)
  await Promise.resolve()
  await assert.rejects(room.start(player, config), (error) => error.status === 409)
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
      whepUrl: 'https://play.example/whep',
      ready: async () => {},
      userText: async (text) => sent.push(text),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(player, config)
  await assert.rejects(room.stop('other'), (error) => error.status === 403)
  await assert.rejects(room.chat(player, '   '), /评论不能为空/)
  await assert.rejects(room.chat(player, '字'.repeat(201)), /评论不能超过 200 字/)
  await room.chat(player, ' 你好 ')
  assert.deepEqual(sent, ['你好'])
  listener({ type: 'speech.started', say: '欢迎', start: 1, end: 2 })
  listener({ type: 'speech.started', say: '欢迎', start: 3, end: 4 })
  assert.equal(events.filter((event) => event.type === 'chat' && event.from === 'character').length, 2)
  await room.stop('p1')
  assert.equal(room.getState().status, 'idle')
})

test('incomplete config does not open a session', async () => {
  let opened = 0
  const room = createLiveRoom({ openSession: async () => { opened += 1 } })
  await assert.rejects(room.start(player, { ...config, apiKey: '' }), /请先在管理后台完成 Guhwoo 配置/)
  assert.equal(opened, 0)
})
