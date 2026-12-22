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

const WEEKDAY_LABELS = ['', '周一', '周二', '周三', '周四', '周五', '周六', '周日']

export function validTimeZone(value) {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date())
    return true
  } catch {
    return false
  }
}

export function zonedParts(date, timeZone = 'Asia/Shanghai') {
  const zone = validTimeZone(timeZone) ? timeZone : 'Asia/Shanghai'
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  }).formatToParts(date).map((part) => [part.type, part.value]))
  const weekdayIndex = { Sun: 7, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts.weekday]
  const hour = parts.hour === '24' ? 0 : Number(parts.hour)
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: hour * 60 + Number(parts.minute),
    weekday: weekdayIndex,
  }
}

function shiftDate(dateStr, days) {
  const [year, month, day] = dateStr.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + days))
  return date.toISOString().slice(0, 10)
}

function weekdayOf(dateStr) {
  const [year, month, day] = dateStr.split('-').map(Number)
  const index = new Date(Date.UTC(year, month - 1, day)).getUTCDay()
  return index === 0 ? 7 : index
}

export function zonedTimeToUtc(timeZone, year, month, day, hour, minute) {
  const zone = validTimeZone(timeZone) ? timeZone : 'Asia/Shanghai'
  const guess = new Date(Date.UTC(year, month - 1, day, hour, minute))
  const parts = zonedParts(guess, zone)
  const [partYear, partMonth, partDay] = parts.date.split('-').map(Number)
  const asUtc = Date.UTC(partYear, partMonth - 1, partDay, Math.floor(parts.minutes / 60), parts.minutes % 60)
  const desired = Date.UTC(year, month - 1, day, hour, minute)
  return new Date(guess.getTime() + (desired - asUtc))
}

function occursOn(plan, date, weekday) {
  if (plan.kind === 'once') return plan.date === date
  return plan.weekdays.includes(weekday)
}

function coverRanges(plan, date) {
  const start = parseClock(plan.startTime)
  const end = parseClock(plan.endTime)
  const weekday = weekdayOf(date)
  const previous = shiftDate(date, -1)
  const previousWeekday = weekday === 1 ? 7 : weekday - 1
  const ranges = []
  if (!plan.endsNextDay) {
    if (occursOn(plan, date, weekday)) ranges.push([start, end])
    return ranges
  }
  if (occursOn(plan, date, weekday)) ranges.push([start, 24 * 60])
  if (end > 0 && occursOn(plan, previous, previousWeekday)) ranges.push([0, end])
  return ranges
}

function rangesOverlapMinutes(left, right) {
  return left.some(([start, end]) => right.some(([otherStart, otherEnd]) => start < otherEnd && otherStart < end))
}

function planDates(plan) {
  if (plan.kind === 'once') return [plan.date, shiftDate(plan.date, 1)]
  const monday = '2026-12-14'
  return Array.from({ length: 8 }, (_, index) => shiftDate(monday, index))
}

function overlapMessage(plan, names) {
  const when = plan.kind === 'once' ? plan.date : plan.weekdays.map((day) => WEEKDAY_LABELS[day]).join('、')
  const name = names[plan.roleId] || '未命名'
  return `与「${name}」${when} ${plan.startTime}-${plan.endTime} 重叠。请调整时段或停用对方排期。`
}

function plansConflict(left, right) {
  const dates = [...new Set([...planDates(left), ...planDates(right)])]
  return dates.some((date) => rangesOverlapMinutes(coverRanges(left, date), coverRanges(right, date)))
}

