import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { overlayPathFor } from './liveOverlayLog.js'

const VIDEO_EXT = new Set(['.flv', '.mp4', '.webm', '.mov'])

function walk(dir, root, files) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, files)
    else if (entry.isFile() && VIDEO_EXT.has(path.extname(entry.name).toLowerCase())) {
      files.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

function roleParts(id) {
  const match = /^roles\/([^/]+)\/([^/]+)$/.exec(id)
  if (!match) return null
  return { roleId: match[1], name: match[2] }
}

export function createRecordingCatalog({ recordDir, choicesFile }) {
  const root = path.resolve(recordDir)

  function choices() {
    const value = readJson(choicesFile, { shown: [], titles: {}, marked: [], overlays: [] })
    const shown = new Set(Array.isArray(value.shown) ? value.shown.filter((item) => typeof item === 'string') : [])
    const titles = value.titles && typeof value.titles === 'object' ? value.titles : {}
    const marked = new Set(Array.isArray(value.marked) ? value.marked.filter((item) => typeof item === 'string') : [])
    const overlays = new Set(Array.isArray(value.overlays) ? value.overlays.filter((item) => typeof item === 'string') : [])
    return { shown, titles, marked, overlays }
  }

  function saveChoices(shown, titles, marked = choices().marked, overlays = choices().overlays) {
    const clean = {}
    for (const [id, title] of Object.entries(titles || {})) {
      if (typeof title === 'string' && title) clean[id] = title
    }
    writeJsonAtomic(choicesFile, { shown: [...shown], titles: clean, marked: [...marked], overlays: [...overlays] })
  }

  function roleIndexPath(roleId) {
    return path.join(root, 'roles', roleId, 'index.json')
  }

  function readRoleIndex(roleId) {
    const value = readJson(roleIndexPath(roleId), { items: {} })
    return value.items && typeof value.items === 'object' ? value.items : {}
  }

  function writeRoleIndex(roleId, items) {
    fs.mkdirSync(path.join(root, 'roles', roleId), { recursive: true })
    writeJsonAtomic(roleIndexPath(roleId), { items })
  }

  function mp4Seconds(full) {
    try {
      const stat = fs.statSync(full)
      if (stat.size < 32) return 0
      const fd = fs.openSync(full, 'r')
      try {
        const scan = (start, end) => {
          let offset = start
          while (offset + 8 <= end) {
            const header = Buffer.alloc(8)
            if (fs.readSync(fd, header, 0, 8, offset) < 8) return 0
            let size = header.readUInt32BE(0)
            const type = header.toString('ascii', 4, 8)
            let headerSize = 8
            if (size === 1) {
              const large = Buffer.alloc(8)
              if (fs.readSync(fd, large, 0, 8, offset + 8) < 8) return 0
              size = Number(large.readBigUInt64BE(0))
              headerSize = 16
            } else if (size === 0) {
              size = end - offset
            }
            if (size < headerSize || offset + size > end) return 0
            if (type === 'moov') {
              const nested = scan(offset + headerSize, offset + size)
              if (nested) return nested
            }
            if (type === 'mvhd') {
              const body = Buffer.alloc(32)
              if (fs.readSync(fd, body, 0, 32, offset + headerSize) < 20) return 0
              const version = body[0]
              const timescale = version === 1 ? body.readUInt32BE(20) : body.readUInt32BE(12)
              const duration = version === 1 ? Number(body.readBigUInt64BE(24)) : body.readUInt32BE(16)
              if (!timescale) return 0
              return Math.round(duration / timescale)
            }
            offset += size
          }
          return 0
        }
        return scan(0, stat.size)
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      return 0
    }
  }

  function videoSeconds(full, ext) {
    return ext.toLowerCase() === '.flv' ? flvSeconds(full) : ext.toLowerCase() === '.mp4' ? mp4Seconds(full) : 0
  }

  function flvSeconds(full) {
    try {
      const stat = fs.statSync(full)
      if (stat.size < 13 + 15) return 0
      const fd = fs.openSync(full, 'r')
      try {
        const mark = Buffer.alloc(3)
        fs.readSync(fd, mark, 0, 3, 0)
        if (mark.toString() !== 'FLV') return 0
        const tail = Buffer.alloc(4)
        fs.readSync(fd, tail, 0, 4, stat.size - 4)
        const tagSize = tail.readUInt32BE(0)
        const tagStart = stat.size - 4 - tagSize
        if (tagSize < 11 || tagStart < 13) return 0
        const header = Buffer.alloc(8)
        if (fs.readSync(fd, header, 0, 8, tagStart) < 8) return 0
        const timestamp = ((header[7] << 24) | (header[4] << 16) | (header[5] << 8) | header[6]) >>> 0
        return Math.round(timestamp / 1000)
      } finally {
        fs.closeSync(fd)
      }
    } catch {
      return 0
    }
  }

  function resolveSafe(id) {
    if (typeof id !== 'string' || id.includes('..') || id.startsWith('/') || id.includes('\\')) return null
    if (!VIDEO_EXT.has(path.extname(id).toLowerCase())) return null
    const full = path.resolve(root, ...id.split('/'))
    if (full !== root && !full.startsWith(root + path.sep)) return null
    return full
  }

  function describe(id) {
    const full = resolveSafe(id)
    const stat = fs.statSync(full)
    const ext = path.extname(id)
    const stamp = Number(path.basename(id, ext))
    const parts = roleParts(id)
    if (parts) {
      const item = readRoleIndex(parts.roleId)[parts.name] || {}
      return {
        id,
        roleId: parts.roleId,
        group: 'role',
        source: item.source === 'upload' ? 'upload' : 'record',
        startedAt: typeof item.startedAt === 'string' && item.startedAt
          ? item.startedAt
          : (Number.isFinite(stamp) && stamp > 0 ? new Date(stamp).toISOString() : stat.mtime.toISOString()),
        size: stat.size,
        seconds: videoSeconds(full, ext),
        title: typeof item.title === 'string' ? item.title : '',
        shown: item.shown === true,
      }
    }
    const saved = choices()
    return {
      id,
      roleId: '',
      group: 'uncategorized',
      source: 'record',
      startedAt: Number.isFinite(stamp) && stamp > 0 ? new Date(stamp).toISOString() : stat.mtime.toISOString(),
      size: stat.size,
      seconds: videoSeconds(full, path.extname(id)),
      title: typeof saved.titles[id] === 'string' ? saved.titles[id] : '',
      shown: saved.shown.has(id),
    }
  }

  function listed() {
    const files = []
    walk(root, root, files)
    return files.map((id) => describe(id)).sort((left, right) => right.startedAt.localeCompare(left.startedAt))
  }

  function requireFile(id) {
    const full = resolveSafe(id)
    if (!full || !fs.existsSync(full)) throw httpError(404, '没有这个录像')
    return full
  }

  return {
    recordDir: root,
    list() {
      return listed()
    },
    listRole(roleId) {
      const id = typeof roleId === 'string' ? roleId : ''
      if (!id || id.includes('..') || id.includes('/') || id.includes('\\')) return []
      const files = []
      walk(path.join(root, 'roles', id), root, files)
      return files.map((item) => describe(item)).sort((left, right) => right.startedAt.localeCompare(left.startedAt))
    },
    library(roles) {
      const known = Array.isArray(roles) ? roles : []
      const knownIds = new Set(known.map((role) => role.id))
      const items = listed().filter((item) => item.source !== 'upload' && !this.isBurned(item.id))
      const groups = []
      for (const role of known) {
        const recordings = items.filter((item) => item.roleId === role.id)
        if (recordings.length) groups.push({ id: role.id, name: role.name, kind: 'role', recordings })
      }
      const deleted = items.filter((item) => item.roleId && !knownIds.has(item.roleId)).map((item) => ({ ...item, group: 'deleted' }))
      if (deleted.length) groups.push({ id: 'deleted', name: '已删除角色', kind: 'deleted', recordings: deleted })
      const leftover = items.filter((item) => item.group === 'uncategorized')
      if (leftover.length) groups.push({ id: 'uncategorized', name: '未分类', kind: 'uncategorized', recordings: leftover })
      return { groups }
    },
    isBurned(id) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full) || !id.toLowerCase().endsWith('.mp4')) return false
      if (!this.hasAiMark(id)) return false
      if (fs.existsSync(overlayPathFor(full)) && !this.hasLiveOverlay(id)) return false
      return true
    },
    pendingBurns() {
      return listed().filter((item) => !this.isBurned(item.id))
    },
    publicReplays(roleId) {
      const items = roleId ? this.listRole(roleId) : []
      return items.filter((item) => item.shown && this.isBurned(item.id)).map((item) => ({
        id: item.id,
        url: `/media/recordings/${encodeURIComponent(item.id)}`,
        startedAt: item.startedAt,
        title: item.title,
        seconds: item.seconds,
        kind: item.id.toLowerCase().endsWith('.flv') ? 'flv' : 'file',
      }))
    },
    setShown(id, shown) {
      requireFile(id)
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        items[parts.name] = { ...(items[parts.name] || {}), shown: shown === true, source: items[parts.name]?.source === 'upload' ? 'upload' : 'record' }
        writeRoleIndex(parts.roleId, items)
        return this.list()
      }
      const saved = choices()
      if (shown) saved.shown.add(id)
      else saved.shown.delete(id)
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
      return this.list()
    },
    setTitle(id, title) {
      requireFile(id)
      const value = typeof title === 'string' ? title.trim() : ''
      if ([...value].length > 32) throw httpError(400, '标题不能超过 32 个字')
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        items[parts.name] = { ...(items[parts.name] || {}), title: value, source: items[parts.name]?.source === 'upload' ? 'upload' : 'record' }
        writeRoleIndex(parts.roleId, items)
        return this.list()
      }
      const saved = choices()
      if (value) saved.titles[id] = value
      else delete saved.titles[id]
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
      return this.list()
    },
    remove(id) {
      const full = requireFile(id)
      const stat = fs.statSync(full)
      if (id.startsWith('live/') && stat.size === 0) throw httpError(409, '录像正在使用，暂时不能删除')
      try {
        fs.rmSync(full)
      } catch {
        throw httpError(409, '录像正在使用，暂时不能删除')
      }
      try { fs.rmSync(overlayPathFor(full), { force: true }) } catch { /* 时间线删不掉不影响录像删除结果 */ }
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        delete items[parts.name]
        writeRoleIndex(parts.roleId, items)
        return this.list()
      }
      const saved = choices()
      saved.shown.delete(id)
      delete saved.titles[id]
      saved.marked.delete(id)
      saved.overlays.delete(id)
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
      return this.list()
    },
    fileForPublic(id, roleId) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full)) return null
      const item = listed().find((entry) => entry.id === id)
      if (!item || item.shown !== true) return null
      if (!this.isBurned(id)) return null
      if (!roleId || item.roleId !== roleId) return null
      return full
    },
    fileForAdmin(id) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full)) return null
      return full
    },
    replaceId(fromId, toId) {
      const from = resolveSafe(fromId)
      const to = resolveSafe(toId)
      if (!from || !to || !fs.existsSync(to)) throw httpError(404, '没有这个录像')
      const fromParts = roleParts(fromId)
      const toParts = roleParts(toId)
      if (fromParts && toParts && fromParts.roleId === toParts.roleId) {
        const items = readRoleIndex(fromParts.roleId)
        items[toParts.name] = items[toParts.name] || items[fromParts.name] || {
          title: '',
          shown: false,
          source: 'record',
          startedAt: new Date().toISOString(),
        }
        delete items[fromParts.name]
        writeRoleIndex(fromParts.roleId, items)
        return this.list()
      }
      const saved = choices()
      if (saved.shown.has(fromId)) {
        saved.shown.delete(fromId)
        saved.shown.add(toId)
      }
      if (typeof saved.titles[fromId] === 'string') {
        saved.titles[toId] = saved.titles[fromId]
        delete saved.titles[fromId]
      }
      if (saved.marked.has(fromId)) {
        saved.marked.delete(fromId)
        saved.marked.add(toId)
      }
      if (saved.overlays.has(fromId)) {
        saved.overlays.delete(fromId)
        saved.overlays.add(toId)
      }
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
      return this.list()
    },
    hasAiMark(id) {
      const parts = roleParts(id)
      if (parts) return readRoleIndex(parts.roleId)[parts.name]?.aiMark === true
      return choices().marked.has(id)
    },
    setAiMark(id) {
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        items[parts.name] = { ...(items[parts.name] || {}), aiMark: true, source: items[parts.name]?.source === 'upload' ? 'upload' : 'record' }
        writeRoleIndex(parts.roleId, items)
        return
      }
      const saved = choices()
      saved.marked.add(id)
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
    },
    hasLiveOverlay(id) {
      const parts = roleParts(id)
      if (parts) return readRoleIndex(parts.roleId)[parts.name]?.liveOverlay === true
      return choices().overlays.has(id)
    },
    setLiveOverlay(id) {
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        items[parts.name] = { ...(items[parts.name] || {}), liveOverlay: true, source: items[parts.name]?.source === 'upload' ? 'upload' : 'record' }
        writeRoleIndex(parts.roleId, items)
        return
      }
      const saved = choices()
      saved.overlays.add(id)
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
    },
    importClip({ id, bytes }) {
      const full = resolveSafe(id)
      if (!full) throw httpError(400, '录像编号不正确')
      if (!Buffer.isBuffer(bytes) || !bytes.length) throw httpError(400, '缺少视频文件')
      if (bytes.length > 512 * 1024 * 1024) throw httpError(400, '视频需小于 512MB')
      fs.mkdirSync(path.dirname(full), { recursive: true })
      fs.writeFileSync(full, bytes)
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        items[parts.name] = {
          ...(items[parts.name] || {}),
          title: items[parts.name]?.title || '',
          shown: items[parts.name]?.shown === true,
          source: items[parts.name]?.source === 'upload' ? 'upload' : 'record',
          startedAt: items[parts.name]?.startedAt || new Date().toISOString(),
        }
        writeRoleIndex(parts.roleId, items)
      }
      return this.list().find((item) => item.id === id) || { id }
    },
    upload(roleId, { filename, bytes }) {
      const ext = path.extname(String(filename || '')).slice(1).toLowerCase()
      if (!['mp4', 'webm', 'flv', 'mov'].includes(ext)) throw httpError(400, '只接受 mp4、webm、flv、mov')
      if (!Buffer.isBuffer(bytes) || bytes.length > 512 * 1024 * 1024) throw httpError(400, '视频需小于 512MB')
      if (!roleId || roleId.includes('..') || roleId.includes('/') || roleId.includes('\\')) throw httpError(400, '角色不正确')
      const name = `${Date.now()}.${ext}`
      const dir = path.join(root, 'roles', roleId)
      fs.mkdirSync(dir, { recursive: true })
      fs.writeFileSync(path.join(dir, name), bytes)
      const items = readRoleIndex(roleId)
      items[name] = { title: '', shown: false, source: 'upload', startedAt: new Date().toISOString() }
      writeRoleIndex(roleId, items)
      const id = `roles/${roleId}/${name}`
      if (ext === 'mp4') this.setAiMark(id)
      return this.listRole(roleId).find((item) => item.id === id)
    },
    rootDir() {
      return root
    },
    archiveFinished({ streamKey, roleId, since }) {
      const dir = path.join(root, 'live', String(streamKey || ''))
      if (!streamKey || !fs.existsSync(dir)) return this.list()
      const started = Number(since)
      for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.flv')) continue
        const from = path.join(dir, name)
        if (!roleId) continue
        const stamp = Number(path.basename(name, '.flv'))
        if (Number.isFinite(started) && started > 0 && Number.isFinite(stamp) && stamp < started) continue
        try {
          if (fs.statSync(from).size === 0) continue
        } catch {
          continue
        }
        const destDir = path.join(root, 'roles', roleId)
        const dest = path.join(destDir, name)
        try {
          fs.mkdirSync(destDir, { recursive: true })
          if (fs.existsSync(dest)) throw new Error('exists')
          fs.renameSync(from, dest)
          const overlayFrom = overlayPathFor(from)
          const overlayDest = overlayPathFor(dest)
          if (fs.existsSync(overlayFrom) && !fs.existsSync(overlayDest)) {
            try { fs.renameSync(overlayFrom, overlayDest) } catch { /* 时间线留在临时目录时，转换按录像旁边的文件查找 */ }
          }
          const items = readRoleIndex(roleId)
          const stamp = Number(path.basename(name, '.flv'))
          items[name] = {
            title: '',
            shown: false,
            source: 'record',
            startedAt: new Date(Number.isFinite(stamp) && stamp > 0 ? stamp : Date.now()).toISOString(),
          }
          writeRoleIndex(roleId, items)
        } catch {
          /* 留在临时目录，回放库列为未分类 */
        }
      }
      return this.list()
    },
  }
}
