export const reconnectDelays = [1000, 2000, 4000]

export function normalizeVoices(payload) {
  const list = Array.isArray(payload) ? payload : payload?.voices || []
  return list.map((item) => ({ id: item.id, name: item.name || item.id }))
}

function fail(status, message) {
  return Object.assign(new Error(message), { status })
}

export function createGuhwooGateway({ fetch, connectSocket, apiBase = 'https://api.guhwoo.com' }) {
  async function request(apiKey, method, pathname, body) {
    const response = await fetch(apiBase + pathname, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) throw fail(response.status, payload.error?.message || response.statusText)
    return payload
  }

  return {
    voices(apiKey) {
      return request(apiKey, 'GET', '/v1/live/voices').then(normalizeVoices)
    },
    async openSession(config) {
      const created = await request(config.apiKey, 'POST', '/v1/live/sessions', {
        model: 'guhwoo-live',
        character: {
          image: config.image,
          description: config.description,
          voice: config.voice,
          persona: config.persona,
        },
        brain: 'hosted',
        language: 'zh',
        aspect_ratio: config.aspectRatio,
      })
      const sessionId = created.session_id
      const socket = connectSocket(created.control_url)
      const listeners = new Set()
      let settled = false
      let ready
      let readyError
      const readyPromise = new Promise((resolve, reject) => { ready = resolve; readyError = reject })
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        readyError(fail(502, '等待开播超时'))
      }, 30_000)
      socket.onMessage((raw) => {
        const event = JSON.parse(raw)
        if (event.type === 'session.ready' && !settled) {
          settled = true
          clearTimeout(timer)
          ready()
        }
        if (event.type === 'session.closed' && !settled) {
          settled = true
          clearTimeout(timer)
          readyError(fail(502, event.reason || 'session.closed'))
        }
        for (const listener of listeners) listener(event)
      })
      try {
        await readyPromise
      } catch (error) {
        clearTimeout(timer)
        socket.close()
        await request(config.apiKey, 'DELETE', `/v1/live/sessions/${sessionId}`).catch(() => {})
        throw error
      }
      return {
        sessionId,
        whepUrl: created.stream?.whep_url || null,
        ready: async () => {},
        userText(text, name) {
          socket.send(JSON.stringify({ type: 'user_text', text, name }))
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
        async close() {
          clearTimeout(timer)
          socket.close()
          await request(config.apiKey, 'DELETE', `/v1/live/sessions/${sessionId}`)
        },
      }
    },
  }
}
