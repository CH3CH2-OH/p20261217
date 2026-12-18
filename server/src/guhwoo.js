export const reconnectDelays = [1000, 2000, 4000]

export function normalizeVoices(payload) {
  const list = Array.isArray(payload) ? payload : payload?.voices || payload?.data || []
  return list.map((item) => ({ id: item.id, name: item.name || item.description || item.id }))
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

  async function uploadImage(apiKey, image) {
    if (!String(image || '').startsWith('https://')) return image
    const downloaded = await fetch(image)
    if (!downloaded.ok) throw fail(400, '形象图片下载失败')
    const type = String(downloaded.headers.get('content-type') || 'image/jpeg').split(';')[0]
    const uploaded = await fetch(`${apiBase}/v1/live/assets`, {
      method: 'POST',
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': type },
      body: Buffer.from(await downloaded.arrayBuffer()),
    })
    const payload = await uploaded.json().catch(() => ({}))
    if (!uploaded.ok) throw fail(uploaded.status, payload.error?.message || '形象图片上传失败')
    const assetId = payload.asset_id || payload.id || payload.data?.asset_id
    if (!assetId) throw fail(502, 'Guhwoo 没有返回形象编号')
    return assetId
  }

  return {
    voices(apiKey) {
      return request(apiKey, 'GET', '/v1/live/voices').then(normalizeVoices)
    },
    async openSession(config) {
      const clientVoice = config.voiceSource === 'client'
      const image = await uploadImage(config.apiKey, config.image)
      const images = {}
      if (!clientVoice) {
        for (const scene of config.scenes || []) {
          images[scene.id] = { image: await uploadImage(config.apiKey, scene.image), description: scene.description }
        }
      }
      const body = {
        model: 'guhwoo-live',
        character: {
          image,
          description: config.description,
          voice: config.voice,
          ...(config.persona ? { persona: config.persona } : {}),
        },
        brain: clientVoice ? 'none' : (config.brain || 'hosted'),
        language: config.language || 'zh',
        aspect_ratio: config.aspectRatio,
      }
      if (!clientVoice) {
        body.rtmp_urls = [config.rtmpUrl, ...(config.extraRtmpUrls || [])].filter(Boolean).slice(0, 5)
        if (Object.keys(images).length) body.images = images
        if (config.startImage) body.start_image = config.startImage
      } else {
        body.voice_source = 'client'
      }
      if (config.maxDurationSeconds) body.max_duration_seconds = config.maxDurationSeconds
      if (config.idleTimeoutSeconds) body.idle_timeout_seconds = config.idleTimeoutSeconds
      const created = await request(config.apiKey, 'POST', '/v1/live/sessions', body)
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
        const idle = config.idleActions?.length ? config.idleActions : config.idlePrompt
        if (idle) socket.send(JSON.stringify({ type: 'idle', prompt: idle }))
      } catch (error) {
        clearTimeout(timer)
        socket.close()
        await request(config.apiKey, 'DELETE', `/v1/live/sessions/${sessionId}`).catch(() => {})
        throw error
      }
      return {
        sessionId,
        whepUrl: created.stream?.whep_url || null,
        async sessionInfo() {
          const payload = await request(config.apiKey, 'GET', `/v1/live/sessions/${sessionId}`)
          return {
            billedSeconds: payload.billed_seconds ?? null,
            image: payload.image || payload.current_image || null,
            rtmp: Array.isArray(payload.rtmp) ? payload.rtmp : null,
          }
        },
        ready: async () => {},
        userText(text, name) {
          socket.send(JSON.stringify({ type: 'user_text', text, name }))
        },
        command(message) {
          socket.send(JSON.stringify(message))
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
