import fs from 'node:fs'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

function walk(dir, root, files) {
  if (!fs.existsSync(dir)) return
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, files)
    else if (entry.isFile() && entry.name.endsWith('.flv')) {
      files.push(path.relative(root, full).split(path.sep).join('/'))
    }
  }
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

export function createRecordingCatalog({ recordDir, choicesFile }) {
  const root = path.resolve(recordDir)

  function choices() {
    const value = readJson(choicesFile, { shown: [], titles: {} })
    const shown = new Set(Array.isArray(value.shown) ? value.shown.filter((item) => typeof item === 'string') : [])
    const titles = value.titles && typeof value.titles === 'object' ? value.titles : {}
    return { shown, titles }
  }

  function saveChoices(shown, titles) {
    const clean = {}
    for (const [id, title] of Object.entries(titles || {})) {
      if (typeof title === 'string' && title) clean[id] = title
    }
    writeJsonAtomic(choicesFile, { shown: [...shown], titles: clean })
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
    if (typeof id !== 'string' || !id.endsWith('.flv') || id.includes('..') || id.startsWith('/') || id.includes('\\')) return null
    const full = path.resolve(root, ...id.split('/'))
    if (full !== root && !full.startsWith(root + path.sep)) return null
    return full
  }

  function describe(id, shown, titles) {
    const full = resolveSafe(id)
    const stat = fs.statSync(full)
    const stamp = Number(path.basename(id, '.flv'))
    const title = typeof titles[id] === 'string' ? titles[id] : ''
    return {
      id,
      startedAt: Number.isFinite(stamp) && stamp > 0 ? new Date(stamp).toISOString() : stat.mtime.toISOString(),
      size: stat.size,
      seconds: flvSeconds(full),
      title,
      shown: shown.has(id),
    }
  }

  return {
    list() {
      const files = []
      walk(root, root, files)
      const saved = choices()
      return files.map((id) => describe(id, saved.shown, saved.titles)).sort((left, right) => right.startedAt.localeCompare(left.startedAt))
    },
    publicReplays() {
      return this.list().filter((item) => item.shown).map((item) => ({
        id: item.id,
        url: `/media/recordings/${encodeURIComponent(item.id)}`,
        startedAt: item.startedAt,
        title: item.title,
        seconds: item.seconds,
      }))
    },
    setShown(id, shown) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full)) throw httpError(404, '没有这个录像')
      const saved = choices()
      if (shown) saved.shown.add(id)
      else saved.shown.delete(id)
      saveChoices(saved.shown, saved.titles)
      return this.list()
    },
    setTitle(id, title) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full)) throw httpError(404, '没有这个录像')
      const value = typeof title === 'string' ? title.trim() : ''
      if ([...value].length > 32) throw httpError(400, '标题不能超过 32 个字')
      const saved = choices()
      if (value) saved.titles[id] = value
      else delete saved.titles[id]
      saveChoices(saved.shown, saved.titles)
      return this.list()
    },
    remove(id) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full)) throw httpError(404, '没有这个录像')
      try {
        fs.rmSync(full)
      } catch {
        throw httpError(409, '录像正在使用，暂时不能删除')
      }
      const saved = choices()
      saved.shown.delete(id)
      delete saved.titles[id]
      saveChoices(saved.shown, saved.titles)
      return this.list()
    },
    fileForPublic(id) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full) || !choices().shown.has(id)) return null
      return full
    },
  }
}
