import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createReportStore } from '../src/reportStore.js'

function store() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'reports-'))
  return { dataDir, reports: createReportStore({ dataDir, now: () => 1000 }) }
}

test('a filled report is saved as pending', () => {
  const { dataDir, reports } = store()
  const result = reports.submit({
    reporter: { id: 'p1', nickname: '甲' },
    message: { id: 'm1', playerId: 'p2', nickname: '小北', text: '晚上好！' },
    reason: '这条弹幕包含违规内容。',
    hostName: 'Aster',
  })
  assert.deepEqual(result, { ok: true })
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'reports.json'), 'utf8'))
  assert.equal(saved.reports.length, 1)
  assert.equal(saved.reports[0].status, 'pending')
  assert.equal(saved.reports[0].messageId, 'm1')
  assert.equal(saved.reports[0].playerId, 'p2')
  assert.equal(saved.reports[0].nickname, '小北')
  assert.equal(saved.reports[0].text, '晚上好！')
  assert.equal(saved.reports[0].reason, '这条弹幕包含违规内容。')
  assert.equal(saved.reports[0].reporterId, 'p1')
  assert.equal(saved.reports[0].reporterName, '甲')
  assert.equal(saved.reports[0].hostName, 'Aster')
})

test('admin list shows newest reports first and can mark one handled', () => {
  const { reports } = store()
  reports.submit({
    reporter: { id: 'p1', nickname: '甲' },
    message: { id: 'm1', playerId: 'p2', nickname: '小北', text: '晚上好！' },
    reason: '第一条',
    hostName: 'Aster',
  })
  reports.submit({
    reporter: { id: 'p3', nickname: '乙' },
    message: { id: 'm2', playerId: 'p4', nickname: '阿南', text: '来啦' },
    reason: '第二条',
    hostName: 'Aster',
  })
  const listed = reports.adminList()
  assert.equal(listed[0].reason, '第二条')
  const handled = reports.markHandled(listed[0].id, { target: 'reported', minutes: 10, nickname: '阿南' })
  assert.equal(handled.status, 'handled')
  assert.equal(handled.handledTarget, 'reported')
  assert.equal(handled.handledMinutes, 10)
})

test('an empty report reason is rejected', () => {
  const { reports } = store()
  assert.throws(() => reports.submit({
    reporter: { id: 'p1', nickname: '甲' },
    message: { id: 'm1', nickname: '小北', text: '晚上好！' },
    reason: '   ',
  }), /请填写举报理由/)
})
