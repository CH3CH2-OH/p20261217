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
import { createAdminLoginLogs } from '../src/adminLoginLogs.js'
import { createApp, listen } from '../src/http.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminAccess = createAdminAccess({ file: path.join(root, 'data', 'adminAccess.json') })
  adminAccess.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  const adminLockout = createAdminLockout()
  const adminLoginLogs = createAdminLoginLogs({ file: path.join(root, 'data', 'adminLoginLogs.json') })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    adminUsers,
    adminAccess,
    adminLockout,
    adminLoginLogs,
  })
  return { base: await listen(server), adminLockout }
}

function login(base, password, ip) {
  return fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(ip ? { 'x-forwarded-for': ip } : {}) },
    body: JSON.stringify({ username: 'admin', password }),
  })
}

test('five remote failures lock login until unlock', async () => {
  const { base, adminLockout } = await start()
  for (let i = 0; i < 5; i += 1) {
    const failed = await login(base, 'wrong', '203.0.113.8')
    assert.equal(failed.status, 401)
  }
  const locked = await login(base, 'admin', '203.0.113.8')
  assert.equal(locked.status, 403)
  assert.equal((await locked.json()).error, '登录失败次数过多，请稍后再试')
  adminLockout.unlock('203.0.113.8')
  const opened = await login(base, 'admin', '203.0.113.8')
  assert.equal(opened.status, 200)
})

test('localhost is not locked after repeated failures', async () => {
  const { base } = await start()
  for (let i = 0; i < 6; i += 1) {
    const failed = await login(base, 'wrong')
    assert.equal(failed.status, 401)
  }
  const opened = await login(base, 'admin')
  assert.equal(opened.status, 200)
})
