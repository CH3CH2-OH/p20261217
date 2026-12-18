import { createDialoguePolicy } from './dialoguePolicy.js'
import { buildLiveControl } from './liveControl.js'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value].length
}

function configured(config) {
  const personaOk = config?.brain === 'none' || config?.persona
  return Boolean(config?.apiKey && config.image && config.description && config.voice && personaOk && config.ingestHost && config.streamKey)
}

function emptyMonitor() {
  return { whepUrl: null, rtmp: [], warning: null, billedSeconds: null, image: null }
}

export function createLiveRoom({ openSession, now = () => Date.now(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), dialoguePolicy = 'latest', hostName = () => '' }) {
  function characterName() {
    const name = String(hostName() || '').trim()
    return name || '主播'
  }
  const listeners = new Set()
  let status = 'idle'
  let sessionId = null
  let handle = null
  let monitor = emptyMonitor()
  let replying = null
  const dialogue = createDialoguePolicy(dialoguePolicy, {
    now,
    schedule,
    cancel,
    deliver(line) {
      if (status !== 'live' || !handle) return
      replying = { nickname: String(line.nickname || '').trim() || '观众', text: String(line.text || '') }
      return handle.userText(line.text, line.nickname)
    },
  })

  function emit(event) {
    for (const listener of listeners) listener(event)
  }
  function emitState() {
    emit({ type: 'live.state', ...publicState() })
  }
  function publicState() {
    return { status, sessionId, playbackUrl: status === 'live' ? '/media/live.flv' : null }
  }
  function reset() {
    status = 'idle'
    sessionId = null
    handle = null
    monitor = emptyMonitor()
    replying = null
    dialogue.reset()
    emitState()
  }
  function remember(event) {
    if (event.type === 'rtmp.status') {
      const item = { index: event.index, host: event.host, state: event.state, error: event.error || null }
      monitor.rtmp = monitor.rtmp.filter((entry) => entry.index !== item.index).concat(item)
    } else if (event.type === 'image.changed') {
      monitor.image = event.image || null
    } else if (event.type === 'session.warning') {
      monitor.warning = event.warning === 'stall'
        ? `画面停顿 ${event.seconds || 0} 秒`
        : event.warning === 'expiring' ? '约 60 秒后结束' : String(event.warning || '')
    }
  }

  return {
    getState: publicState,
    async adminState() {
      if (status === 'live' && handle?.sessionInfo) {
        const info = await handle.sessionInfo().catch(() => null)
        if (info) {
          if (info.billedSeconds != null) monitor.billedSeconds = info.billedSeconds
          if (info.image) monitor.image = info.image
          if (Array.isArray(info.rtmp)) {
            monitor.rtmp = info.rtmp.map((item) => ({ index: item.index, host: item.host, state: item.state, error: item.error || null }))
          }
        }
      }
      return { ...publicState(), whepUrl: monitor.whepUrl, rtmp: monitor.rtmp, warning: monitor.warning, billedSeconds: monitor.billedSeconds, image: monitor.image }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async start(config) {
      if (!configured(config)) throw httpError(400, '请先在管理后台完成 Guhwoo 配置')
      if (status !== 'idle') throw httpError(409, '已有一场直播')
      status = 'starting'
      emitState()
      try {
        handle = await openSession(config)
        sessionId = handle.sessionId
        monitor.whepUrl = handle.whepUrl || null
        handle.subscribe((event) => {
          remember(event)
          if (event.type === 'speech.started') {
            emit({ type: 'speech', say: event.say, start: event.start, end: event.end, hostName: characterName(), replyTo: replying })
            emit({ type: 'chat', from: 'character', playerId: null, nickname: characterName(), avatarUrl: '', text: event.say })
            dialogue.spoken(event)
          } else if (event.type === 'session.warning' && event.warning === 'expiring') {
            emit({ type: 'session.warning', warning: 'expiring' })
          } else if (event.type === 'session.closed') {
            const reason = event.reason
            reset()
            emit({ type: 'session.closed', reason })
          }
        })
        await handle.ready()
        status = 'live'
        emitState()
        return publicState()
      } catch (error) {
        if (handle) await handle.close().catch(() => {})
        reset()
        if (error.status === 402 || error.status === 429 || error.status === 503) throw error
        throw httpError(502, error.message || '直播启动失败')
      }
    },
    async stop() {
      if (status === 'idle') throw httpError(409, '当前没有直播')
      status = 'closing'
      emitState()
      try {
        await handle.close()
        reset()
        return { status: 'idle' }
      } catch {
        reset()
        throw httpError(502, '直播已在本地结束，但 Guhwoo 会话关闭失败')
      }
    },
    async chat(player, text, tier = '', seconds = 0, price = null) {
      const value = text.trim()
      if (!value) throw httpError(400, '评论不能为空')
      if (points(value) > 200) throw httpError(400, '评论不能超过 200 字')
      const tone = ['blue', 'green', 'yellow', 'red'].includes(tier) ? tier : ''
      const duration = Number.isInteger(seconds) && seconds > 0 && seconds <= 86400 ? seconds : 0
      const amount = Number.isInteger(price) && price >= 0 ? price : null
      emit({
        type: 'chat',
        from: 'viewer',
        playerId: player.playerId,
        nickname: player.nickname,
        avatarUrl: player.avatarUrl,
        text: value,
        ...(tone ? { tier: tone, ...(amount !== null ? { price: amount } : {}), ...(duration ? { seconds: duration } : {}) } : {}),
      })
      if (status === 'live' && handle) await dialogue.offer({ text: value, nickname: player.nickname })
    },
    control(input) {
      if (status !== 'live' || !handle) throw httpError(409, '当前没有直播')
      const message = buildLiveControl(input)
      handle.command(message)
      return { ok: true }
    },
  }
}
