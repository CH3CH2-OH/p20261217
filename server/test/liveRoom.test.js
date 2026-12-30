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
  const spoken = events.filter((event) => event.type === 'chat' && event.from === 'character')
  assert.equal(spoken.length, 2)
  assert.equal(spoken[0].nickname, '主播')
  await room.stop()
  assert.equal(room.getState().status, 'idle')
})

test('host reads a speakable nickname and falls back to 这位观众', async () => {
  const sent = []
  const room = createLiveRoom({
    dialoguePolicy: 'reading',
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async (text, name) => sent.push({ text, name }),
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  await room.start(config)
  await room.chat({ playerId: 'p1', nickname: '小明', avatarUrl: null }, '你好')
  assert.deepEqual(sent, [{ text: '你好', name: '小明' }])
  await room.stop()
  const again = createLiveRoom({
    dialoguePolicy: 'reading',
    openSession: async () => ({
      sessionId: 'sess_2',
      ready: async () => {},
      userText: async (text, name) => sent.push({ text, name }),
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  await again.start(config)
  await again.chat({ playerId: 'p2', nickname: '***', avatarUrl: null }, '在吗')
  assert.deepEqual(sent[1], { text: '在吗', name: '这位观众' })
  await again.stop()
})

test('host speech uses the name saved in admin', async () => {
  const events = []
  let listener
  const room = createLiveRoom({
    hostName: () => 'Aster',
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async () => {},
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(config)
  await room.chat(player, '想听奇幻故事')
  listener({ type: 'speech.started', say: '欢迎', start: 1, end: 2 })
  const speech = events.find((event) => event.type === 'speech')
  assert.equal(speech.hostName, 'Aster')
  assert.equal(speech.replyTo.nickname, '甲')
  assert.equal(speech.replyTo.text, '想听奇幻故事')
  assert.equal(typeof speech.replyTo.id, 'string')
  assert.equal(speech.replyTo.id.length > 0, true)
  assert.equal(events.find((event) => event.from === 'character').nickname, 'Aster')
  assert.equal(room.getState().caption, '欢迎')
  assert.deepEqual(room.getState().replyTo, speech.replyTo)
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
  const chats = events.filter((event) => event.type === 'chat')
  assert.equal(chats.length, 1)
  assert.equal(chats[0].type, 'chat')
  assert.equal(chats[0].from, 'viewer')
  assert.equal(chats[0].playerId, 'p1')
  assert.equal(chats[0].nickname, '甲')
  assert.equal(chats[0].avatarUrl, null)
  assert.equal(chats[0].text, '没开播也能说')
  assert.equal(Number.isInteger(chats[0].sentAt), true)
  assert.equal(typeof chats[0].id, 'string')
  assert.equal(chats[0].id.length > 0, true)
})

test('only colored danmaku tiers are marked on public chat', async () => {
  const events = []
  const room = createLiveRoom({ openSession: async () => { throw new Error('unused') } })
  room.subscribe((event) => events.push(event))
  await room.chat(player, '蓝色', 'blue', 30)
  await room.chat(player, '普通', 'plain', 30)
  await room.chat(player, '乱写', 'gold', 30)
  const chats = events.filter((event) => event.type === 'chat')
  assert.equal(chats[0].tier, 'blue')
  assert.equal(chats[0].seconds, 30)
  assert.equal(chats[1].tier, undefined)
  assert.equal(chats[1].seconds, undefined)
  assert.equal(chats[2].tier, undefined)
})

test('colored danmaku keeps the tier price for ordering', async () => {
  const events = []
  const room = createLiveRoom({ openSession: async () => { throw new Error('unused') } })
  room.subscribe((event) => events.push(event))
  await room.chat(player, '贵的', 'red', 30, 100)
  await room.chat(player, '免费', 'blue', 0, 0)
  await room.chat(player, '乱价格', 'red', 30, -1)
  await room.chat(player, '普通', 'plain', 0, 100)
  const chats = events.filter((event) => event.type === 'chat')
  assert.equal(chats[0].price, 100)
  assert.equal(chats[1].price, 0)
  assert.equal(chats[2].price, undefined)
  assert.equal(chats[3].tier, undefined)
  assert.equal(chats[3].price, undefined)
})

test('colored danmaku keeps a two-decimal KK price', async () => {
  const events = []
  const room = createLiveRoom({ openSession: async () => { throw new Error('unused') } })
  room.subscribe((event) => events.push(event))
  await room.chat(player, '小数', 'blue', 30, 1.5)
  const chats = events.filter((event) => event.type === 'chat')
  assert.equal(chats[0].price, 1.5)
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

test('whepUrl is exposed publicly while admin-only details stay on the admin state', async () => {
  let listener
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      whepUrl: 'https://play.example/whep',
      ready: async () => {},
      userText: async () => {},
      command() {},
      sessionInfo: async () => ({ status: 'live', billedSeconds: 3, image: 'sofa', rtmp: null, minReplyLines: 2, maxReplyLines: 4 }),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.start(config)
  listener({ type: 'rtmp.status', index: 0, host: 'live.example', state: 'live' })
  listener({ type: 'session.warning', warning: 'stall', seconds: 2 })
  assert.equal(room.getState().whepUrl, 'https://play.example/whep')
  const admin = await room.adminState()
  assert.equal(admin.whepUrl, 'https://play.example/whep')
  assert.equal(admin.billedSeconds, 3)
  assert.equal(admin.image, 'sofa')
  assert.equal(admin.sessionStatus, 'live')
  assert.equal(admin.minReplyLines, 2)
  assert.equal(admin.maxReplyLines, 4)
  assert.equal(admin.warning, '画面停顿 2 秒')
  assert.equal(admin.rtmp[0].host, 'live.example')
})

test('incomplete config does not open a session', async () => {
  let opened = 0
  const room = createLiveRoom({ openSession: async () => { opened += 1 } })
  await assert.rejects(room.start({ ...config, apiKey: '' }), /请先在管理后台完成 Guhwoo 配置/)
  assert.equal(opened, 0)
})

test('stop during starting waits for the session and closes it', async () => {
  const gate = deferred()
  let closed = 0
  const room = createLiveRoom({
    openSession: async () => {
      await gate.promise
      return {
        sessionId: 'sess_start',
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: async () => { closed += 1 },
      }
    },
  })
  const starting = room.start(config)
  await Promise.resolve()
  const stopping = room.stop()
  gate.resolve()
  await starting.catch(() => {})
  await stopping
  assert.equal(closed, 1)
  assert.equal(room.getState().status, 'idle')
})

test('stop during starting marks closing before the session finishes opening', async () => {
  const gate = deferred()
  const events = []
  const room = createLiveRoom({
    openSession: async () => {
      await gate.promise
      return {
        sessionId: 'sess_start_close',
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: async () => {},
      }
    },
  })
  room.subscribe((event) => events.push(event))
  const starting = room.start(config)
  await Promise.resolve()
  assert.equal(room.getState().status, 'starting')
  const stopping = room.stop()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  assert.equal(events.some((event) => event.type === 'live.state' && event.status === 'closing'), true)
  gate.resolve()
  await starting.catch(() => {})
  await stopping
  assert.equal(events.some((event) => event.type === 'live.state' && event.status === 'live'), false)
  assert.equal(room.getState().status, 'idle')
})

test('stopping releases the session id and a failed close keeps it', async () => {
  const released = []
  let closes = 0
  const kept = createLiveRoom({
    wait: async () => {},
    onSessionReleased: (id) => released.push(id),
    openSession: async () => ({
      sessionId: 'sess_keep',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {
        closes += 1
        if (closes === 1) throw new Error('close failed')
      },
    }),
  })
  await kept.start(config)
  const stopping = kept.stop()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(kept.getState().status, 'closing')
  assert.deepEqual(released, [])
  await stopping
  assert.deepEqual(released, ['sess_keep'])

  const freed = createLiveRoom({
    onSessionReleased: (id) => released.push(id),
    openSession: async () => ({
      sessionId: 'sess_done',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  await freed.start(config)
  await freed.stop()
  assert.deepEqual(released, ['sess_keep', 'sess_done'])
})

test('a concurrent session limit is reported in Chinese', async () => {
  const room = createLiveRoom({
    openSession: async () => {
      throw Object.assign(new Error('your plan allows 1 concurrent session(s)'), { status: 429 })
    },
  })
  await assert.rejects(room.start(config), (error) => error.status === 429 && /并发/.test(error.message))
  assert.equal(room.getState().status, 'idle')
})

test('a missing renderer is reported in Chinese', async () => {
  const room = createLiveRoom({
    openSession: async () => {
      throw Object.assign(new Error('no free instance, please retry later'), { status: 503 })
    },
  })
  await assert.rejects(room.start(config), (error) => error.status === 503 && /空闲|稍后/.test(error.message))
  assert.equal(room.getState().status, 'idle')
})

test('starting a live clears previous public chat and the host caption', async () => {
  let listener
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async () => {},
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.chat(player, '上一场还在')
  await room.start(config)
  listener({ type: 'speech.started', say: '上一场回复', start: 1, end: 2 })
  assert.equal(room.getState().caption, '上一场回复')
  await room.stop()
  await room.chat(player, '停播后还在')
  await room.start(config)
  assert.deepEqual(room.getState().chats, [])
  assert.equal(room.getState().caption, '')
})

test('the reply caption hides after the host finishes answering that danmaku', async () => {
  const time = fakeTime()
  const events = []
  let listener
  const room = createLiveRoom({
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
    hostName: () => 'Aster',
    openSession: async () => ({
      sessionId: 'sess_1',
      ready: async () => {},
      userText: async () => {},
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(config)
  await room.chat(player, '笑一个')
  listener({ type: 'speech.started', say: '哈哈，好呀。', start: 0, end: 2 })
  assert.equal(room.getState().caption, '哈哈，好呀。')
  listener({ type: 'speech.started', say: 'Or am I the only one performing here tonight?', start: 2, end: 5 })
  await time.advance(2999)
  assert.equal(room.getState().caption, 'Or am I the only one performing here tonight?')
  listener({ type: 'segment.ended', status: 'completed' })
  await time.advance(599)
  assert.equal(room.getState().caption, 'Or am I the only one performing here tonight?')
  await time.advance(1)
  assert.equal(room.getState().caption, '')
  const lastSpeech = events.filter((event) => event.type === 'speech').at(-1)
  assert.equal(lastSpeech.say, '')
  assert.equal(lastSpeech.replyTo, null)
})

test('start records SDK stages while the session is still opening', async () => {
  const gate = deferred()
  const room = createLiveRoom({
    openSession: async (opened) => {
      opened.onProgress?.('正在上传形象')
      opened.onProgress?.('正在创建会话')
      await gate.promise
      opened.onEvent?.({ type: 'session.ready' })
      opened.onEvent?.({ type: 'rtmp.status', index: 0, host: 'live.example', state: 'live' })
      return {
        sessionId: 'sess_stage',
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: async () => {},
      }
    },
  })
  const starting = room.start(config)
  try {
    await Promise.resolve()
    await Promise.resolve()
    assert.equal(room.getState().status, 'starting')
    assert.equal(room.getState().playbackUrl, null)
    assert.equal((room.getState().stages || []).some((item) => item.text === '正在上传形象'), true)
    assert.equal((room.getState().stages || []).some((item) => item.text === '正在创建会话'), true)
    gate.resolve()
    await starting
    assert.equal(room.getState().status, 'live')
    assert.equal((room.getState().stages || []).some((item) => item.text === '真正在开播'), true)
    assert.equal((room.getState().stages || []).some((item) => /推流/.test(item.text) && /live/.test(item.text)), true)
  } finally {
    gate.resolve()
    await starting.catch(() => {})
  }
})

test('named face switch is sent after the reply ends', async () => {
  const commands = []
  let listener
  const room = createLiveRoom({
    dialoguePolicy: 'reading',
    openSession: async () => ({
      sessionId: 'sess_face',
      ready: async () => {},
      userText: async () => {},
      command: (message) => commands.push(message),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.start({
    ...config,
    faceRules: {
      autoSwitch: true,
      autoSwitchCooldown: 2,
      voiceSource: 'platform',
      faces: [
        { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
        { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '', maxRounds: '不限' },
      ],
    },
  })
  await room.chat(player, '请站起来')
  listener({ type: 'speech.started', say: '我站起来了', start: 0, end: 1 })
  listener({ type: 'segment.ended', status: 'completed' })
  assert.deepEqual(commands, [{ type: 'image', image: 'face2' }])
})

test('segment.ended only switches the face when completed; accepted only logs a stage', async () => {
  const commands = []
  let listener
  const room = createLiveRoom({
    dialoguePolicy: 'reading',
    openSession: async () => ({
      sessionId: 'sess_partial',
      ready: async () => {},
      userText: async () => {},
      command: (message) => commands.push(message),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.start({
    ...config,
    faceRules: {
      autoSwitch: true,
      autoSwitchCooldown: 2,
      voiceSource: 'platform',
      faces: [
        { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
        { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '', maxRounds: '不限' },
      ],
    },
  })
  await room.chat(player, '请站起来')
  listener({ type: 'speech.started', say: '我站起来了', start: 0, end: 1 })
  listener({ type: 'segment.accepted' })
  listener({ type: 'segment.ended', status: 'failed' })
  assert.deepEqual(commands, [])
  listener({ type: 'segment.ended', status: 'completed' })
  assert.deepEqual(commands, [{ type: 'image', image: 'face2' }])
})

test('stop marks closing before Guhwoo close finishes', async () => {
  const gate = deferred()
  const events = []
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_close',
      ready: async () => {},
      subscribe: () => () => {},
      close: () => gate.promise,
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(config)
  const stopping = room.stop()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  assert.equal(events.some((event) => event.type === 'live.state' && event.status === 'closing'), true)
  await assert.rejects(room.start(config), (error) => error.status === 409)
  gate.resolve()
  await stopping
  assert.equal(room.getState().status, 'idle')
})

test('failed Guhwoo close stays closing and retries until success', async () => {
  let closes = 0
  const waits = []
  const released = []
  let releaseRetry
  const room = createLiveRoom({
    wait: (ms) => {
      waits.push(ms)
      return new Promise((resolve) => { releaseRetry = resolve })
    },
    onSessionReleased: (id) => released.push(id),
    openSession: async () => ({
      sessionId: 'sess_retry',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {
        closes += 1
        if (closes < 3) throw new Error('close failed')
      },
    }),
  })
  await room.start(config)
  const stopping = room.stop()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  assert.deepEqual(released, [])
  releaseRetry()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  releaseRetry()
  await stopping
  assert.equal(closes, 3)
  assert.deepEqual(waits, [1000, 2000])
  assert.deepEqual(released, ['sess_retry'])
  assert.equal(room.getState().status, 'idle')
})

test('session.closed during stop does not return to idle before Guhwoo close finishes', async () => {
  const gate = deferred()
  let listener = () => {}
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_event',
      ready: async () => {},
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {
        listener({ type: 'session.closed', reason: 'closed' })
        await gate.promise
      },
    }),
  })
  await room.start(config)
  const stopping = room.stop()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  gate.resolve()
  await stopping
  assert.equal(room.getState().status, 'idle')
})

test('a second stop waits for the closing already in progress', async () => {
  const gate = deferred()
  let closes = 0
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_twice',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {
        closes += 1
        await gate.promise
      },
    }),
  })
  await room.start(config)
  const first = room.stop()
  await Promise.resolve()
  const second = room.stop()
  gate.resolve()
  await Promise.all([first, second])
  assert.equal(closes, 1)
  assert.equal(room.getState().status, 'idle')
})

test('the next ordinary reply keeps its danmaku after the previous caption hides', async () => {
  const events = []
  const sent = []
  const time = fakeTime()
  let listener
  const room = createLiveRoom({
    dialoguePolicy: 'reading',
    now: time.now,
    schedule: time.schedule,
    cancel: time.cancel,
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
  await room.chat(player, '第一句')
  await room.chat(player, '第二句')
  assert.deepEqual(sent, ['第一句'])
  listener({ type: 'speech.started', say: '先回第一句', start: 0, end: 2 })
  await time.advance(2000)
  assert.deepEqual(sent, ['第一句', '第二句'])
  listener({ type: 'speech.started', say: '再回第二句', start: 2, end: 4 })
  const second = events.filter((event) => event.type === 'speech' && event.say === '再回第二句').at(-1)
  assert.equal(second.replyTo?.text, '第二句')
})
