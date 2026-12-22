import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

export function createDanmakuPrefStore({ dataDir }) {
  const file = path.join(dataDir, 'danmakuPrefs.json')

  function load() {
    const value = readJson(file, { prefs: [] })
    return Array.isArray(value?.prefs) ? value.prefs : []
  }

  function saveAll(prefs) {
    writeJsonAtomic(file, { prefs })
  }

  function current(playerId) {
    const id = String(playerId || '')
    if (!id) return { itemId: '' }
    const found = load().find((item) => item?.playerId === id)
    return { itemId: typeof found?.itemId === 'string' ? found.itemId : '' }
  }

  function save(playerId, itemId) {
    const id = String(playerId || '').trim()
    if (!id) throw httpError(400, '找不到要保存的用户')
    const nextId = String(itemId || '').trim()
    const prefs = load().filter((item) => item?.playerId && item.playerId !== id)
    if (nextId) prefs.push({ playerId: id, itemId: nextId })
    saveAll(prefs)
    return { itemId: nextId }
  }

  return { current, save }
}
