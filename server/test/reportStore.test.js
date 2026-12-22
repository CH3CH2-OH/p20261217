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
    message: { id: 'm1', nickname: '小北', text: '晚上好！' },
    reason: '这条弹幕包含违规内容。',
  })
  assert.deepEqual(result, { ok: true })
  const saved = JSON.parse(fs.readFileSync(path.join(dataDir, 'reports.json'), 'utf8'))
  assert.equal(saved.reports.length, 1)
  assert.equal(saved.reports[0].status, 'pending')
  assert.equal(saved.reports[0].messageId, 'm1')
  assert.equal(saved.reports[0].nickname, '小北')
  assert.equal(saved.reports[0].text, '晚上好！')
  assert.equal(saved.reports[0].reason, '这条弹幕包含违规内容。')
  assert.equal(saved.reports[0].reporterId, 'p1')
})

test('an empty report reason is rejected', () => {
  const { reports } = store()
  assert.throws(() => reports.submit({
    reporter: { id: 'p1', nickname: '甲' },
    message: { id: 'm1', nickname: '小北', text: '晚上好！' },
    reason: '   ',
  }), /请填写举报理由/)
})
