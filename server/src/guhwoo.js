import { randomUUID } from 'node:crypto'

export const reconnectDelays = [1000, 2000, 4000]

export function normalizeVoices(payload) {
  const list = Array.isArray(payload) ? payload : payload?.voices || payload?.data || []
  return list.map((item) => ({ id: item.id, name: item.name || item.description || item.id }))
}

function fail(status, message) {
  return Object.assign(new Error(message), { status })
}

function sessionGender(value) {
  if (value === '男' || value === 'male') return 'male'
  if (value === '女' || value === 'female') return 'female'
  return ''
}

function transientNetworkError(error) {
  const code = String(error?.cause?.code || error?.code || '')
  return error?.message === 'fetch failed' || ['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_SOCKET'].includes(code)
}

function networkFailure(url, apiBase) {
  if (String(url).startsWith(apiBase)) return fail(502, '连接 Guhwoo 失败，请重试')
  return fail(502, '形象图片下载失败，请重试')
}

export function createGuhwooGateway({ fetch, connectSocket, apiBase = 'https://api.guhwoo.com', wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), timeoutMs = 45000, waitForCapacityMs = 60000 }) {
  async function timedFetch(url, options = {}) {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        return await fetch(url, { ...options, signal: controller.signal })
      } catch (error) {
        if (error?.name === 'AbortError') throw fail(504, 'Guhwoo 请求超时')
        if (!transientNetworkError(error)) throw error
        if (attempt === 2) throw networkFailure(url, apiBase)
        await wait(1000 * (attempt + 1))
      } finally {
        clearTimeout(timer)
      }
    }
    throw networkFailure(url, apiBase)
  }

  function retryDelay(error, attempt) {
    if (Number.isFinite(error.retryAfterMs) && error.retryAfterMs > 0) return error.retryAfterMs
    return 1000 * (attempt + 1)
  }

  async function request(apiKey, method, pathname, body) {
    const response = await timedFetch(apiBase + pathname, {
      method,
      headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    })
    const payload = await response.json().catch(() => ({}))
    if (!response.ok) {
      const error = fail(response.status, payload.error?.message || response.statusText)
      const retryAfter = Number(response.headers?.get?.('retry-after'))
      if (Number.isFinite(retryAfter) && retryAfter > 0) error.retryAfterMs = retryAfter * 1000
      throw error
    }
    return payload
  }

  async function requestRetry(apiKey, method, pathname, body) {
    let waited = 0
    let lastError
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await request(apiKey, method, pathname, body)
      } catch (error) {
        lastError = error
        if (error.status !== 503) throw error
        const delay = retryDelay(error, attempt)
        if (waited + delay > waitForCapacityMs) throw error
        waited += delay
        await wait(delay)
      }
    }
    throw lastError
  }

  function inlineImage(image) {
    const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(image || ''))
    if (!match) return null
    return { type: match[1], body: Buffer.from(match[2].replace(/\s/g, ''), 'base64') }
  }

  async function uploadImage(apiKey, image) {
    const inline = inlineImage(image)
    let type = ''
    let body = null
    if (inline) {
      type = inline.type
      body = inline.body
    } else if (String(image || '').startsWith('https://')) {
      const downloaded = await timedFetch(image)
      if (!downloaded.ok) throw fail(400, '形象图片下载失败')
      type = String(downloaded.headers.get('content-type') || 'image/jpeg').split(';')[0]
      body = Buffer.from(await downloaded.arrayBuffer())
    } else {
      return image
    }
    let uploaded
    let payload = {}
    let waited = 0
    for (let attempt = 0; ; attempt += 1) {
      uploaded = await timedFetch(`${apiBase}/v1/live/assets`, {
        method: 'POST',
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': type },
        body,
      })
      payload = await uploaded.json().catch(() => ({}))
      if (uploaded.ok || uploaded.status !== 503) break
      const retryAfter = Number(uploaded.headers?.get?.('retry-after'))
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * (attempt + 1)
      if (waited + delay > waitForCapacityMs) break
      waited += delay
      await wait(delay)
    }
    if (!uploaded.ok) throw fail(uploaded.status, payload.error?.message || '形象图片上传失败')
    const assetId = payload.asset_id || payload.id || payload.data?.asset_id
    if (!assetId) throw fail(502, 'Guhwoo 没有返回形象编号')
    return assetId
  }

  return {
    voices(apiKey) {
      return request(apiKey, 'GET', '/v1/live/voices').then(normalizeVoices)
    },
    async closeSession(apiKey, sessionId) {
      if (!apiKey || !sessionId) return false
      try {
        await request(apiKey, 'DELETE', `/v1/live/sessions/${sessionId}`)
        return true
      } catch (error) {
        return error.status === 404 || error.status === 410
      }
    },
    async openSession(config) {
      const progress = (text) => config.onProgress?.(text)
      const clientVoice = config.voiceSource === 'client'
      progress('正在上传形象')
      const image = await uploadImage(config.apiKey, config.image)
      const images = {}
      if (!clientVoice) {
        if ((config.scenes || []).length) progress('正在上传差分形象')
        for (const scene of config.scenes || []) {
          images[scene.id] = { image: await uploadImage(config.apiKey, scene.image), description: scene.description }
        }
      }
      const gender = sessionGender(config.gender)
      const body = {
        model: 'guhwoo-live',
        character: {
          image,
          description: config.description,
          voice: config.voice,
          ...(gender ? { gender } : {}),
          ...(config.persona ? { persona: config.persona } : {}),
        },
        brain: clientVoice ? 'none' : (config.brain || 'hosted'),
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
      if (config.minReplyLines != null && config.maxReplyLines != null) {
        body.min_reply_lines = config.minReplyLines
        body.max_reply_lines = config.maxReplyLines
      }
      progress('正在创建会话')
      const created = await requestRetry(config.apiKey, 'POST', '/v1/live/sessions', body)
      const sessionId = created.session_id
      progress('已创建会话，等待开播')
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
        config.onEvent?.(event)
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
        const opening = String(config.openingVoice || '').trim()
        if (opening) socket.send(JSON.stringify({ type: 'segment', id: 'opening', say: opening }))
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
            status: payload.status || null,
            billedSeconds: payload.billed_seconds ?? null,
            image: payload.image || payload.current_image || null,
            rtmp: Array.isArray(payload.rtmp) ? payload.rtmp : null,
            minReplyLines: payload.min_reply_lines ?? null,
            maxReplyLines: payload.max_reply_lines ?? null,
          }
        },
        ready: async () => {},
        userText(text, name, id) {
          const messageId = String(id || '').trim() || randomUUID()
          socket.send(JSON.stringify({ type: 'user_text', id: messageId, text, name }))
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
