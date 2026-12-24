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
  onSettled = () => {},
  random = Math.random,
  plainLimit = 50,
  replyTimeoutMs = 15_000,
  scGapMs = 2_000,
}) {
  const timers = new Set()
  const paid = []
  const plain = []
  let reading = null
  let answering = null
  let replyTimer = null
  let readyAt = 0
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
    const candidates = plain.filter((line) => !line.replied && !line.speaking)
    if (!candidates.length) return null
    const index = Math.min(candidates.length - 1, Math.floor(Number(random()) * candidates.length))
    const line = candidates[index]
    line.speaking = true
    return line
  }
  function finishPlain(line) {
    if (!line || tierRank[line.tier] !== undefined) return
    line.speaking = false
    line.replied = true
  }
  async function pump() {
    if (reading || now() < readyAt) return
    const line = takePaid() || takePlain()
    if (!line) return
    reading = line
    try {
      await deliver(line)
      replyTimer = later(() => {
        replyTimer = null
        if (reading !== line) return
        reading = null
        if (tierRank[line.tier] !== undefined) onReturn(line, 'timeout')
        else finishPlain(line)
        pump().catch(() => {})
      }, replyTimeoutMs)
    } catch {
      reading = null
      finishPlain(line)
      onReturn(line)
      await pump()
    }
  }

  return {
    offer(line) {
      return run(async () => {
        if (line?.from === 'character') return
        const tier = tierRank[line?.tier] === undefined ? '' : line.tier
        if (tier) {
          paid.push(line)
          const seconds = Number.isInteger(line.seconds) ? line.seconds : 0
          if (seconds > 0) {
            later(() => {
              const index = paid.findIndex((item) => item.id === line.id)
              if (index < 0 || reading?.id === line.id) return
              paid.splice(index, 1)
              onReturn(line, 'timeout')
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
      const current = reading
      const paidReply = current && tierRank[current.tier] !== undefined
      reading = null
      answering = paidReply ? current : null
      const hold = speechHoldMs(event) + (paidReply ? scGapMs : 0)
      readyAt = now() + hold
      later(() => {
        finishPlain(current)
        if (paidReply && answering === current) {
          answering = null
          current.settled = true
          onSettled(current)
        }
        pump().catch(() => {})
      }, hold)
    },
    reset() {
      const unread = [...paid, ...plain.filter((line) => !line.replied)]
      if (reading && tierRank[reading.tier] !== undefined && !reading.settled) unread.push(reading)
      if (answering && !answering.settled && !unread.includes(answering)) unread.push(answering)
      paid.length = 0
      plain.length = 0
      reading = null
      answering = null
      readyAt = 0
      clearTimers()
      for (const line of unread) onReturn(line, 'ended')
    },
  }
}

registerDialoguePolicy('latest', createLatestLinePolicy)
registerDialoguePolicy('reading', createReadingPolicy)
