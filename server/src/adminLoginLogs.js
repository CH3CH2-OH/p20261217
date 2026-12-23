import { readJson, writeJsonAtomic } from './atomicJson.js'

const LIMIT = 200

function normalizeIp(value) {
  const ip = String(value || '').trim()
  return ip.startsWith('::ffff:') ? ip.slice('::ffff:'.length) : ip
}

export function loginIp(req) {
  const remote = normalizeIp(req.socket?.remoteAddress)
  const forwarded = typeof req.headers?.['x-forwarded-for'] === 'string'
    ? normalizeIp(req.headers['x-forwarded-for'].split(',')[0])
    : ''
  if (forwarded && (remote === '127.0.0.1' || remote === '::1')) return forwarded
  return remote
}

export function createAdminLoginLogs({ file, now = () => new Date().toISOString() }) {
  function read() {
    const raw = readJson(file, [])
    return Array.isArray(raw) ? raw : []
  }
  return {
    list() {
      return read()
    },
    record({ username, ok, ip, at }) {
      const logs = [{
        username: String(username || '').trim(),
        ok: Boolean(ok),
        ip: String(ip || ''),
        at: at || now(),
      }, ...read()].slice(0, LIMIT)
      writeJsonAtomic(file, logs)
      return logs
    },
  }
}
