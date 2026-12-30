import { randomBytes } from 'node:crypto'
import net from 'node:net'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { isPrivateHost } from './origins.js'

export function normalizeAdminIp(value) {
  const ip = String(value || '').trim()
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip
}

export function isLocalAdminIp(value) {
  const ip = normalizeAdminIp(value)
  return ip === '127.0.0.1' || ip === '::1'
}

export function isAdminIp(value) {
  return net.isIP(normalizeAdminIp(value)) !== 0
}

function defaultPath() {
  return `/m/${randomBytes(12).toString('hex')}`
}

function fail(message) {
  throw Object.assign(new Error(message), { status: 400 })
}

export function createAdminAccess({ file, randomPath = defaultPath, allowPrivateLan = false }) {
  function read() {
    const raw = readJson(file, null)
    const savedPath = typeof raw?.path === 'string' && /^\/m\/[0-9a-f]{24}$/.test(raw.path) ? raw.path : ''
    const allowIps = Array.isArray(raw?.allowIps)
      ? [...new Set(raw.allowIps.map(normalizeAdminIp).filter((ip) => isAdminIp(ip) && !isLocalAdminIp(ip)))]
      : []
    if (savedPath) return { path: savedPath, allowIps }
    const next = { path: randomPath(), allowIps }
    writeJsonAtomic(file, next)
    return next
  }
  function write(next) {
    writeJsonAtomic(file, next)
    return next
  }
  read()
  return {
    path() {
      return read().path
    },
    allowIps() {
      return read().allowIps
    },
    allowed(ip) {
      const value = normalizeAdminIp(ip)
      if (isLocalAdminIp(value)) return true
      if (read().allowIps.includes(value)) return true
      return allowPrivateLan && isPrivateHost(value)
    },
    saveAllowIps(allowIps, currentIp) {
      if (!Array.isArray(allowIps)) fail('请填写 IP')
      const next = []
      for (const item of allowIps) {
        const ip = normalizeAdminIp(item)
        if (!ip) fail('请填写 IP')
        if (!isAdminIp(ip)) fail('IP 不正确')
        if (isLocalAdminIp(ip) || next.includes(ip)) continue
        next.push(ip)
      }
      const current = normalizeAdminIp(currentIp)
      if (!isLocalAdminIp(current) && read().allowIps.includes(current) && !next.includes(current)) {
        fail('不能删除当前访问 IP')
      }
      return write({ path: read().path, allowIps: next }).allowIps
    },
    snapshot(currentIp, lockedIps = []) {
      return {
        path: this.path(),
        allowIps: this.allowIps(),
        currentIp: normalizeAdminIp(currentIp),
        lockedIps: [...lockedIps],
      }
    },
  }
}
