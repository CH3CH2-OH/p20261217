import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminAccess } from '../src/adminAccess.js'
import { createAdminLockout } from '../src/adminLockout.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminAccess = createAdminAccess({
    file: path.join(root, 'data', 'adminAccess.json'),
    randomPath: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
  })
  const adminLockout = createAdminLockout()
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminAccess,
    adminLockout,
  })
  return { base: await listen(server), adminAccess, adminLockout }
}

test('logged-in admin can read and save allow ips and unlock a locked ip', async () => {
  const { base, adminLockout } = await start()
  assert.equal((await fetch(base + '/api/admin/access')).status, 401)
  const { headers } = await adminLogin(base)
  const listed = await fetch(base + '/api/admin/access', { headers })
  assert.equal(listed.status, 200)
  assert.deepEqual(await listed.json(), {
    path: '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
    allowIps: [],
    currentIp: '127.0.0.1',
    lockedIps: [],
  })
  const saved = await fetch(base + '/api/admin/access', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ allowIps: ['203.0.113.8'] }),
  })
  assert.equal(saved.status, 200)
  assert.deepEqual((await saved.json()).allowIps, ['203.0.113.8'])
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  adminLockout.fail('203.0.113.8')
  const unlocked = await fetch(base + '/api/admin/access/unlock', {
    method: 'POST',
    headers,
    body: JSON.stringify({ ip: '203.0.113.8' }),
  })
  assert.equal(unlocked.status, 200)
  assert.deepEqual((await unlocked.json()).lockedIps, [])
})

test('saving allow ips rejects invalid ip and dropping the current remote ip', async () => {
  const { base, adminAccess } = await start()
  adminAccess.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  const login = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' },
    body: JSON.stringify({ username: 'admin', password: 'admin' }),
  })
  const token = (await login.json()).token
  const headers = { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' }
  const bad = await fetch(base + '/api/admin/access', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ allowIps: ['nope'] }),
  })
  assert.equal(bad.status, 400)
  const dropped = await fetch(base + '/api/admin/access', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ allowIps: [] }),
  })
  assert.equal(dropped.status, 400)
  assert.equal((await dropped.json()).error, '不能删除当前访问 IP')
})
