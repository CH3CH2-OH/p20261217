export function parseClock(value) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''))
  if (!match) return null
  return Number(match[1]) * 60 + Number(match[2])
}

export function inBroadcastWindow(startTime, endTime, now) {
  const start = parseClock(startTime)
  const end = parseClock(endTime)
  if (start == null || end == null || start === end) return false
  const current = now.getHours() * 60 + now.getMinutes()
  if (start < end) return current >= start && current < end
  return current >= start || current < end
}

export function scheduleAction({ enabled, startTime, endTime, status, now }) {
  if (!enabled) return 'none'
  const inside = inBroadcastWindow(startTime, endTime, now)
  if (inside && status === 'idle') return 'start'
  if (!inside && (status === 'live' || status === 'starting')) return 'stop'
  return 'none'
}

export function createBroadcastScheduler({
  loadSchedule,
  getStatus,
  start,
  stop,
  now = () => new Date(),
  clock = () => Date.now(),
  intervalMs = 15000,
  retryMs = 60000,
}) {
  let timer = null
  let lastError = null
  let retryAt = 0

  async function tick() {
    const schedule = loadSchedule()
    const action = scheduleAction({ ...schedule, status: getStatus(), now: now() })
    if (action === 'none') return
    if (clock() < retryAt) return
    try {
      if (action === 'start') await start()
      else await stop()
      lastError = null
    } catch (error) {
      lastError = error instanceof Error ? error.message : '自动开关播失败'
      retryAt = clock() + retryMs
    }
  }

  return {
    tick,
    start() {
      if (timer) return
      timer = setInterval(() => { tick().catch(() => {}) }, intervalMs)
      timer.unref?.()
      tick().catch(() => {})
    },
    stop() {
      clearInterval(timer)
      timer = null
    },
    lastError() {
      return lastError
    },
  }
}
