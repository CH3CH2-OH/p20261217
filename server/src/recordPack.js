import fs from 'node:fs'
import path from 'node:path'
import { overlayPathFor, readOverlayTimeline } from './liveOverlayLog.js'

function looksLikeMp4(bytes) {
  return Buffer.isBuffer(bytes) && bytes.length >= 8 && bytes.toString('ascii', 4, 8) === 'ftyp'
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function videoPath(recordDir, id) {
  const root = path.resolve(recordDir)
  const full = path.resolve(root, ...String(id || '').split('/'))
  if (!full.startsWith(root + path.sep) && full !== root) return ''
  return full
}

function avatarName(avatarUrl) {
  const name = String(avatarUrl || '').replace(/^\/media\/avatars\//, '')
  if (!name || name.includes('..') || name.includes('/') || name.includes('\\')) return ''
  return name
}

function packOne({ recordDir, catalog, avatarDir, id }) {
  const files = []
  const missing = []
  const full = catalog.fileForAdmin(id) || videoPath(recordDir, id)
  if (!full || !fs.existsSync(full)) {
    missing.push(id)
    return { files, missing }
  }
  files.push({ name: id, path: full })
  const sidecar = overlayPathFor(full)
  if (fs.existsSync(sidecar)) {
    const timeline = readOverlayTimeline(full)
    const overlayId = id.replace(/\.[^.]+$/, '.overlay.json')
    if (!timeline) {
      missing.push(overlayId)
    } else {
      files.push({ name: overlayId, path: sidecar })
      const seen = new Set()
      for (const event of timeline.events) {
        const name = avatarName(event.avatarUrl)
        if (!name || seen.has(name)) continue
        seen.add(name)
        const avatarFile = path.join(avatarDir, name)
        const exportName = `avatars/${name}`
        if (!avatarDir || !fs.existsSync(avatarFile)) missing.push(exportName)
        else files.push({ name: exportName, path: avatarFile })
      }
    }
  }
  return { files, missing }
}

export function collectRecordPack({ recordDir, catalog, avatarDir = '', id = '' } = {}) {
  const pending = catalog.pendingBurns()
  const ids = id ? pending.filter((item) => item.id === id).map((item) => item.id) : pending.map((item) => item.id)
  if (id && ids.length === 0) {
    return { id, files: [], missing: [id] }
  }
  const files = []
  const missing = []
  const seen = new Set()
  for (const itemId of ids) {
    const pack = packOne({ recordDir, catalog, avatarDir, id: itemId })
    for (const file of pack.files) {
      if (seen.has(file.name)) continue
      seen.add(file.name)
      files.push(file)
    }
    missing.push(...pack.missing)
  }
  return { id: id || '', files, missing }
}

export function replaceBurnedMp4({ recordDir, catalog, id, bytes }) {
  if (!looksLikeMp4(bytes)) throw httpError(400, '只接受烧录后的 MP4')
  const source = catalog.fileForAdmin(id)
  if (!source) throw httpError(404, '没有这个录像')
  const nextId = id.toLowerCase().endsWith('.mp4') ? id : id.replace(/\.[^.]+$/, '.mp4')
  const dest = videoPath(recordDir, nextId)
  if (!dest) throw httpError(400, '录像编号不正确')
  const overlay = overlayPathFor(source)
  const hadOverlay = fs.existsSync(overlay)
  const temp = `${dest}.upload.mp4`
  try {
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(temp, bytes)
    if (fs.existsSync(dest) && path.resolve(dest) !== path.resolve(source)) fs.rmSync(dest)
    fs.renameSync(temp, dest)
    if (nextId !== id) catalog.replaceId(id, nextId)
    catalog.setAiMark(nextId)
    if (hadOverlay) catalog.setLiveOverlay(nextId)
    if (path.resolve(source) !== path.resolve(dest)) fs.rmSync(source, { force: true })
    try { fs.rmSync(overlay, { force: true }) } catch { /* 时间线删不掉时回放仍指向已替换的 MP4 */ }
    const nextOverlay = overlayPathFor(dest)
    if (nextOverlay !== overlay) {
      try { fs.rmSync(nextOverlay, { force: true }) } catch { /* 同上 */ }
    }
    return nextId
  } catch (error) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 半成品可以下次覆盖 */ }
    if (path.resolve(dest) !== path.resolve(source)) {
      try { fs.rmSync(dest, { force: true }) } catch { /* 失败时丢掉未完成的替换文件 */ }
    }
    throw error.status ? error : httpError(500, '替换烧录回放失败')
  }
}
