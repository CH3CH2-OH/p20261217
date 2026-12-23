import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { isPrivateHost } from './origins.js'

const PUBLIC_PREFIX = '/media/avatars/'
const MAX_BYTES = 2 * 1024 * 1024
const TYPES = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
}
const FILE_NAME = /^[a-f0-9]{64}\.(jpg|png|webp|gif)$/

function headerValue(headers, name) {
  if (!headers) return ''
  if (typeof headers.get === 'function') return String(headers.get(name) || '')
  return String(headers[name] || headers[name.toLowerCase()] || '')
}

function publicFileName(value) {
  const text = String(value || '')
  if (!text.startsWith(PUBLIC_PREFIX)) return ''
  return text.slice(PUBLIC_PREFIX.length)
}

export function createAvatarStore({ dir, fetch: fetchImpl = globalThis.fetch } = {}) {
  const root = path.resolve(dir)
  fs.mkdirSync(root, { recursive: true })

  function fileForPublic(id) {
    const name = String(id || '')
    if (!FILE_NAME.test(name)) return null
    const file = path.resolve(root, name)
    if (path.dirname(file) !== root) return null
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null
    return file
  }

  function existingLocal(value) {
    const name = publicFileName(value)
    return name && fileForPublic(name) ? `${PUBLIC_PREFIX}${name}` : ''
  }

  async function localize(raw) {
    const value = String(raw || '').trim()
    if (!value) return ''
    if (value.startsWith(PUBLIC_PREFIX)) return existingLocal(value)
    if (value.startsWith('data:image/')) return value
    let url
    try {
      url = new URL(value)
    } catch {
      return ''
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    if (url.username || url.password) return ''
    if (isPrivateHost(url.hostname)) return ''
    const key = createHash('sha256').update(url.href).digest('hex')
    for (const ext of Object.values(TYPES)) {
      const existing = fileForPublic(`${key}${ext}`)
      if (existing) return `${PUBLIC_PREFIX}${key}${ext}`
    }
    try {
      const response = await fetchImpl(url.href, { redirect: 'follow' })
      if (!response?.ok) return ''
      const finalUrl = response.url ? new URL(response.url) : url
      if (finalUrl.protocol !== 'http:' && finalUrl.protocol !== 'https:') return ''
      if (isPrivateHost(finalUrl.hostname)) return ''
      const type = headerValue(response.headers, 'content-type').split(';')[0].trim().toLowerCase()
      const ext = TYPES[type]
      if (!ext) return ''
      const body = Buffer.from(await response.arrayBuffer())
      if (!body.length || body.length > MAX_BYTES) return ''
      const name = `${key}${ext}`
      const file = path.join(root, name)
      fs.writeFileSync(file, body)
      return `${PUBLIC_PREFIX}${name}`
    } catch {
      return ''
    }
  }

  return { localize, fileForPublic }
}
