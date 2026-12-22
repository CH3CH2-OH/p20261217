// 发言筛选。offer 收到一条公屏发言，spoken 在主播开口时调用，reset 在直播结束时调用。
// 要传给 Guhwoo 时调用 deliver({ text, nickname })。新规则用 registerDialoguePolicy 注册。

const policies = new Map()

export function speechHoldMs(event) {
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

const tierRank = { red: 0, yellow: 1, green: 2, blue: 3 }

export function createReadingPolicy({
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
  deliver,
  onReturn = () => {},
  random = Math.random,
  plainLimit = 50,
  replyTimeoutMs = 15_000,
}) {
  const timers = new Set()
  const paid = []
  const plain = []
  let reading = null
  let replyTimer = null
  let chain = Promise.resolve()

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
  function run(fn) {
    chain = chain.then(fn).catch(() => {})
    return chain
  }
  function takePaid() {
    if (!paid.length) return null
    paid.sort((left, right) => (tierRank[left.tier] ?? 9) - (tierRank[right.tier] ?? 9) || (left.sentAt || 0) - (right.sentAt || 0))
    return paid.shift()
  }
  function takePlain() {
    if (!plain.length) return null
    const index = Math.min(plain.length - 1, Math.floor(random() * plain.length))
    return plain.splice(index, 1)[0]
  }
  async function pump() {
    if (reading) return
    const line = takePaid() || takePlain()
    if (!line) return
    reading = line
    try {
      await deliver(line)
      replyTimer = later(() => {
        replyTimer = null
        if (reading !== line) return
        reading = null
        pump().catch(() => {})
      }, replyTimeoutMs)
    } catch {
      reading = null
      onReturn(line)
      await pump()
    }
  }

  return {
    offer(line) {
      return run(async () => {
        const tier = tierRank[line?.tier] === undefined ? '' : line.tier
        if (tier) {
          paid.push(line)
          const seconds = Number.isInteger(line.seconds) ? line.seconds : 0
          if (seconds > 0) {
            later(() => {
              const index = paid.findIndex((item) => item.id === line.id)
              if (index < 0 || reading?.id === line.id) return
              paid.splice(index, 1)
              onReturn(line)
            }, seconds * 1000)
          }
        } else {
          plain.push(line)
          while (plain.length > plainLimit) onReturn(plain.shift())
        }
        await pump()
      })
    },
    spoken(event) {
      if (replyTimer != null) {
        cancel(replyTimer)
        timers.delete(replyTimer)
        replyTimer = null
      }
      reading = null
      later(() => { pump().catch(() => {}) }, speechHoldMs(event))
    },
    reset() {
      const unread = [...paid, ...plain]
      paid.length = 0
      plain.length = 0
      reading = null
      clearTimers()
      for (const line of unread) onReturn(line)
    },
  }
}

registerDialoguePolicy('latest', createLatestLinePolicy)
registerDialoguePolicy('reading', createReadingPolicy)
