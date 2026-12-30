import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuhwooGateway, normalizeVoices, reconnectDelays } from '../src/guhwoo.js'

test('normalizeVoices reads id and name from the documented list', () => {
  assert.deepEqual(normalizeVoices({ voices: [{ id: 'warm_zh_1', name: '温柔' }] }), [{ id: 'warm_zh_1', name: '温柔' }])
  assert.deepEqual(normalizeVoices({ data: [{ id: 'warm_en_1', description: 'a warm voice' }] }), [{ id: 'warm_en_1', name: 'a warm voice' }])
})

test('reconnect delays stop after three attempts', () => {
  assert.deepEqual(reconnectDelays, [1000, 2000, 4000])
})

test('ready failure deletes the session', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url, options.body])
      if (url === 'https://example.com/a.png') {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_test' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_1', control_url: 'wss://api.guhwoo.com/control', stream: { whep_url: 'https://play/whep' } })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send() {},
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.closed', reason: 'server_error' })) },
      onClose() {},
    }),
  })
  await assert.rejects(gateway.openSession(savedConfig()), /server_error/)
  assert.equal(JSON.parse(calls[2][2]).character.image, 'asset_test')
  assert.equal(JSON.parse(calls[2][2]).rtmp_urls[0], 'rtmp://203.0.113.10:1935/live/abc')
  assert.deepEqual(calls[3].slice(0, 2), ['DELETE', 'https://api.guhwoo.com/v1/live/sessions/sess_1'])
})

test('session create carries the admin settings and sends the idle action after ready', async () => {
  const sent = []
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url, options.body])
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: `asset_${calls.length}` })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_2', control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send(text) { sent.push(JSON.parse(text)) },
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) },
      onClose() {},
    }),
  })
  const handle = await gateway.openSession({
    ...savedConfig(),
    brain: 'none',
    persona: '',
    maxDurationSeconds: 1800,
    idleTimeoutSeconds: 300,
    idlePrompt: '她看向镜头',
    startImage: 'sofa',
    scenes: [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '沙发' }],
    extraRtmpUrls: ['rtmps://live.example.com/app/key'],
    minReplyLines: 2,
    maxReplyLines: 4,
  })
  assert.equal(handle.sessionId, 'sess_2')
  const body = JSON.parse(calls.find((call) => call[0] === 'POST' && String(call[1]).endsWith('/v1/live/sessions'))[2])
  assert.equal(body.brain, 'none')
  assert.equal('language' in body, false)
  assert.equal(body.max_duration_seconds, 1800)
  assert.equal(body.idle_timeout_seconds, 300)
  assert.equal(body.min_reply_lines, 2)
  assert.equal(body.max_reply_lines, 4)
  assert.equal(body.start_image, 'sofa')
  assert.equal(body.images.sofa.description, '沙发')
  assert.deepEqual(body.rtmp_urls, ['rtmp://203.0.113.10:1935/live/abc', 'rtmps://live.example.com/app/key'])
  assert.equal('persona' in body.character, false)
  assert.deepEqual(sent, [{ type: 'idle', prompt: '她看向镜头' }])
})

test('sessionInfo reads status, reply range and billed seconds', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url])
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_1' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') return json(201, { session_id: 'sess_q', control_url: 'wss://api.guhwoo.com/control' })
      if (url.includes('/v1/live/sessions/sess_q')) {
        return json(200, { status: 'live', billed_seconds: 120, min_reply_lines: 2, max_reply_lines: 4, image: 'character', rtmp: [{ index: 0, host: 'live.example', state: 'live' }] })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) }, onClose() {} }),
  })
  const handle = await gateway.openSession(savedConfig())
  const info = await handle.sessionInfo()
  assert.equal(info.status, 'live')
  assert.equal(info.billedSeconds, 120)
  assert.equal(info.minReplyLines, 2)
  assert.equal(info.maxReplyLines, 4)
  assert.equal(info.rtmp[0].state, 'live')
})