export function normalizePlans(input, options = {}) {
  if (input == null || input === '') return []
  if (!Array.isArray(input) || input.length > 60) throw new Error('排期不正确')
  const names = options.names || {}
  const plans = input.map((item) => {
    const id = String(item?.id || '').trim()
    const kind = item?.kind === 'weekly' ? 'weekly' : item?.kind === 'once' ? 'once' : ''
    const roleId = String(item?.roleId || '').trim()
    const startTime = String(item?.startTime || '').trim()
    const endTime = String(item?.endTime || '').trim()
    const endsNextDay = item?.endsNextDay === true
    const enabled = item?.enabled !== false
    const recordReplay = item?.recordReplay === true
    if (!/^[A-Za-z0-9_-]{4,32}$/.test(id) || !kind || !roleId || roleId.length > 64) throw new Error('排期不正确')
    if (options.publishedIds && !options.publishedIds.has(roleId)) throw new Error('请选择已发布角色')
    if (parseClock(startTime) == null || parseClock(endTime) == null) throw new Error('起止时间不正确')
    const start = parseClock(startTime)
    const end = parseClock(endTime)
    if (!endsNextDay && end <= start) throw new Error('结束时间须晚于开始')
    if (endsNextDay && end > start) throw new Error('次日结束时，结束时间须不晚于开始时间')
    let date = ''
    let weekdays = []
    if (kind === 'once') {
      date = String(item?.date || '').trim()
      if (!validDate(date)) throw new Error('开播日期不正确')
    } else {
      weekdays = [...new Set((Array.isArray(item?.weekdays) ? item.weekdays : []).map(Number))]
        .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7)
        .sort((left, right) => left - right)
      if (!weekdays.length) throw new Error('每周重复至少选择一天')
    }
    return { id, kind, roleId, date, weekdays, startTime, endTime, endsNextDay, enabled, recordReplay }
  })
  const enabledPlans = plans.filter((plan) => plan.enabled)
  for (let index = 1; index < enabledPlans.length; index += 1) {
    const earlier = enabledPlans.slice(0, index).find((plan) => plansConflict(plan, enabledPlans[index]))
    if (earlier) throw new Error(overlapMessage(earlier, names))
  }
  return plans
}

function planCovers(plan, parts) {
  if (!plan.enabled) return false
  const ranges = coverRanges(plan, parts.date)
  return ranges.some(([start, end]) => parts.minutes >= start && parts.minutes < end)
}

export function parseDateTime(value) {
  const match = /^(\d{4}-\d{2}-\d{2})T([01]\d|2[0-3]):([0-5]\d)$/.exec(String(value || ''))
  if (!match || !validDate(match[1])) return null
  return { date: match[1], minutes: Number(match[2]) * 60 + Number(match[3]) }
}

function stampAt(timeZone, date, minutes) {
  const [year, month, day] = date.split('-').map(Number)
  return zonedTimeToUtc(timeZone, year, month, day, Math.floor(minutes / 60), minutes % 60).getTime()
}

function occurrenceRanges(plan, date, timeZone) {
  if (!plan?.enabled) return []
  const weekday = weekdayOf(date)
  if (!occursOn(plan, date, weekday)) return []
  const start = parseClock(plan.startTime)
  const end = parseClock(plan.endTime)
  if (start == null || end == null) return []
  const startMs = stampAt(timeZone, date, start)
  const endDate = plan.endsNextDay ? shiftDate(date, 1) : date
  return [[startMs, stampAt(timeZone, endDate, end)]]
}

export function occurrenceSkipped(skipMarks, planId, date) {
  return (Array.isArray(skipMarks) ? skipMarks : []).some((mark) => mark?.planId === planId && mark?.date === date)
}

function occurrenceDate(plan, parts) {
  if (!plan?.endsNextDay) return parts.date
  const end = parseClock(plan.endTime)
  if (end != null && parts.minutes < end) return shiftDate(parts.date, -1)
  return parts.date
}

export function overrideConflicts(plans, startAt, endAt, timezone, names = {}) {
  const start = parseDateTime(startAt)
  const end = parseDateTime(endAt)
  if (!start || !end) return []
  const zone = validTimeZone(timezone) ? timezone : 'Asia/Shanghai'
  const startMs = stampAt(zone, start.date, start.minutes)
  const endMs = stampAt(zone, end.date, end.minutes)
  const conflicts = []
  let date = shiftDate(start.date, -1)
  const last = end.date
  while (date <= last) {
    for (const plan of Array.isArray(plans) ? plans : []) {
      const ranges = occurrenceRanges(plan, date, zone)
      if (!ranges.some(([rangeStart, rangeEnd]) => startMs < rangeEnd && rangeStart < endMs)) continue
      if (conflicts.some((item) => item.planId === plan.id && item.date === date)) continue
      const name = names[plan.roleId] || '未命名'
      conflicts.push({
        planId: plan.id,
        roleId: plan.roleId,
        name,
        date,
        startTime: plan.startTime,
        endTime: plan.endTime,
        label: `${name} ${date} ${plan.startTime}-${plan.endTime}`,
      })
    }
    date = shiftDate(date, 1)
  }
  return conflicts
}

export function activeOverride(schedule, now) {
  const temp = schedule?.tempLive
  if (!temp?.startAt || !temp?.endAt) return null
  const zone = validTimeZone(schedule.timezone) ? schedule.timezone : 'Asia/Shanghai'
  const start = parseDateTime(temp.startAt)
  const end = parseDateTime(temp.endAt)
  if (!start || !end) return null
  const current = now.getTime()
  if (current >= stampAt(zone, start.date, start.minutes) && current < stampAt(zone, end.date, end.minutes)) return temp
  return null
}

