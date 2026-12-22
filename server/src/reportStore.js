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

  function submit({ reporter, message, reason }) {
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
      nickname: String(message.nickname || ''),
      text: String(message.text || ''),
      reporterId: String(reporter?.id || ''),
      reporterName: String(reporter?.nickname || ''),
      createdAt: now(),
    })
    writeJsonAtomic(file, { reports })
    return { ok: true }
  }

  return { submit, list: load }
}
