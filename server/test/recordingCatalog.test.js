import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { createApp, listen } from '../src/http.js'
import { createConfigStore } from '../src/configStore.js'

function catalogWithFile() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const file = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  return { catalog, file }
}

test('a recording stays out of the replay area until it is shown, and delete removes the file', () => {
  const { catalog, file } = catalogWithFile()
  const id = 'live/room/1700000000000.flv'
  assert.equal(catalog.list()[0].shown, false)
  assert.equal(catalog.fileForPublic(id), null)
  assert.equal(catalog.publicReplays().length, 0)
  catalog.setShown(id, true)
  assert.equal(catalog.list()[0].shown, true)
  assert.equal(catalog.fileForPublic(id), path.resolve(file))
  assert.equal(catalog.publicReplays()[0].url, `/media/recordings/${encodeURIComponent(id)}`)
  catalog.setShown(id, false)
  assert.equal(catalog.fileForPublic('../secret.flv'), null)
  catalog.setTitle(id, '  午夜酒馆开场  ')
  assert.equal(catalog.list()[0].title, '午夜酒馆开场')
  catalog.setShown(id, true)
  assert.equal(catalog.publicReplays()[0].title, '午夜酒馆开场')
  catalog.setShown(id, false)
  catalog.setShown(id, true)
  assert.equal(catalog.publicReplays()[0].title, '午夜酒馆开场')
  assert.throws(() => catalog.setTitle(id, '超'.repeat(33)), /32/)
  catalog.remove(id)
  assert.equal(fs.existsSync(file), false)
  assert.equal(catalog.list().length, 0)
  assert.equal(catalog.fileForPublic(id), null)
})

test('recording routes require the admin token and the public file follows the replay switch', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const id = 'live/room/1700000000000.flv'
  fs.mkdirSync(path.dirname(path.join(recordDir, id)), { recursive: true })
  fs.writeFileSync(path.join(recordDir, id), 'flv-bytes')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const base = await listen(createApp({
    store,
    catalog,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, playbackUrl: null }) },
    voices: async () => [],
  }))
  assert.equal((await fetch(base + '/api/admin/recordings')).status, 401)
  const hidden = await fetch(base + `/media/recordings/${encodeURIComponent(id)}`)
  assert.equal(hidden.status, 404)
  const shown = await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ shown: true }),
  })
  assert.equal(shown.status, 200)
  assert.equal((await shown.json()).recordings[0].shown, true)
  const live = await (await fetch(base + '/api/live')).json()
  assert.equal(live.replays[0].url, `/media/recordings/${encodeURIComponent(id)}`)
  assert.equal(live.replays[0].title, '')
  const titled = await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ title: '旅客的故事' }),
  })
  assert.equal(titled.status, 200)
  assert.equal((await titled.json()).recordings[0].title, '旅客的故事')
  assert.equal((await (await fetch(base + '/api/live')).json()).replays[0].title, '旅客的故事')
  const file = await fetch(base + live.replays[0].url)
  assert.equal(file.status, 200)
  assert.equal(file.headers.get('accept-ranges'), 'bytes')
  assert.equal(await file.text(), 'flv-bytes')
  const partial = await fetch(base + live.replays[0].url, { headers: { range: 'bytes=0-3' } })
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 0-3/9')
  assert.equal(await partial.text(), 'flv-')
  const removed = await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: { authorization: 'Bearer secret' },
  })
  assert.equal(removed.status, 200)
  assert.deepEqual((await removed.json()).recordings, [])
})

test('replay duration is the last FLV tag timestamp', () => {
  const { catalog, file } = catalogWithFile()
  const header = Buffer.from([0x46, 0x4c, 0x56, 0x01, 0x00, 0x00, 0x00, 0x00, 0x09, 0x00, 0x00, 0x00, 0x00])
  const tag = Buffer.alloc(12)
  tag[0] = 9
  tag[3] = 1
  tag[5] = 0x03
  tag[6] = 0xe8
  const prev = Buffer.alloc(4)
  prev.writeUInt32BE(tag.length, 0)
  fs.writeFileSync(file, Buffer.concat([header, tag, prev]))
  assert.equal(catalog.list()[0].seconds, 1)
})