export function currentPlan(schedule, now) {
  const plans = Array.isArray(schedule?.plans) ? schedule.plans : []
  if (!plans.length) return null
  const parts = zonedParts(now, schedule.timezone)
  return plans.find((plan) => planCovers(plan, parts) && !occurrenceSkipped(schedule.skipMarks, plan.id, occurrenceDate(plan, parts))) || null
}

export function planWindowEnd(plan, now, timeZone = 'Asia/Shanghai') {
  if (!plan) return null
  const parts = zonedParts(now, timeZone)
  const start = parseClock(plan.startTime)
  const end = parseClock(plan.endTime)
  const date = plan.endsNextDay && parts.minutes >= start ? shiftDate(parts.date, 1) : parts.date
  const [year, month, day] = date.split('-').map(Number)
  return zonedTimeToUtc(timeZone, year, month, day, Math.floor(end / 60), end % 60)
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
  if (Array.isArray(schedule?.plans) && schedule.plans.length) return currentPlan(schedule, now) != null
  if (hasScheduleSlots(schedule)) {
    const key = dateKey(now)
    return schedule.slots.some((slot) => slot.date === key && inBroadcastWindow(slot.startTime, slot.endTime, now))
  }
  return inBroadcastWindow(schedule?.startTime, schedule?.endTime, now)
}

export function nextBroadcastStart(schedule, now) {
  const zone = validTimeZone(schedule?.timezone) ? schedule.timezone : 'Asia/Shanghai'
  const candidates = []
  const pending = parseDateTime(schedule?.tempLive?.startAt)
  if (pending && schedule.tempLive?.stopped !== true) {
    const start = new Date(stampAt(zone, pending.date, pending.minutes))
    if (start.getTime() > now.getTime()) candidates.push(start)
  }
  if (Array.isArray(schedule?.plans) && schedule.plans.length) {
    const parts = zonedParts(now, zone)
    for (let day = 0; day <= 8; day += 1) {
      const date = shiftDate(parts.date, day)
      const weekday = weekdayOf(date)
      for (const plan of schedule.plans) {
        if (!plan.enabled) continue
        if (occurrenceSkipped(schedule.skipMarks, plan.id, date)) continue
        const occurs = plan.kind === 'once' ? plan.date === date : plan.weekdays.includes(weekday)
        if (!occurs) continue
        const start = parseClock(plan.startTime)
        const [year, month, dayOfMonth] = date.split('-').map(Number)
        const candidate = zonedTimeToUtc(zone, year, month, dayOfMonth, Math.floor(start / 60), start % 60)
        if (candidate.getTime() > now.getTime()) candidates.push(candidate)
      }
    }
    candidates.sort((left, right) => left.getTime() - right.getTime())
    return candidates[0] || null
  }
  if (candidates.length) {
    candidates.sort((left, right) => left.getTime() - right.getTime())
    return candidates[0]
  }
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

export function formatNextStart(date, timeZone) {
  if (!date) return null
  if (timeZone && validTimeZone(timeZone)) {
    const parts = zonedParts(date, timeZone)
    const [year, month, day] = parts.date.split('-')
    const hours = String(Math.floor(parts.minutes / 60)).padStart(2, '0')
    const minutes = String(parts.minutes % 60).padStart(2, '0')
    return `${year}/${month}/${day} ${hours}:${minutes}`
  }
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  const hours = String(date.getHours()).padStart(2, '0')
  const minutes = String(date.getMinutes()).padStart(2, '0')
  return `${date.getFullYear()}/${month}/${day} ${hours}:${minutes}`
}

export function scheduleAction({ enabled, startTime, endTime, slots, plans, timezone, pausedUntil, manualHold, status, now, tempLive, skipMarks }) {
  const override = activeOverride({ tempLive, timezone }, now)
  if (override) {
    if (override.stopped === true) {
      if (status === 'live' || status === 'starting') return 'stop'
      return 'none'
    }
    if (status === 'idle') return 'start'
    return 'none'
  }
  if (Array.isArray(plans) && plans.length) {
    if (manualHold && (status === 'live' || status === 'starting')) return 'none'
    const inside = isInsideSchedule({ plans, timezone, skipMarks }, now)
    const paused = pausedUntil && new Date(pausedUntil).getTime() > now.getTime()
    if (inside && status === 'idle' && !paused) return 'start'
    if (!inside && (status === 'live' || status === 'starting')) return 'stop'
    return 'none'
  }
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
