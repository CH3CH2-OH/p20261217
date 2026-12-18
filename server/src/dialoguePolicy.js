// 发言筛选。offer 收到一条公屏发言，spoken 在主播开口时调用，reset 在直播结束时调用。
// 要传给 Guhwoo 时调用 deliver({ text, nickname })。新规则用 registerDialoguePolicy 注册。

const policies = new Map()

function speechHoldMs(event) {
  const delta = Number(event.end) - Number(event.start)
  if (!Number.isFinite(delta) || delta <= 0) return 0
  return delta <= 180 ? delta * 1000 : delta
}

export function createLatestLinePolicy({ now = () => Date.now(), schedule = (fn, ms) => setTimeout(fn, ms), cancel = (id) => clearTimeout(id), deliver, replyTimeoutMs = 15_000 }) {
  const timers = new Set()
  let pending = null
  let waiting = false
  let speakingUntil = 0

  function later(fn, ms) {
    let id
    id = schedule(() => {
      timers.delete(id)
      fn()
    }, ms)
    if (id && typeof id.unref === 'function') id.unref()
    timers.add(id)
    return id
  }
  function clearTimers() {
    for (const id of timers) cancel(id)
    timers.clear()
  }
  async function flush() {
    if (waiting || now() < speakingUntil || !pending) return
    const line = pending
    pending = null
    waiting = true
    later(() => {
      waiting = false
      speakingUntil = now()
      flush().catch(() => {})
    }, replyTimeoutMs)
    await deliver(line)
  }

  return {
    async offer(line) {
      pending = line
      await flush()
    },
    spoken(event) {
      waiting = false
      clearTimers()
      const hold = speechHoldMs(event)
      speakingUntil = now() + hold
      later(() => { flush().catch(() => {}) }, hold)
    },
    reset() {
      pending = null
      waiting = false
      speakingUntil = 0
      clearTimers()
    },
  }
}

export function registerDialoguePolicy(name, create) {
  policies.set(name, create)
}

export function createDialoguePolicy(name, options) {
  const create = policies.get(name)
  if (!create) throw new Error(`未知的发言筛选：${name}`)
  return create(options)
}

registerDialoguePolicy('latest', createLatestLinePolicy)
