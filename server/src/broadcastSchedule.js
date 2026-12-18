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

function clockDate(date, minutes) {
  const next = new Date(date)
  next.setHours(Math.floor(minutes / 60), minutes % 60, 0, 0)
  return next
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function validDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(year, month - 1, day)
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
}

function rangesOverlap(left, right) {
  const span = (start, end) => (start < end ? [[start, end]] : [[start, 24 * 60], [0, end]])
  const first = span(parseClock(left.startTime), parseClock(left.endTime))
  const second = span(parseClock(right.startTime), parseClock(right.endTime))
  return first.some(([start, end]) => second.some(([otherStart, otherEnd]) => start < otherEnd && otherStart < end))
}

export function normalizeSlots(input) {
  if (input == null || input === '') return []
  if (!Array.isArray(input) || input.length > 60) throw new Error('开播日期不正确')
  const slots = input.map((item) => {
    const date = String(item?.date || '').trim()
    const startTime = String(item?.startTime || '').trim()
    const endTime = String(item?.endTime || '').trim()
    if (!validDate(date)) throw new Error('开播日期不正确')
    if (parseClock(startTime) == null) throw new Error('开播时间不正确')
    if (parseClock(endTime) == null) throw new Error('关播时间不正确')
    if (startTime === endTime) throw new Error('开播时间和关播时间不能相同')
    return { date, startTime, endTime }
  }).sort((left, right) => `${left.date} ${left.startTime}`.localeCompare(`${right.date} ${right.startTime}`))
  for (let index = 1; index < slots.length; index += 1) {
    if (slots[index - 1].date === slots[index].date && rangesOverlap(slots[index - 1], slots[index])) {
      throw new Error('开播安排时间重叠')
    }
  }
  return slots
}

export function hasScheduleSlots(schedule) {
  return Array.isArray(schedule?.slots) && schedule.slots.length > 0
}

export function isInsideSchedule(schedule, now) {
  if (hasScheduleSlots(schedule)) {
    const key = dateKey(now)
    return schedule.slots.some((slot) => slot.date === key && inBroadcastWindow(slot.startTime, slot.endTime, now))
  }
  return inBroadcastWindow(schedule?.startTime, schedule?.endTime, now)
}

export function nextBroadcastStart(schedule, now) {
  if (hasScheduleSlots(schedule)) {
    const candidates = []
    for (const slot of schedule.slots) {
      const start = parseClock(slot.startTime)
      if (start == null || !/^\d{4}-\d{2}-\d{2}$/.test(slot.date || '')) continue
      const [year, month, day] = slot.date.split('-').map(Number)
      const candidate = new Date(year, month - 1, day, Math.floor(start / 60), start % 60, 0, 0)
      if (candidate.getTime() > now.getTime()) candidates.push(candidate)
    }
    candidates.sort((left, right) => left.getTime() - right.getTime())
    return candidates[0] || null
  }
  if (!schedule?.enabled) return null
  const start = parseClock(schedule.startTime)
  const end = parseClock(schedule.endTime)
  if (start == null || end == null || start === end) return null
  const midnight = new Date(now)
  midnight.setHours(0, 0, 0, 0)
  for (let day = 0; day <= 1; day += 1) {
    const candidate = clockDate(new Date(midnight.getTime() + day * 24 * 60 * 60 * 1000), start)
    if (candidate.getTime() > now.getTime()) return candidate
  }
  return null
}

export function formatNextStart(date) {
  if (!date) return null
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${date.getFullYear()}/${month}/${day} ${hours}:${minutes}`
}

export function scheduleAction({ enabled, startTime, endTime, slots, status, now }) {
  if (!enabled) return 'none'
  const inside = isInsideSchedule({ startTime, endTime, slots }, now)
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
