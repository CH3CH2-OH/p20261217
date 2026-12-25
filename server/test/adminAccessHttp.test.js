import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createAdminUsers } from '../src/adminUsers.js'
import { createAdminAccess } from '../src/adminAccess.js'
import { createApp, listen } from '../src/http.js'
import { adminLogin } from './adminAuth.js'

async function start() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.writeFileSync(path.join(root, 'admin.html'), '<p>admin</p>')
  fs.writeFileSync(path.join(root, 'watch.html'), '<p>watch</p>')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminUsers = createAdminUsers({ file: path.join(root, 'data', 'adminUsers.json') })
  const adminAccess = createAdminAccess({
    file: path.join(root, 'data', 'adminAccess.json'),
    randomPath: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
  })
  const server = createApp({
    store,
    adminToken: '',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
    adminUsers,
    adminAccess,
  })
  return { base: await listen(server), adminAccess }
}

test('unknown remote ip cannot open admin pages or admin apis', async () => {
  const { base } = await start()
  const remote = { headers: { 'x-forwarded-for': '203.0.113.8' } }
  assert.equal((await fetch(base + '/m/aaaaaaaaaaaaaaaaaaaaaaaa', remote)).status, 404)
  assert.equal((await fetch(base + '/api/admin/login', { method: 'POST', headers: { ...remote.headers, 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: 'admin' }) })).status, 404)
  assert.equal((await fetch(base + '/watch')).status, 200)
  assert.equal((await fetch(base + '/api/live')).status, 200)
})

test('localhost and allowlisted remote ip can open the new admin path', async () => {
  const { base, adminAccess } = await start()
  assert.equal(await (await fetch(base + adminAccess.path())).text(), '<p>admin</p>')
  adminAccess.saveAllowIps(['203.0.113.8'], '127.0.0.1')
  const remote = await fetch(base + adminAccess.path(), { headers: { 'x-forwarded-for': '203.0.113.8' } })
  assert.equal(await remote.text(), '<p>admin</p>')
  const login = await fetch(base + '/api/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.8' },
    body: JSON.stringify({ username: 'admin', password: 'admin' }),
  })
  assert.equal(login.status, 200)
  const local = await adminLogin(base)
  assert.equal(local.response.status, 200)
})
