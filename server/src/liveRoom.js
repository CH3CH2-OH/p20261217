import { randomUUID } from 'node:crypto'
import { createDialoguePolicy, speechHoldMs } from './dialoguePolicy.js'
import { createFaceDirector } from './faceSwitch.js'
import { buildLiveControl } from './liveControl.js'
import { kkAmount } from './kkAmount.js'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value].length
}

function speakableNickname(name) {
  const value = String(name || '').trim()
  if (!value) return '这位观众'
  if ([...value].length > 16) return '这位观众'
  if (!/[\p{L}\p{N}]/u.test(value)) return '这位观众'
  if (/https?:|www\.|\d{7,}/i.test(value)) return '这位观众'
  return value
}

function ordinaryChat(message) {
  return message?.from !== 'character' && !['blue', 'green', 'yellow', 'red'].includes(message?.tier)
}

function configured(config) {
  const personaOk = config?.brain === 'none' || config?.persona
  return Boolean(config?.apiKey && config.image && config.description && config.voice && personaOk && config.ingestHost && config.streamKey)
}

function emptyMonitor() {
  return { whepUrl: null, rtmp: [], warning: null, billedSeconds: null, image: null, sessionStatus: null, minReplyLines: null, maxReplyLines: null }
}

export function createLiveRoom({ openSession, now = () => Date.now(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), wait = (ms) => new Promise((resolve) => schedule(resolve, ms)), dialoguePolicy = 'latest', hostName = () => '', onRead = async () => {}, onReturn = () => {}, onSettled = null, playbackPath = '/media/live.flv', onSession = () => {}, onSessionReleased = () => {}, faceRules = () => null }) {
  function characterName() {
    const name = String(hostName() || '').trim()
    return name || '主播'
  }
  const listeners = new Set()
  let status = 'idle'
  let sessionId = null
  let handle = null
  let starting = null
  let stopping = null
  const closeRetryDelays = [1000, 2000, 4000]
  let monitor = emptyMonitor()
  let replying = null
  let replySpoken = false
  let caption = ''
  let captionTimer = null
  let chats = []
  let stages = []
  let director = null
  let pendingRound = null
  const captionGraceMs = 600
  const captionFallbackMs = 4000
  const dialogue = createDialoguePolicy(dialoguePolicy, {
    now,
    schedule,
    cancel,
    async deliver(line) {
      if (status !== 'live' || !handle) return
      replying = {
        nickname: String(line.nickname || '').trim() || '观众',
        text: String(line.text || ''),
        ...(line.id ? { id: line.id } : {}),
      }
      replySpoken = false
      if (!['blue', 'green', 'yellow', 'red'].includes(line.tier)) await onRead(line)
      await handle.userText(line.text, speakableNickname(line.nickname), line.id)
      pendingRound = { viewerText: String(line.text || ''), replyText: '' }
    },
    onReturn,
    onSettled: (line) => Promise.resolve(typeof onSettled === 'function' ? onSettled(line) : onRead(line)).catch(() => {}),
  })

  function emit(event) {
    for (const listener of listeners) listener(event)
  }
  function emitState() {
    emit({ type: 'live.state', ...publicState() })
  }
  function rememberChat(message) {
    chats = [...chats, message]
    const ordinary = chats.filter(ordinaryChat)
    while (ordinary.length > 50) {
      const dropped = ordinary.shift()
      chats = chats.filter((item) => item !== dropped)
      if (dropped?.id) emit({ type: 'chat.removed', id: dropped.id })
    }
  }
  function publicState() {
    return { status, sessionId, whepUrl: monitor.whepUrl, playbackUrl: status === 'live' ? playbackPath : null, caption, replyTo: caption ? replying : null, chats, stages, stage: stages.at(-1)?.text || '' }
  }
  function reset(released = false) {
    const ended = sessionId
    status = 'idle'
    sessionId = null
    handle = null
    starting = null
    if (released && ended) onSessionReleased(ended)
    monitor = emptyMonitor()
    clearCaptionTimer()
    replying = null
    replySpoken = false
    caption = ''
    chats = []
    stages = []
    director = null
    pendingRound = null
    dialogue.reset()
    emitState()
  }
  function clearCaptionTimer() {
    if (captionTimer == null) return
    cancel(captionTimer)
    captionTimer = null
  }
  function hideCaption() {
    clearCaptionTimer()
    if (!caption && !replying) return
    caption = ''
    if (replySpoken) {
      replying = null
      replySpoken = false
    }
    emit({ type: 'speech', say: '', hostName: characterName(), replyTo: null })
  }
  function holdCaption(ms) {
    clearCaptionTimer()
    captionTimer = schedule(() => {
      captionTimer = null
      hideCaption()
    }, ms)
    if (captionTimer && typeof captionTimer.unref === 'function') captionTimer.unref()
  }
  function rememberStage(text) {
    const value = String(text || '').trim()
    if (!value || stages.at(-1)?.text === value) return
    stages = [...stages, { text: value, at: now() }].slice(-20)
    emitState()
  }
  function sdkStageText(event) {
    if (!event?.type || event.type === 'speech.started') return ''
    if (event.type === 'session.ready') return '真正在开播'
    if (event.type === 'rtmp.status') {
      const host = event.host ? ` ${event.host}` : ''
      const state = String(event.state || '')
      if (state === 'connecting' || state === 'starting') return `正在推流${host}`
      if (state === 'live' || state === 'connected') return `推流已接通${host}${state ? ` ${state}` : ''}`
      return `推流${host}${state ? ` ${state}` : ''}${event.error ? ` ${event.error}` : ''}`.trim()
    }
    if (event.type === 'image.changed') return event.image ? `画面已切换 ${event.image}` : '画面已切换'
    if (event.type === 'session.warning') {
      if (event.warning === 'stall') return `画面停顿 ${event.seconds || 0} 秒`
      if (event.warning === 'expiring') return '约 60 秒后结束'
      return String(event.warning || '会话警告')
    }
    if (event.type === 'error') return String(event.message || event.error || 'SDK 返回错误')
    if (event.type === 'session.closed') return event.reason ? `会话已关闭 ${event.reason}` : '会话已关闭'
    if (event.type === 'segment.started') return '画面开始播出'
    if (event.type === 'segment.accepted') return '台词已入队'
    if (event.type === 'idle.accepted') return '待机动作已就绪'
    return `SDK ${event.type}`
  }
  function remember(event) {
    rememberStage(sdkStageText(event))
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
          if (info.status != null) monitor.sessionStatus = info.status
          if (info.minReplyLines != null) monitor.minReplyLines = info.minReplyLines
          if (info.maxReplyLines != null) monitor.maxReplyLines = info.maxReplyLines
          if (Array.isArray(info.rtmp)) {
            monitor.rtmp = info.rtmp.map((item) => ({ index: item.index, host: item.host, state: item.state, error: item.error || null }))
          }
        }
      }
      return { ...publicState(), whepUrl: monitor.whepUrl, rtmp: monitor.rtmp, warning: monitor.warning, billedSeconds: monitor.billedSeconds, image: monitor.image, sessionStatus: monitor.sessionStatus, minReplyLines: monitor.minReplyLines, maxReplyLines: monitor.maxReplyLines }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async start(config) {
      if (!configured(config)) throw httpError(400, '请先在管理后台完成 Guhwoo 配置')
      if (status !== 'idle') throw httpError(409, '已有一场直播')
      caption = ''
      chats = []
      stages = []
      director = null
      pendingRound = null
      dialogue.reset()
      status = 'starting'
      rememberStage('正在开播')
      emitState()
      starting = (async () => {
        try {
          handle = await openSession({
            ...config,
            onProgress: (text) => rememberStage(text),
            onEvent: (event) => remember(event),
          })
          sessionId = handle.sessionId
          onSession(sessionId || '')
          monitor.whepUrl = handle.whepUrl || null
          const rules = config.faceRules !== undefined ? config.faceRules : faceRules()
          director = rules ? createFaceDirector(rules) : null
          pendingRound = null
          handle.subscribe((event) => {
            remember(event)
            if (event.type === 'image.changed') director?.noteImage(event.image || 'character')
            if (event.type === 'speech.started' && pendingRound) pendingRound.replyText += event.say || ''
            if (event.type === 'speech.started') {
              replySpoken = true
              caption = event.say || ''
              const hostLine = { type: 'chat', id: randomUUID(), from: 'character', playerId: null, nickname: characterName(), avatarUrl: '', text: event.say }
              rememberChat(hostLine)
              emit({ type: 'speech', say: event.say, start: event.start, end: event.end, hostName: characterName(), replyTo: replying })
              emit(hostLine)
              dialogue.spoken(event)
              holdCaption(speechHoldMs(event) || captionFallbackMs)
            } else if (event.type === 'segment.ended') {
              if (caption) holdCaption(captionGraceMs)
              if (event.status !== 'completed') return
              if (pendingRound && director && handle) {
                const next = director.finishRound(pendingRound)
                pendingRound = null
                if (next?.image && next.image !== director.currentSdkId()) {
                  try {
                    handle.command({ type: 'image', image: next.image })
                    director.noteImage(next.image)
                  } catch {
                    // 切图失败时保持当前画面
                  }
                }
              }
            } else if (event.type === 'segment.accepted') {
              // 已入队回执：仅记录阶段状态，不推进切图或重复提交
            } else if (event.type === 'session.warning' && event.warning === 'expiring') {
              emit({ type: 'session.warning', warning: 'expiring' })
            } else if (event.type === 'session.closed') {
              const reason = event.reason
              if (status !== 'closing') reset(true)
              emit({ type: 'session.closed', reason })
            }
          })
          await handle.ready()
          if (status === 'closing') return publicState()
          status = 'live'
          emitState()
          return publicState()
        } catch (error) {
          if (status !== 'closing') {
            let released = false
            if (handle) {
              try {
                await handle.close()
                released = true
              } catch {
                released = false
              }
            }
            reset(released)
          }
          if (error.status === 429) throw httpError(429, 'Guhwoo 当前套餐的并发会话已满，请先结束占用中的直播或测试')
          if (error.status === 503) throw httpError(503, 'Guhwoo 暂时没有空闲渲染，请稍后重试')
          if (error.status === 402) throw error
          throw httpError(502, error.message || '直播启动失败')
        } finally {
          starting = null
        }
      })()
      return starting
    },
    async stop() {
      if (stopping) return stopping
      if (status === 'idle' && !starting) throw httpError(409, '当前没有直播')
      status = 'closing'
      emitState()
      stopping = (async () => {
        if (starting) await starting.catch(() => {})
        if (!handle) {
          reset(true)
          return { status: 'idle' }
        }
        let attempt = 0
        while (true) {
          try {
            await handle.close()
            break
          } catch {
            const delay = closeRetryDelays[Math.min(attempt, closeRetryDelays.length - 1)]
            attempt += 1
            await wait(delay)
          }
        }
        reset(true)
        return { status: 'idle' }
      })().finally(() => {
        stopping = null
      })
      return stopping
    },
    async chat(player, text, tier = '', seconds = 0, price = null, id = '') {
      const value = text.trim()
      if (!value) throw httpError(400, '评论不能为空')
      if (points(value) > 200) throw httpError(400, '评论不能超过 200 字')
      const tone = ['blue', 'green', 'yellow', 'red'].includes(tier) ? tier : ''
      const duration = Number.isInteger(seconds) && seconds > 0 && seconds <= 86400 ? seconds : 0
      const amount = kkAmount(price)
      const messageId = (typeof id === 'string' && id.trim()) || randomUUID()
      const chat = {
        type: 'chat',
        id: messageId,
        from: 'viewer',
        playerId: player.playerId,
        nickname: player.nickname,
        avatarUrl: player.avatarUrl,
        text: value,
        sentAt: now(),
        ...(tone ? { tier: tone, ...(amount !== null ? { price: amount } : {}), ...(duration ? { seconds: duration } : {}) } : {}),
      }
      rememberChat(chat)
      emit(chat)
      if (status === 'live' && handle) {
        await dialogue.offer({
          text: value,
          nickname: player.nickname,
          id: messageId,
          tier: tone,
          seconds: duration,
          sentAt: now(),
          from: 'viewer',
        })
      }
    },
    control(input) {
      if (status !== 'live' || !handle) throw httpError(409, '当前没有直播')
      const message = buildLiveControl(input)
      handle.command(message)
      return { ok: true }
    },
  }
}
