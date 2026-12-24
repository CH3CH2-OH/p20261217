import { readJson, writeJsonAtomic } from './atomicJson.js'
import { addKk, kkAmount } from './kkAmount.js'

const TIERS = ['plain', 'blue', 'green', 'yellow', 'red']
const KEEP_MS = 14 * 24 * 60 * 60 * 1000

function emptyDanmaku() {
  return { plain: 0, blue: 0, green: 0, yellow: 0, red: 0 }
}

function tierKey(tier) {
  return TIERS.includes(tier) ? tier : 'plain'
}

function emptyUser(profile) {
  return {
    id: String(profile?.id || ''),
    nickname: String(profile?.nickname || ''),
    avatarUrl: String(profile?.avatarUrl || ''),
    lastLoginAt: '',
    loginBalance: null,
    days: {},
  }
}

function emptyDay() {
  return {
    lastLoginAt: '',
    loginBalance: null,
    danmaku: emptyDanmaku(),
    spends: [],
  }
}

function dayKey(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function expired(day, nowIso) {
  const start = new Date(`${day}T00:00:00`).getTime()
  const current = new Date(nowIso).getTime()
  return !day || Number.isNaN(start) || Number.isNaN(current) || current - start >= KEEP_MS
}

function recount(day) {
  const counts = emptyDanmaku()
  for (const spend of day.spends || []) {
    const bucket = tierKey(spend?.tier)
    counts[bucket] = (Number(counts[bucket]) || 0) + 1
  }
  day.danmaku = counts
}

function dayFor(user, day) {
  if (!user.days || typeof user.days !== 'object') user.days = {}
  const current = user.days[day] && typeof user.days[day] === 'object' ? user.days[day] : emptyDay()
  if (!current.danmaku || typeof current.danmaku !== 'object') current.danmaku = emptyDanmaku()
  if (!Array.isArray(current.spends)) current.spends = []
  user.days[day] = current
  return current
}

function migrate(user, nowIso) {
  let changed = false
  if (!user.days || typeof user.days !== 'object') {
    user.days = {}
    changed = true
  }
  const legacySpends = Array.isArray(user.spends) ? user.spends : []
  if (legacySpends.length) {
    for (const spend of legacySpends) {
      const day = dayKey(spend?.at) || dayKey(user.lastLoginAt) || dayKey(nowIso)
      if (!day) continue
      const bucket = dayFor(user, day)
      if (spend?.key && bucket.spends.some((item) => item.key === spend.key)) continue
      bucket.spends.push(spend)
    }
    user.spends = []
    changed = true
  }
  if (user.danmaku) {
    delete user.danmaku
    changed = true
  }
  for (const day of Object.values(user.days)) {
    if (!day || typeof day !== 'object') continue
    if (!Array.isArray(day.spends)) {
      day.spends = []
      changed = true
    }
    const before = JSON.stringify(day.danmaku || {})
    recount(day)
    if (JSON.stringify(day.danmaku) !== before) changed = true
  }
  return changed
}

function pruneUser(user, nowIso) {
  let changed = false
  if (!user.days || typeof user.days !== 'object') return false
  for (const day of Object.keys(user.days)) {
    if (!expired(day, nowIso)) continue
    delete user.days[day]
    changed = true
  }
  return changed
}

function presentDay(day, record) {
  const spends = [...(record.spends || [])].sort((left, right) => String(right.at || '').localeCompare(String(left.at || '')))
  const spent = spends.reduce((sum, item) => item.status === 'charged' ? addKk(sum, kkAmount(item.price) || 0) : sum, 0)
  return {
    day,
    lastLoginAt: record.lastLoginAt || '',
    loginBalance: kkAmount(record.loginBalance),
    spent,
    danmaku: { ...emptyDanmaku(), ...(record.danmaku || {}) },
    spends,
  }
}

function present(user) {
  const days = Object.entries(user.days || {})
    .filter(([, record]) => record && typeof record === 'object')
    .map(([day, record]) => presentDay(day, record))
    .sort((left, right) => String(right.day).localeCompare(String(left.day)))
  const spends = days.flatMap((day) => day.spends).sort((left, right) => String(right.at || '').localeCompare(String(left.at || '')))
  const danmaku = emptyDanmaku()
  for (const day of days) {
    for (const tier of TIERS) danmaku[tier] += Number(day.danmaku?.[tier]) || 0
  }
  const spent = days.reduce((sum, day) => addKk(sum, day.spent || 0), 0)
  return {
    id: user.id,
    nickname: user.nickname || '',
    avatarUrl: user.avatarUrl || '',
    lastLoginAt: user.lastLoginAt || '',
    loginBalance: kkAmount(user.loginBalance),
    spent,
    danmaku,
    spends,
    days,
  }
}

export function createViewerActivity({ file, now = () => new Date().toISOString() } = {}) {
  function read() {
    const value = file ? readJson(file, { users: {} }) : { users: {} }
    return value && typeof value === 'object' && value.users && typeof value.users === 'object'
      ? value
      : { users: {} }
  }

  function write(value) {
    if (file) writeJsonAtomic(file, value)
  }

  function sweep(data, stamp) {
    let changed = false
    for (const user of Object.values(data.users)) {
      if (!user || typeof user !== 'object') continue
      if (migrate(user, stamp)) changed = true
      if (pruneUser(user, stamp)) changed = true
    }
    if (changed) write(data)
    return data
  }

  function load(stamp = now()) {
    return sweep(read(), stamp)
  }

  function userFor(data, profile) {
    const id = String(profile?.id || profile?.playerId || '')
    if (!id) return null
    const current = data.users[id] && typeof data.users[id] === 'object' ? data.users[id] : emptyUser({ id })
    current.id = id
    if (profile?.nickname) current.nickname = String(profile.nickname)
    if (profile?.avatarUrl) current.avatarUrl = String(profile.avatarUrl)
    if (!current.days || typeof current.days !== 'object') current.days = {}
    data.users[id] = current
    return current
  }

  function findSpend(user, key) {
    if (!key) return null
    for (const record of Object.values(user.days || {})) {
      const found = (record?.spends || []).find((item) => item.key === key)
      if (found) return found
    }
    return null
  }

  return {
    recordLogin(profile) {
      const stamp = now()
      const data = load(stamp)
      const user = userFor(data, profile)
      if (!user) return
      user.lastLoginAt = stamp
      user.loginBalance = kkAmount(profile?.loginBalance)
      const day = dayFor(user, dayKey(stamp))
      day.lastLoginAt = stamp
      day.loginBalance = user.loginBalance
      write(data)
    },
    seed(players) {
      const data = load()
      let changed = false
      for (const profile of Array.isArray(players) ? players : []) {
        const id = String(profile?.id || '')
        if (!id || data.users[id]) continue
        data.users[id] = emptyUser(profile)
        changed = true
      }
      if (changed) write(data)
    },
    recordSpend(entry) {
      const stamp = now()
      const data = load(stamp)
      const user = userFor(data, { id: entry?.playerId, nickname: entry?.nickname })
      if (!user) return
      const key = String(entry?.key || '')
      const status = String(entry?.status || '')
      const existing = findSpend(user, key)
      if (existing) {
        existing.status = status || existing.status
        if (entry?.text) existing.text = String(entry.text)
        if (entry?.name) existing.name = String(entry.name)
        if (kkAmount(entry?.price) !== null) existing.price = kkAmount(entry.price)
        if (typeof entry?.tier === 'string') existing.tier = entry.tier
        existing.at = stamp
      } else {
        const day = dayFor(user, dayKey(stamp))
        const tier = typeof entry?.tier === 'string' ? entry.tier : ''
        day.spends.push({
          key,
          itemId: String(entry?.itemId || ''),
          name: String(entry?.name || ''),
          tier,
          price: kkAmount(entry?.price) ?? 0,
          text: String(entry?.text || ''),
          status,
          at: stamp,
        })
        recount(day)
      }
      write(data)
    },
    prune() {
      load()
    },
    list() {
      const data = load()
      const users = Object.values(data.users)
        .filter((user) => user && user.id)
        .map(present)
        .sort((left, right) => String(right.lastLoginAt || '').localeCompare(String(left.lastLoginAt || '')) || left.nickname.localeCompare(right.nickname, 'zh'))
      return { users }
    },
    get(id) {
      const user = load().users[String(id || '')]
      return user && user.id ? present(user) : null
    },
  }
}
