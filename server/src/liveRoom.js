function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function points(value) {
  return [...value].length
}

function configured(config) {
  return Boolean(config?.apiKey && config.image && config.description && config.voice && config.persona)
}

export function createLiveRoom({ openSession }) {
  const listeners = new Set()
  let status = 'idle'
  let sessionId = null
  let whepUrl = null
  let host = null
  let handle = null

  function emit(event) {
    for (const listener of listeners) listener(event)
  }
  function emitState() {
    emit({ type: 'live.state', ...publicState() })
  }
  function publicState() {
    return { status, sessionId, whepUrl, host }
  }
  function reset() {
    status = 'idle'
    sessionId = null
    whepUrl = null
    host = null
    handle = null
    emitState()
  }

  return {
    getState: publicState,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    async start(player, config) {
      if (!configured(config)) throw httpError(400, '请先在管理后台完成 Guhwoo 配置')
      if (status !== 'idle') throw httpError(409, '已有一场直播')
      status = 'starting'
      host = { id: player.playerId, nickname: player.nickname, avatarUrl: player.avatarUrl }
      emitState()
      try {
        handle = await openSession(config)
        sessionId = handle.sessionId
        whepUrl = handle.whepUrl
        handle.subscribe((event) => {
          if (event.type === 'speech.started') {
            emit({ type: 'speech', say: event.say, start: event.start, end: event.end })
            emit({ type: 'chat', from: 'character', playerId: null, nickname: '主播', avatarUrl: null, text: event.say })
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
    async stop(playerId) {
      if (status === 'idle') throw httpError(409, '当前没有直播')
      if (playerId !== host?.id) throw httpError(403, '只有当前主播能结束')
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
    async chat(player, text) {
      const value = text.trim()
      if (!value) throw httpError(400, '评论不能为空')
      if (points(value) > 200) throw httpError(400, '评论不能超过 200 字')
      if (status !== 'live') throw httpError(409, '当前没有直播')
      emit({
        type: 'chat',
        from: 'viewer',
        playerId: player.playerId,
        nickname: player.nickname,
        avatarUrl: player.avatarUrl,
        text: value,
      })
      await handle.userText(value, player.nickname)
    },
  }
}
