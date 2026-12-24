import fs from 'node:fs'
import path from 'node:path'
import { overlayPathFor, readOverlayTimeline } from './liveOverlayLog.js'

function avatarName(avatarUrl) {
  const name = String(avatarUrl || '').replace(/^\/media\/avatars\//, '')
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) return ''
  return name
}

export function describeRecordExport({ catalog, avatarDir = '', id = '' } = {}) {
  const full = catalog?.fileForAdmin(id)
  const files = []
  const missing = []
  if (!full) {
    return { id, overlay: false, files, missing: [id] }
  }
  const videoName = path.basename(id)
  files.push({
    kind: 'video',
    name: videoName,
    url: `/api/admin/recordings/file/${encodeURIComponent(id)}`,
  })
  const overlayFile = overlayPathFor(full)
  const overlayName = videoName.replace(/\.[^.]+$/, '.overlay.json')
  if (!fs.existsSync(overlayFile)) {
    missing.push(overlayName)
    return { id, overlay: false, files, missing }
  }
  const timeline = readOverlayTimeline(full)
  if (!timeline) {
    missing.push(overlayName)
    return { id, overlay: false, files, missing }
  }
  files.push({
    kind: 'overlay',
    name: overlayName,
    url: `/api/admin/recordings/overlay/${encodeURIComponent(id)}`,
  })
  const seen = new Set()
  for (const event of timeline.events) {
    const name = avatarName(event.avatarUrl)
    if (!name || seen.has(name)) continue
    seen.add(name)
    const avatarFile = path.join(avatarDir, name)
    if (!avatarDir || !fs.existsSync(avatarFile)) missing.push(name)
    else {
      files.push({
        kind: 'avatar',
        name,
        url: `/api/admin/recordings/avatar/${encodeURIComponent(name)}`,
      })
    }
  }
  return { id, overlay: true, files, missing }
}

export function overlayFileForAdmin(catalog, id) {
  const full = catalog?.fileForAdmin(id)
  if (!full) return null
  const overlay = overlayPathFor(full)
  return fs.existsSync(overlay) ? overlay : null
}

export function avatarFileForAdmin(avatarDir, name) {
  const safe = avatarName(`/media/avatars/${name}`)
  if (!safe || !avatarDir) return null
  const file = path.join(avatarDir, safe)
  return fs.existsSync(file) ? file : null
}
