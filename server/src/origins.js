export function isPrivateHost(hostname) {
  const host = String(hostname || '').replace(/^\[|\]$/g, '').toLowerCase()
  if (host === 'localhost' || host.endsWith('.local')) return true
  if (host === '::1' || host.startsWith('fe80:')) return true
  if (/^f[cd][0-9a-f:]*$/.test(host)) return true
  const v4 = host.startsWith('::ffff:') ? host.slice('::ffff:'.length) : host
  const parts = v4.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts
  if (a === 10 || a === 127) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 169 && b === 254) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  return false
}

export function isAllowedOrigin(origin, allowedOrigins = []) {
  if (!origin) return true
  if (allowedOrigins.includes(origin)) return true
  let url
  try { url = new URL(origin) } catch { return false }
  if (url.username || url.password) return false
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
  return isPrivateHost(url.hostname)
}
