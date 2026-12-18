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
    language: 'en',
    persona: '',
    maxDurationSeconds: 1800,
    idleTimeoutSeconds: 300,
    idlePrompt: '她看向镜头',
    startImage: 'sofa',
    scenes: [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '沙发' }],
    extraRtmpUrls: ['rtmps://live.example.com/app/key'],
  })
  assert.equal(handle.sessionId, 'sess_2')
  const body = JSON.parse(calls.find((call) => call[0] === 'POST' && String(call[1]).endsWith('/v1/live/sessions'))[2])
  assert.equal(body.brain, 'none')
  assert.equal(body.language, 'en')
  assert.equal(body.max_duration_seconds, 1800)
  assert.equal(body.idle_timeout_seconds, 300)
  assert.equal(body.start_image, 'sofa')
  assert.equal(body.images.sofa.description, '沙发')
  assert.deepEqual(body.rtmp_urls, ['rtmp://203.0.113.10:1935/live/abc', 'rtmps://live.example.com/app/key'])
  assert.equal('persona' in body.character, false)
  assert.deepEqual(sent, [{ type: 'idle', prompt: '她看向镜头' }])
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

function savedConfig() {
  return { apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: '16:9', rtmpUrl: 'rtmp://203.0.113.10:1935/live/abc' }
}
function json(status, body) {
  return { status, ok: status < 400, json: async () => body, text: async () => JSON.stringify(body) }
}
