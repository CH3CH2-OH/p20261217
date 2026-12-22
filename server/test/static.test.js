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
  const server = createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: [],
    room: createLiveRoom({ openSession: async () => { throw new Error('unused') } }),
    voices: async () => [],
    assetsDir: root,
  })
  const base = await listen(server)
  const response = await fetch(base + '/admin')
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
