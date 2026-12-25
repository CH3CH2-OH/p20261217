import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore } from '../src/configStore.js'
import { createLiveRoom } from '../src/liveRoom.js'
import { createApp, listen } from '../src/http.js'

test('admin path serves the built html', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.writeFileSync(path.join(root, 'admin.html'), '<p>admin</p>')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const adminAccess = {
    path: () => '/m/aaaaaaaaaaaaaaaaaaaaaaaa',
    allowed: () => true,
  }
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
    adminAccess,
  })
  const base = await listen(server)
  assert.equal((await fetch(base + '/admin')).status, 404)
  assert.equal((await fetch(base + '/admin.html')).status, 404)
  const response = await fetch(base + '/m/aaaaaaaaaaaaaaaaaaaaaaaa')
  assert.equal(await response.text(), '<p>admin</p>')
  server.close()
})

test('dlm path serves the loading page html', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.writeFileSync(path.join(root, 'dlm.html'), '<p>loading</p>')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
  })
  const base = await listen(server)
  const response = await fetch(base + '/dlm')
  assert.equal(await response.text(), '<p>loading</p>')
  server.close()
})

test('downloaded avatars are served from the live origin', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dir = path.join(root, 'avatars')
  fs.mkdirSync(dir)
  const name = `${'a'.repeat(64)}.png`
  fs.writeFileSync(path.join(dir, name), 'png-bytes')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    avatars: {
      fileForPublic(id) {
        return id === name ? path.join(dir, name) : null
      },
    },
  })
  const base = await listen(server)
  const response = await fetch(base + '/media/avatars/' + name)
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type'), 'image/png')
  assert.equal(await response.text(), 'png-bytes')
  const missing = await fetch(base + '/media/avatars/' + 'b'.repeat(64) + '.png')
  assert.equal(missing.status, 404)
  server.close()
})
