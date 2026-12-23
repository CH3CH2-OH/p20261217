import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
  })
  return { base: await listen(server), adminUsers }
}

test('admin login rejects a bad password and returns a session for admin admin', async () => {
  const { base } = await start()
  const bad = await adminLogin(base, 'admin', 'wrong')
  assert.equal(bad.response.status, 401)
  assert.equal(bad.body.error, '账户或密码不正确')
  const ok = await adminLogin(base)
  assert.equal(ok.response.status, 200)
  assert.equal(ok.body.username, 'admin')
  assert.equal(typeof ok.body.token, 'string')
})

test('logged-in admin can add, show, update, and delete users except admin', async () => {
  const { base } = await start()
  const denied = await fetch(base + '/api/admin/users')
  assert.equal(denied.status, 401)
  const { headers } = await adminLogin(base)
  const created = await fetch(base + '/api/admin/users', {
    method: 'POST',
    headers,
    body: JSON.stringify({ username: 'bob', password: 'secret' }),
  })
  assert.equal(created.status, 200)
  const listed = await fetch(base + '/api/admin/users', { headers })
  assert.deepEqual(await listed.json(), {
    users: [
      { username: 'admin', password: 'admin' },
      { username: 'bob', password: 'secret' },
    ],
  })
  const changed = await fetch(base + '/api/admin/users/bob', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ password: 'next' }),
  })
  assert.equal(changed.status, 200)
  const bob = await adminLogin(base, 'bob', 'next')
  assert.equal(bob.response.status, 200)
  const blocked = await fetch(base + '/api/admin/users/admin', { method: 'DELETE', headers })
  assert.equal(blocked.status, 400)
  assert.equal((await blocked.json()).error, 'admin 账户不能删除')
  const removed = await fetch(base + '/api/admin/users/bob', { method: 'DELETE', headers })
  assert.equal(removed.status, 200)
})

test('admin routes and live start stay closed until login', async () => {
  const { base } = await start()
  assert.equal((await fetch(base + '/api/admin/schedule')).status, 401)
  assert.equal((await fetch(base + '/api/live')).status, 200)
  assert.equal((await fetch(base + '/api/live', { method: 'POST' })).status, 401)
  const { headers } = await adminLogin(base)
  assert.equal((await fetch(base + '/api/admin/schedule', { headers })).status, 200)
})
