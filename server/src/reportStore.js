import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { readJson, writeJsonAtomic } from './atomicJson.js'

function points(value) {
  return [...value].length
}

function httpError(status, message) {
  return Object.assign(new Error(message), { status })
}

export function createReportStore({ dataDir, now = () => Date.now() }) {
  const file = path.join(dataDir, 'reports.json')

  function load() {
    const value = readJson(file, { reports: [] })
    return Array.isArray(value?.reports) ? value.reports : []
  }

  function save(reports) {
    writeJsonAtomic(file, { reports })
  }

  function submit({ reporter, message, reason, hostName }) {
    const text = String(reason || '').trim()
    if (!text) throw httpError(400, '请填写举报理由')
    if (points(text) > 200) throw httpError(400, '举报理由不能超过 200 字')
    if (!message?.id) throw httpError(404, '这条弹幕已经不在了')
    const reports = load()
    reports.push({
      id: randomBytes(8).toString('hex'),
      status: 'pending',
      reason: text,
      messageId: message.id,
      playerId: String(message.playerId || ''),
      nickname: String(message.nickname || ''),
      text: String(message.text || ''),
      reporterId: String(reporter?.id || ''),
      reporterName: String(reporter?.nickname || ''),
      hostName: String(hostName || ''),
      createdAt: now(),
    })
    save(reports)
    return { ok: true }
  }

  function get(id) {
    return load().find((item) => item.id === id) || null
  }

  function markHandled(id, detail = {}) {
    const reports = load()
    const index = reports.findIndex((item) => item.id === id)
    if (index < 0) throw httpError(404, '这条举报已经不在了')
    reports[index] = {
      ...reports[index],
      status: 'handled',
      handledAt: now(),
      handledTarget: String(detail.target || ''),
      handledMinutes: Number(detail.minutes) || 0,
      handledName: String(detail.nickname || ''),
    }
    save(reports)
    return reports[index]
  }

  function adminList() {
    return load()
      .map((item, index) => ({ item, index }))
      .sort((left, right) => Number(right.item.createdAt || 0) - Number(left.item.createdAt || 0) || right.index - left.index)
      .map((entry) => entry.item)
  }

  return { submit, list: load, adminList, get, markHandled }
}
