import { isLocalAdminIp, normalizeAdminIp } from './adminAccess.js'

export function createAdminLockout() {
  const states = new Map()
  function stateFor(ip) {
    const key = normalizeAdminIp(ip)
    if (!states.has(key)) states.set(key, { fails: 0, locked: false })
    return states.get(key)
  }
  return {
    fail(ip) {
      if (isLocalAdminIp(ip)) return
      const state = stateFor(ip)
      if (state.locked) return
      state.fails += 1
      if (state.fails >= 5) state.locked = true
    },
    succeed(ip) {
      states.delete(normalizeAdminIp(ip))
    },
    locked(ip) {
      if (isLocalAdminIp(ip)) return false
      return Boolean(states.get(normalizeAdminIp(ip))?.locked)
    },
    lockedIps() {
      return [...states.entries()].filter(([, state]) => state.locked).map(([ip]) => ip)
    },
    unlock(ip) {
      states.delete(normalizeAdminIp(ip))
    },
  }
}
