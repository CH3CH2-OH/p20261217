import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'
import { muteNotice } from './muteCopy.js'

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

export function createMuteStore({ dataDir, now = () => Date.now() }) {
  const file = path.join(dataDir, 'mutes.json')

  function load() {
    const value = readJson(file, { mutes: [] })
    return Array.isArray(value?.mutes) ? value.mutes : []
  }

  function save(mutes) {
    writeJsonAtomic(file, { mutes })
  }

  function active(mutes = load()) {
    const stamp = now()
    return mutes.filter((item) => Number(item?.until) > stamp && item?.playerId)
  }

  function current(playerId) {
    const id = String(playerId || '')
    if (!id) return { muted: false }
    const found = active().find((item) => item.playerId === id)
    if (!found) return { muted: false }
    const remainMs = Math.max(0, found.until - now())
    return {
      muted: true,
      until: found.until,
      remainMs,
      minutes: found.minutes,
      nickname: found.nickname || '',
      reason: found.reason || '',
      playerId: found.playerId,
      notice: muteNotice(remainMs),
    }
  }

  function mute({ playerId, nickname, minutes, reportId }) {
    const id = String(playerId || '').trim()
    if (!id) throw httpError(400, '找不到要限制的用户')
    const duration = Number(minutes)
    if (!Number.isInteger(duration) || duration < 1 || duration > 10080) {
      throw httpError(400, '限制时长需为 1 到 10080 分钟')
    }
    const stamp = now()
    const until = stamp + duration * 60 * 1000
    const mutes = active()
    const index = mutes.findIndex((item) => item.playerId === id)
    const next = {
      playerId: id,
      nickname: String(nickname || ''),
      minutes: duration,
      until: index >= 0 ? Math.max(mutes[index].until, until) : until,
      reportId: String(reportId || ''),
      reason: '因发言不当，被其他用户举报弹幕',
      createdAt: stamp,
    }
    if (index >= 0) mutes[index] = next
    else mutes.push(next)
    save(mutes)
    return current(id)
  }

  function unmute(playerId) {
    const id = String(playerId || '').trim()
    const mutes = active()
    if (!mutes.some((item) => item.playerId === id)) throw httpError(404, '没有这条限制')
    save(mutes.filter((item) => item.playerId !== id))
    return { ok: true }
  }

  function list() {
    return active().map((item) => ({
      ...item,
      remainMs: Math.max(0, Number(item.until) - now()),
    }))
  }

  return { current, mute, unmute, list }
}
