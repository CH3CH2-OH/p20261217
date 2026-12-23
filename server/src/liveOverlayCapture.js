const TIERS = new Set(['blue', 'green', 'yellow', 'red'])

export function createLiveOverlayCapture({
  log,
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
} = {}) {
  const timers = new Map()
  function clearTimers() {
    for (const id of timers.values()) cancel(id)
    timers.clear()
  }
  return {
    start(input) {
      clearTimers()
      log.start(input)
    },
    stop() {
      clearTimers()
      log.stop()
    },
    onRoomEvent(event) {
      if (!event || typeof event !== 'object') return
      if (event.type === 'chat') {
        const tier = TIERS.has(event.tier) ? event.tier : ''
        log.note({
          type: 'chat',
          id: typeof event.id === 'string' ? event.id : '',
          nickname: String(event.nickname || ''),
          text: String(event.text || ''),
          from: event.from === 'character' ? 'character' : 'viewer',
          tier,
          avatarUrl: String(event.avatarUrl || ''),
        })
        if (event.from !== 'character' && tier) {
          log.note({
            type: 'danmaku.start',
            id: typeof event.id === 'string' ? event.id : '',
            nickname: String(event.nickname || ''),
            avatarUrl: String(event.avatarUrl || ''),
            text: String(event.text || ''),
            tier,
            price: event.price,
            seconds: Number.isInteger(event.seconds) ? event.seconds : 0,
            sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
          })
          const stay = Number.isInteger(event.seconds) ? event.seconds : 0
          const id = typeof event.id === 'string' ? event.id : ''
          if (id && stay > 0) {
            if (timers.has(id)) cancel(timers.get(id))
            const timer = schedule(() => {
              timers.delete(id)
              log.note({ type: 'danmaku.end', id })
            }, stay * 1000)
            if (timer && typeof timer.unref === 'function') timer.unref()
            timers.set(id, timer)
          }
        }
        return
      }
      if (event.type === 'speech') {
        const say = String(event.say || '')
        if (!say) {
          log.note({ type: 'speech.end' })
          return
        }
        const reply = event.replyTo?.text
          ? { nickname: String(event.replyTo.nickname || '观众'), text: String(event.replyTo.text) }
          : null
        log.note({
          type: 'speech.start',
          hostName: String(event.hostName || '主播'),
          say,
          replyTo: reply,
        })
      }
    },
    onGift(event) {
      if (!event || event.type !== 'gift') return
      log.note({
        type: 'gift',
        nickname: String(event.nickname || ''),
        name: String(event.name || ''),
      })
    },
    onPublish(event) {
      if (!event || typeof event.id !== 'string' || !event.id) return
      if (event.type === 'chat.removed') log.note({ type: 'chat.remove', id: event.id })
      if (event.type === 'danmaku.removed') {
        if (timers.has(event.id)) {
          cancel(timers.get(event.id))
          timers.delete(event.id)
        }
        log.note({ type: 'danmaku.end', id: event.id })
      }
    },
  }
}
