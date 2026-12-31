import { readJson, writeJsonAtomic } from './atomicJson.js'
import { zonedParts } from './broadcastSchedule.js'
import { normalizeIp } from './hub.js'
import { addKk, kkAmount } from './kkAmount.js'

const TIERS = ['plain', 'blue', 'green', 'yellow', 'red']
const DAY = /^\d{4}-\d{2}-\d{2}$/

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function emptyDanmaku() {
  return { plain: 0, blue: 0, green: 0, yellow: 0, red: 0 }
}

function emptyData() {
  return { days: {}, rounds: [], current: null }
}

export function visitorKey({ playerId, ip } = {}) {
  const id = String(playerId || '').trim()
  if (id) return `user:${id}`
  const value = normalizeIp(ip)
  return value ? `ip:${value}` : ''
}

function tierKey(tier) {
  return TIERS.includes(tier) ? tier : 'plain'
}

function dayCount(from, to) {
  const start = Date.parse(`${from}T00:00:00Z`)
  const end = Date.parse(`${to}T00:00:00Z`)
  return Math.round((end - start) / 86400000) + 1
}

function presentRound(round, nowIso) {
  if (!round) return null
  const endedAt = round.endedAt || null
  const endIso = endedAt || nowIso
  const computed = Math.max(0, Math.round((Date.parse(endIso) - Date.parse(round.startedAt)) / 1000))
  const seconds = endedAt && Number.isInteger(round.seconds) && round.seconds > 0 ? round.seconds : computed
  return {
    startedAt: round.startedAt,
    endedAt,
    seconds: Number.isFinite(seconds) ? seconds : 0,
    sessionId: round.sessionId || '',
    hostName: round.hostName || '',
    roleId: round.roleId || '',
    uniqueViewers: Array.isArray(round.visitors) ? round.visitors.length : (Number(round.uniqueViewers) || 0),
    danmakuTotal: Number(round.danmakuTotal) || 0,
    danmaku: { ...emptyDanmaku(), ...(round.danmaku || {}) },
    income: kkAmount(round.income) ?? 0,
  }
}

function overlaps(round, from, to, timeZone) {
  const start = zonedParts(new Date(round.startedAt), timeZone).date
  const end = zonedParts(new Date(round.endedAt || round.startedAt), timeZone).date
  return start <= to && end >= from
}

export function createLiveStats({ file, now = () => new Date().toISOString(), timeZone = () => 'Asia/Shanghai' } = {}) {
  function zone() {
    return timeZone() || 'Asia/Shanghai'
  }

  function today() {
    return zonedParts(new Date(now()), zone()).date
  }

  function read() {
    const value = file ? readJson(file, emptyData()) : emptyData()
    if (!value || typeof value !== 'object') return emptyData()
    return {
      days: value.days && typeof value.days === 'object' ? value.days : {},
      rounds: Array.isArray(value.rounds) ? value.rounds : [],
      current: value.current && typeof value.current === 'object' ? value.current : null,
    }
  }

  function write(data) {
    if (!file) return
    try {
      writeJsonAtomic(file, data)
    } catch {
      // Keep serving the last successful snapshot if a write fails.
    }
  }

  function addVisitor(list, key) {
    if (!key) return list
    return list.includes(key) ? list : [...list, key]
  }

  return {
    recordVisit(visitor) {
      const key = visitorKey(visitor)
      if (!key) return
      const data = read()
      const day = today()
      const currentDay = Array.isArray(data.days[day]) ? data.days[day] : []
      data.days[day] = addVisitor(currentDay, key)
      if (data.current) {
        const visitors = Array.isArray(data.current.visitors) ? data.current.visitors : []
        data.current.visitors = addVisitor(visitors, key)
      }
      write(data)
    },
    beginRound(meta = {}) {
      const data = read()
      if (data.current) return
      data.current = {
        startedAt: now(),
        endedAt: null,
        seconds: 0,
        sessionId: String(meta.sessionId || ''),
        hostName: String(meta.hostName || ''),
        roleId: String(meta.roleId || ''),
        visitors: [],
        danmakuTotal: 0,
        danmaku: emptyDanmaku(),
        income: 0,
      }
      write(data)
    },
    recordDanmaku(tier) {
      const data = read()
      if (!data.current) return
      const key = tierKey(tier)
      data.current.danmaku = { ...emptyDanmaku(), ...(data.current.danmaku || {}) }
      data.current.danmaku[key] += 1
      data.current.danmakuTotal = (Number(data.current.danmakuTotal) || 0) + 1
      write(data)
    },
    recordIncome(amount) {
      const price = kkAmount(amount)
      if (price === null) return
      const data = read()
      if (!data.current) return
      data.current.income = addKk(kkAmount(data.current.income) ?? 0, price) ?? price
      write(data)
    },
    finishRound() {
      const data = read()
      if (!data.current) return null
      const endedAt = now()
      const record = {
        ...presentRound({ ...data.current, endedAt }, endedAt),
        endedAt,
      }
      data.rounds = [record, ...data.rounds]
      data.current = null
      write(data)
      return record
    },
    recoverUnfinished() {
      if (read().current) this.finishRound()
    },
    query({ from, to } = {}) {
      const start = from || today()
      const end = to || today()
      if (!DAY.test(start) || !DAY.test(end) || Number.isNaN(Date.parse(`${start}T00:00:00Z`)) || Number.isNaN(Date.parse(`${end}T00:00:00Z`))) {
        throw httpError(400, '统计日期不正确')
      }
      if (end < start) throw httpError(400, '统计日期不正确')
      const data = read()
      const seen = new Set()
      for (let day = start; day <= end; ) {
        for (const key of Array.isArray(data.days[day]) ? data.days[day] : []) seen.add(key)
        const next = new Date(`${day}T00:00:00Z`)
        next.setUTCDate(next.getUTCDate() + 1)
        day = next.toISOString().slice(0, 10)
      }
      const stamp = now()
      return {
        from: start,
        to: end,
        days: dayCount(start, end),
        uv: seen.size,
        current: data.current ? presentRound(data.current, stamp) : null,
        rounds: data.rounds.filter((round) => round?.startedAt && round?.endedAt && overlaps(round, start, end, zone())).map((round) => presentRound(round, stamp)),
      }
    },
  }
}
