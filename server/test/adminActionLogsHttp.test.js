import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminActionLogs } from '../src/adminActionLogs.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminActionLogs = createAdminActionLogs({ file: path.join(root, 'data', 'adminActionLogs.json') })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminActionLogs,
  })
  return { base: await listen(server), adminActionLogs }
}

test('logged-in admin can read action logs after mutating operations', async () => {
  const { base } = await start()
  assert.equal((await fetch(base + '/api/admin/action-logs')).status, 401)
  const { headers } = await adminLogin(base)
  assert.equal((await fetch(base + '/api/admin/users', { headers })).status, 200)
  assert.deepEqual((await (await fetch(base + '/api/admin/action-logs', { headers })).json()).logs, [])

  const created = await fetch(base + '/api/admin/users', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: 'cyk', password: '123456' }),
  })
  assert.equal(created.status, 200)
  const saved = await fetch(base + '/api/admin/users/cyk', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ password: 'secret-pass' }),
  })
  assert.equal(saved.status, 200)

  const listed = await fetch(base + '/api/admin/action-logs', { headers })
  assert.equal(listed.status, 200)
  const logs = (await listed.json()).logs
  assert.equal(logs.length, 2)
  assert.equal(logs[0].username, 'admin')
  assert.equal(logs[0].action, '修改管理员密码')
  assert.equal(logs[0].detail, 'cyk')
  assert.equal(logs[1].action, '新增管理员')
  assert.equal(logs[0].ip, '127.0.0.1')
  assert.equal(JSON.stringify(logs).includes('secret-pass'), false)
})

test('failed admin mutations are not written to action logs', async () => {
  const { base } = await start()
  const { headers } = await adminLogin(base)
  const failed = await fetch(base + '/api/admin/users/admin', { method: 'DELETE', headers })
  assert.equal(failed.status, 400)
  const logs = (await (await fetch(base + '/api/admin/action-logs', { headers })).json()).logs
  assert.deepEqual(logs, [])
})