test('session ready speaks the saved opening line', async () => {
  const sent = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_open' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_open', control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send(text) { sent.push(JSON.parse(text)) },
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) },
      onClose() {},
    }),
  })
  await gateway.openSession({ ...savedConfig(), openingVoice: '坐吧。今晚想聊些什么？' })
  assert.deepEqual(sent, [{ type: 'segment', id: 'opening', say: '坐吧。今晚想聊些什么？' }])
})

test('user_text carries the unique message id and generates one when missing', async () => {
  const sent = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url) => {
      if (url === 'https://example.com/a.png') {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets')) return json(200, { asset_id: 'asset_u' })
      if (url.endsWith('/v1/live/sessions')) return json(201, { session_id: 'sess_u', control_url: 'wss://api.guhwoo.com/control' })
      return json(200, {})
    },
    connectSocket: () => ({
      send(text) { sent.push(JSON.parse(text)) },
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) },
      onClose() {},
    }),
  })
  const handle = await gateway.openSession(savedConfig())
  handle.userText('你好', '甲', 'msg-001')
  handle.userText('再聊一句', '乙')
  assert.equal(sent[0].type, 'user_text')
  assert.equal(sent[0].id, 'msg-001')
  assert.equal(sent[0].text, '你好')
  assert.equal(sent[0].name, '甲')
  assert.equal(typeof sent[1].id, 'string')
  assert.notEqual(sent[1].id, '')
  assert.notEqual(sent[1].id, sent[0].id)
})

test('session create sends male or female gender to Guhwoo', async () => {
  const bodies = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_gender' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        bodies.push(JSON.parse(options.body))
        return json(201, { session_id: `sess_${bodies.length}`, control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) }, onClose() {} }),
  })
  await gateway.openSession({ ...savedConfig(), gender: '男' })
  await gateway.openSession({ ...savedConfig(), gender: '女' })
  assert.equal(bodies[0].character.gender, 'male')
  assert.equal(bodies[1].character.gender, 'female')
})

test('client voice does not ask Guhwoo to push RTMP', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url, options.body])
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_voice' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_voice', control_url: 'wss://api.guhwoo.com/control', stream: { whep_url: 'https://play.example/whep' } })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) }, onClose() {} }),
  })
  const handle = await gateway.openSession({ ...savedConfig(), voiceSource: 'client', scenes: [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '沙发' }] })
  const body = JSON.parse(calls.find((call) => String(call[1]).endsWith('/v1/live/sessions'))[2])
  assert.equal(body.voice_source, 'client')
  assert.equal(body.brain, 'none')
  assert.equal(body.rtmp_urls, undefined)
  assert.equal(body.images, undefined)
  assert.equal(handle.whepUrl, 'https://play.example/whep')
})

test('face images are uploaded and sent as session scenes', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url, options.headers?.['content-type'], options.body])
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') {
        return json(200, { asset_id: options.headers['content-type'] === 'image/png' ? 'asset_room' : 'asset_kitchen' })
      }
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_faces', control_url: 'wss://api.guhwoo.com/control', stream: { whep_url: 'https://play.example/whep' } })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) }, onClose() {} }),
  })
  await gateway.openSession({
    ...savedConfig(),
    startImage: 'face2',
    scenes: [
      { id: 'face1', image: 'data:image/png;base64,YQ==', description: '卧室' },
      { id: 'face2', image: 'https://example.com/kitchen.jpg', description: '厨房' },
    ],
  })
  const body = JSON.parse(calls.find((call) => String(call[1]).endsWith('/v1/live/sessions'))[3])
  assert.equal(body.images.face1.image, 'asset_room')
  assert.equal(body.images.face1.description, '卧室')
  assert.equal(body.images.face2.image, 'asset_kitchen')
  assert.equal(body.start_image, 'face2')
  const uploads = calls.filter((call) => String(call[1]).endsWith('/v1/live/assets'))
  const pngUpload = uploads.find((call) => call[2] === 'image/png')
  assert.equal(Buffer.from(pngUpload[3]).toString(), 'a')
})

test('session create retries when Guhwoo has no free renderer', async () => {
  let creates = 0
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_test' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        creates += 1
        if (creates === 1) return json(503, { error: { message: 'no free instance, please retry later' } })
        return json(201, { session_id: 'sess_retry', control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send() {},
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) },
      onClose() {},
    }),
    wait: async () => {},
  })
  const handle = await gateway.openSession(savedConfig())
  assert.equal(handle.sessionId, 'sess_retry')
  assert.equal(creates, 2)
})

