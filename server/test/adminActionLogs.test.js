import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAdminActionLogs, describeAdminAction } from '../src/adminActionLogs.js'

function start(limit = 1000) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const file = path.join(root, 'adminActionLogs.json')
  return { file, logs: createAdminActionLogs({ file, limit, now: () => '2026-12-25T04:00:00.000Z' }) }
}

test('missing action log file starts empty and keeps newest first', () => {
  const { logs } = start()
  assert.deepEqual(logs.list(), [])
  logs.record({ username: 'admin', action: '更新 IP 白名单', detail: '1 个 IP', ip: '127.0.0.1' })
  logs.record({ username: 'cyk', action: '修改管理员密码', detail: 'admin', ip: '127.0.0.1' })
  assert.deepEqual(logs.list().map((item) => item.username), ['cyk', 'admin'])
  assert.equal(logs.list()[0].action, '修改管理员密码')
  assert.equal(logs.list()[0].detail, 'admin')
  assert.equal(logs.list()[0].ip, '127.0.0.1')
  assert.equal(logs.list()[0].at, '2026-12-25T04:00:00.000Z')
})

test('action logs keep only the newest records', () => {
  const { logs } = start(2)
  logs.record({ username: 'admin', action: '开播', detail: '', ip: '127.0.0.1' })
  logs.record({ username: 'admin', action: '停播', detail: '', ip: '127.0.0.1' })
  logs.record({ username: 'cyk', action: '保存基础设置', detail: '', ip: '127.0.0.1' })
  assert.deepEqual(logs.list().map((item) => item.action), ['保存基础设置', '停播'])
})

test('admin mutations get readable action names without secrets', () => {
  assert.deepEqual(describeAdminAction('PUT', '/api/admin/access'), { action: '更新 IP 白名单', detail: '' })
  assert.deepEqual(describeAdminAction('POST', '/api/admin/users'), { action: '新增管理员', detail: '' })
  assert.deepEqual(describeAdminAction('PUT', '/api/admin/users/cyk'), { action: '修改管理员密码', detail: 'cyk' })
  assert.deepEqual(describeAdminAction('DELETE', '/api/admin/users/cyk'), { action: '删除管理员', detail: 'cyk' })
  assert.deepEqual(describeAdminAction('POST', '/api/live'), { action: '开播', detail: '' })
  assert.deepEqual(describeAdminAction('DELETE', '/api/live'), { action: '停播', detail: '' })
  assert.equal(describeAdminAction('PUT', '/api/admin/users/cyk').detail.includes('password'), false)
})
