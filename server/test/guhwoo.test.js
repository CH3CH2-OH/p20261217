import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuhwooGateway, normalizeVoices, reconnectDelays } from '../src/guhwoo.js'

test('normalizeVoices reads id and name from the documented list', () => {
  assert.deepEqual(normalizeVoices({ voices: [{ id: 'warm_zh_1', name: '温柔' }] }), [{ id: 'warm_zh_1', name: '温柔' }])
})

test('reconnect delays stop after three attempts', () => {
  assert.deepEqual(reconnectDelays, [1000, 2000, 4000])
})

test('ready failure deletes the session', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url])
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
  assert.deepEqual(calls[1], ['DELETE', 'https://api.guhwoo.com/v1/live/sessions/sess_1'])
})

function savedConfig() {
  return { apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: '16:9' }
}
function json(status, body) {
  return { status, ok: status < 400, json: async () => body, text: async () => JSON.stringify(body) }
}