test('session create waits for Guhwoo Retry-After before trying again', async () => {
  const waits = []
  let creates = 0
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_test' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        creates += 1
        if (creates === 1) return json(503, { error: { message: 'no free instance, please retry later' } }, { 'retry-after': '10' })
        return json(201, { session_id: 'sess_wait', control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send() {},
      close() {},
      onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) },
      onClose() {},
    }),
    wait: async (ms) => { waits.push(ms) },
  })
  const handle = await gateway.openSession(savedConfig())
  assert.equal(handle.sessionId, 'sess_wait')
  assert.deepEqual(waits, [10000])
})

test('a hung Guhwoo upload fails instead of leaving start stuck', async () => {
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    timeoutMs: 20,
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') {
        return new Promise((_, reject) => {
          options.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })))
        })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage() {}, onClose() {} }),
  })
  await assert.rejects(gateway.openSession(savedConfig()), /超时/)
})

test('openSession reports upload, create, and SDK events before ready', async () => {
  const stages = []
  const events = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_stage' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_stage', control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({
      send() {},
      close() {},
      onMessage(fn) {
        fn(JSON.stringify({ type: 'rtmp.status', index: 0, host: 'live.example', state: 'connecting' }))
        fn(JSON.stringify({ type: 'session.ready' }))
      },
      onClose() {},
    }),
  })
  await gateway.openSession({
    ...savedConfig(),
    onProgress: (text) => stages.push(text),
    onEvent: (event) => events.push(event),
  })
  assert.equal(stages.some((text) => /上传/.test(text)), true)
  assert.equal(stages.some((text) => /创建会话|等待开播/.test(text)), true)
  assert.equal(events.some((event) => event.type === 'rtmp.status' && event.state === 'connecting'), true)
  assert.equal(events.some((event) => event.type === 'session.ready'), true)
})

test('closeSession deletes a leftover Guhwoo session', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url])
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage() {}, onClose() {} }),
  })
  assert.equal(await gateway.closeSession('gw_live_secret', 'sess_left'), true)
  assert.deepEqual(calls, [['DELETE', 'https://api.guhwoo.com/v1/live/sessions/sess_left']])
})

test('openSession retries a transient image download failure', async () => {
  let downloads = 0
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    wait: async () => {},
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        downloads += 1
        if (downloads === 1) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } })
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') return json(200, { asset_id: 'asset_retry' })
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_retry_net', control_url: 'wss://api.guhwoo.com/control' })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) }, onClose() {} }),
  })
  const handle = await gateway.openSession(savedConfig())
  assert.equal(handle.sessionId, 'sess_retry_net')
  assert.equal(downloads, 2)
})

test('openSession reports a Chinese error after Guhwoo upload keeps timing out', async () => {
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    wait: async () => {},
    fetch: async (url, options = {}) => {
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/png' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') {
        throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ETIMEDOUT' } })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage() {}, onClose() {} }),
  })
  await assert.rejects(gateway.openSession(savedConfig()), (error) => error.status === 502 && error.message === '连接 Guhwoo 失败，请重试')
})

test('closeSession treats a missing session as already closed and keeps a failed close', async () => {
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url) => {
      if (String(url).endsWith('/sess_gone')) return json(404, { error: { message: 'not found' } })
      return json(500, { error: { message: 'busy' } })
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage() {}, onClose() {} }),
  })
  assert.equal(await gateway.closeSession('gw_live_secret', 'sess_gone'), true)
  assert.equal(await gateway.closeSession('gw_live_secret', 'sess_busy'), false)
})

function savedConfig() {
  return { apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: '16:9', rtmpUrl: 'rtmp://203.0.113.10:1935/live/abc' }
}
function json(status, body, headers = {}) {
  return {
    status,
    ok: status < 400,
    headers: { get: (name) => headers[name] || headers[String(name).toLowerCase()] || null },
    json: async () => body,
    text: async () => JSON.stringify(body),
  }
}
