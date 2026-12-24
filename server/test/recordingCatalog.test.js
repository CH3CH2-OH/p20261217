import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { createApp, listen } from '../src/http.js'
import { createConfigStore } from '../src/configStore.js'
import { fileURLToPath } from 'node:url'
import { adminLogin, adminUsersFor } from './adminAuth.js'

const require = createRequire(import.meta.url)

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
  assert.equal(catalog.fileForPublic(id, 'roleA'), null)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  catalog.setShown(id, true)
  assert.equal(catalog.list()[0].shown, true)
  assert.equal(catalog.fileForPublic(id, 'roleA'), null)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  catalog.setShown(id, false)
  assert.equal(catalog.fileForPublic('../secret.flv', 'roleA'), null)
  catalog.setTitle(id, '  午夜酒馆开场  ')
  assert.equal(catalog.list()[0].title, '午夜酒馆开场')
  catalog.setShown(id, true)
  assert.equal(catalog.list()[0].title, '午夜酒馆开场')
  catalog.setShown(id, false)
  catalog.setShown(id, true)
  assert.equal(catalog.list()[0].shown, true)
  assert.throws(() => catalog.setTitle(id, '超'.repeat(33)), /32/)
  catalog.remove(id)
  assert.equal(fs.existsSync(file), false)
  assert.equal(catalog.list().length, 0)
  assert.equal(catalog.fileForPublic(id, 'roleA'), null)
})

test('recording routes stay closed until login and the public file follows the replay switch', async () => {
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
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  assert.equal((await fetch(base + '/api/admin/recordings')).status, 401)
  assert.equal((await fetch(base + '/api/admin/recordings', { headers })).status, 200)
  const hidden = await fetch(base + `/media/recordings/${encodeURIComponent(id)}`)
  assert.equal(hidden.status, 404)
  const shown = await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ shown: true }),
  })
  assert.equal(shown.status, 200)
  const live = await (await fetch(base + '/api/live')).json()
  assert.equal(live.replays.length, 0)
  const titled = await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ title: '旅客的故事' }),
  })
  assert.equal(titled.status, 200)
  const library = await titled.json()
  const titledItem = (library.groups || []).flatMap((group) => group.recordings || []).find((item) => item.id === id)
    || (library.recordings || []).find((item) => item.id === id)
  assert.equal(titledItem.title, '旅客的故事')
  assert.equal((await (await fetch(base + '/api/live')).json()).replays.length, 0)
  const removed = await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  })
  assert.equal(removed.status, 200)
})

test('admin library groups role files and viewers only see the active role shown clips', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const role = store.createRole().roles[0]
  store.saveRole(role.id, {
    hostName: '豆包',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    gender: '女',
    published: true,
  })
  store.activateRole(role.id)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.upload(role.id, { filename: '开场.mp4', bytes: Buffer.from('mp4-bytes') })
  const id = catalog.listRole(role.id)[0].id
  catalog.setAiMark(id)
  const base = await listen(createApp({
    store,
    catalog,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, playbackUrl: null }) },
    voices: async () => [],
    adminUsers: adminUsersFor(root),
  }))
  const { headers } = await adminLogin(base)
  const library = await (await fetch(base + '/api/admin/recordings', { headers })).json()
  assert.equal((library.groups || []).flatMap((group) => group.recordings || []).some((item) => item.id === id), false)
  assert.equal((await (await fetch(base + '/api/live')).json()).replays.length, 0)
  await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ shown: true }),
  })
  const live = await (await fetch(base + '/api/live')).json()
  assert.equal(live.replays[0].kind, 'file')
  const file = await fetch(base + live.replays[0].url)
  assert.equal(file.status, 200)
  assert.equal(file.headers.get('accept-ranges'), 'bytes')
  assert.equal(await file.text(), 'mp4-bytes')
  const partial = await fetch(base + live.replays[0].url, { headers: { range: 'bytes=0-3' } })
  assert.equal(partial.status, 206)
  assert.equal(partial.headers.get('content-range'), 'bytes 0-3/9')
  assert.equal(await partial.text(), 'mp4-')
  const adminFile = await fetch(base + `/api/admin/recordings/file/${encodeURIComponent(id)}`, { headers })
  assert.equal(adminFile.status, 200)
  const uploaded = await fetch(base + `/api/admin/roles/${encodeURIComponent(role.id)}/recordings`, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'video/mp4', 'x-filename': encodeURIComponent('第二段.mp4') },
    body: Buffer.from('more-bytes'),
  })
  assert.equal(uploaded.status, 200)
  assert.equal((await uploaded.json()).recordings.length, 2)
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

test('role folders list separately from leftover live files, and public playback needs the current role', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const leftover = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  const roleFile = path.join(recordDir, 'roles', 'roleA', '1700000001000.mp4')
  fs.mkdirSync(path.dirname(leftover), { recursive: true })
  fs.mkdirSync(path.dirname(roleFile), { recursive: true })
  fs.writeFileSync(leftover, 'flv')
  fs.writeFileSync(roleFile, 'mp4')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const library = catalog.library([{ id: 'roleA', name: '豆包' }])
  assert.equal(library.groups[0].name, '豆包')
  assert.equal(library.groups[0].recordings[0].id, 'roles/roleA/1700000001000.mp4')
  assert.equal(library.groups[0].recordings[0].shown, false)
  assert.equal(library.groups[1].name, '未分类')
  assert.equal(library.groups[1].recordings[0].id, 'live/room/1700000000000.flv')
  const deleted = catalog.library([])
  assert.equal(deleted.groups.some((group) => group.name === '已删除角色'), true)
  catalog.setAiMark('roles/roleA/1700000001000.mp4')
  catalog.setShown('roles/roleA/1700000001000.mp4', true)
  catalog.setTitle('roles/roleA/1700000001000.mp4', '开场')
  assert.equal(catalog.publicReplays('roleA')[0].title, '开场')
  assert.equal(catalog.publicReplays('roleB').length, 0)
  assert.equal(catalog.fileForPublic('roles/roleA/1700000001000.mp4', 'roleB'), null)
  assert.equal(catalog.fileForAdmin('roles/roleA/1700000001000.mp4'), path.resolve(roleFile))
  const afterBurn = catalog.library([{ id: 'roleA', name: '豆包' }])
  assert.equal((afterBurn.groups.find((group) => group.id === 'roleA')?.recordings || []).some((item) => item.id === 'roles/roleA/1700000001000.mp4'), false)
})

test('finished live files move into the role folder and stay uncategorized when the move fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const source = path.join(recordDir, 'live', 'room', '1700000002000.flv')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'flv-bytes')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleA' })
  assert.equal(fs.existsSync(source), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.flv')), true)
  assert.equal(catalog.listRole('roleA')[0].shown, false)
  assert.equal(catalog.listRole('roleA')[0].source, 'record')

  const stuck = path.join(recordDir, 'live', 'room', '1700000003000.flv')
  fs.writeFileSync(stuck, 'flv-bytes')
  fs.mkdirSync(path.join(recordDir, 'roles', 'roleB'), { recursive: true })
  fs.writeFileSync(path.join(recordDir, 'roles', 'roleB', '1700000003000.flv'), 'taken')
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleB' })
  assert.equal(fs.existsSync(stuck), true)
  assert.equal(catalog.library([]).groups.find((group) => group.kind === 'uncategorized').recordings.some((item) => item.id === 'live/room/1700000003000.flv'), true)
})

test('archive leaves earlier live files uncategorized', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const leftover = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  const current = path.join(recordDir, 'live', 'room', '1700000002000.flv')
  fs.mkdirSync(path.dirname(leftover), { recursive: true })
  fs.writeFileSync(leftover, 'old-flv')
  fs.writeFileSync(current, 'new-flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('live/room/1700000000000.flv', '午夜酒馆开场')
  catalog.setShown('live/room/1700000000000.flv', true)
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleA', since: 1700000001000 })
  assert.equal(fs.existsSync(leftover), true)
  assert.equal(fs.existsSync(current), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.flv')), true)
  const old = catalog.list().find((item) => item.id === 'live/room/1700000000000.flv')
  assert.equal(old.group, 'uncategorized')
  assert.equal(old.title, '午夜酒馆开场')
  assert.equal(old.shown, true)
})

test('uploaded mp4 is treated as burned', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  fs.mkdirSync(path.join(recordDir, 'roles', 'roleA'), { recursive: true })
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const saved = catalog.upload('roleA', { filename: 'burned.mp4', bytes: Buffer.from('....ftypisom') })
  assert.equal(catalog.hasAiMark(saved.id), true)
  assert.equal(catalog.isBurned(saved.id), true)
  assert.equal(catalog.publicReplays('roleA').length, 0)
})

test('manual upload lands in the role folder and stays hidden', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const saved = catalog.upload('roleA', { filename: '开场.mp4', bytes: Buffer.from('mp4-bytes') })
  assert.equal(saved.source, 'upload')
  assert.equal(saved.shown, false)
  assert.match(saved.id, /^roles\/roleA\/\d+\.mp4$/)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  assert.throws(() => catalog.upload('roleA', { filename: 'note.txt', bytes: Buffer.from('x') }), /mp4/)
  assert.throws(() => catalog.upload('roleA', { filename: 'big.mp4', bytes: Buffer.alloc(512 * 1024 * 1024 + 1) }), /512MB/)
})

test('mp4 recordings report duration from the file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const dest = path.join(recordDir, 'roles', 'roleA', '1700000001000.mp4')
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  const result = spawnSync(require('ffmpeg-static'), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=blue:size=160x120:rate=10',
    '-t', '17', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', dest,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to write sample mp4')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(catalog.listRole('roleA')[0].seconds, 17)
})

test('listing one role only reads that role folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.upload('roleA', { filename: 'a.mp4', bytes: Buffer.from('a') })
  catalog.upload('roleB', { filename: 'b.mp4', bytes: Buffer.from('b') })
  const leftover = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(leftover), { recursive: true })
  fs.writeFileSync(leftover, 'flv')
  const listed = catalog.listRole('roleA')
  assert.equal(listed.length, 1)
  assert.equal(listed[0].roleId, 'roleA')
})

test('archive and delete carry the overlay sidecar, and overlay marks stay separate from AI marks', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const source = path.join(recordDir, 'live', 'room', '1700000002000.flv')
  const sidecar = path.join(recordDir, 'live', 'room', '1700000002000.overlay.json')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'flv-bytes')
  fs.writeFileSync(sidecar, '{"startedAt":1700000002000,"events":[]}\n')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleA' })
  assert.equal(fs.existsSync(sidecar), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.overlay.json')), true)
  const id = 'roles/roleA/1700000002000.flv'
  assert.equal(catalog.hasAiMark(id), false)
  assert.equal(catalog.hasLiveOverlay(id), false)
  catalog.setAiMark(id)
  catalog.setLiveOverlay(id)
  assert.equal(catalog.hasAiMark(id), true)
  assert.equal(catalog.hasLiveOverlay(id), true)
  fs.writeFileSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.mp4'), 'mp4')
  catalog.replaceId(id, 'roles/roleA/1700000002000.mp4')
  fs.rmSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.flv'))
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000002000.mp4'), true)
  catalog.remove('roles/roleA/1700000002000.mp4')
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.overlay.json')), false)
})

test('uncategorized overlay marks survive title changes', () => {
  const { catalog, file } = catalogWithFile()
  const id = 'live/room/1700000000000.flv'
  catalog.setLiveOverlay(id)
  catalog.setTitle(id, '开场')
  catalog.setShown(id, true)
  catalog.setAiMark(id)
  assert.equal(catalog.hasLiveOverlay(id), true)
  fs.writeFileSync(file.replace(/\.flv$/, '.mp4'), 'mp4')
  catalog.replaceId(id, 'live/room/1700000000000.mp4')
  assert.equal(catalog.hasLiveOverlay('live/room/1700000000000.mp4'), true)
})

test('public replay hides unburned files even after they are shown', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv')
  fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), '{"startedAt":1700000000000,"events":[]}\n')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const id = 'roles/roleA/1700000000000.flv'
  catalog.setShown(id, true)
  assert.equal(catalog.isBurned(id), false)
  assert.equal(catalog.fileForPublic(id, 'roleA'), null)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  assert.deepEqual(catalog.pendingBurns().map((item) => item.id), [id])
})

test('public replay shows a burned mp4 only after it is displayed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.mp4'), 'mp4')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const id = 'roles/roleA/1700000000000.mp4'
  catalog.setAiMark(id)
  catalog.setLiveOverlay(id)
  assert.equal(catalog.isBurned(id), true)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  catalog.setShown(id, true)
  assert.equal(catalog.publicReplays('roleA')[0].id, id)
  assert.equal(catalog.fileForPublic(id, 'roleA'), path.join(roleDir, '1700000000000.mp4'))
})

test('replay library keeps only unburned recorded clips', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000001000.flv'), 'flv')
  fs.writeFileSync(path.join(roleDir, '1700000002000.mp4'), 'mp4')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const uploaded = catalog.upload('roleA', { filename: '开场.mp4', bytes: Buffer.from('....ftypisom') })
  catalog.setAiMark('roles/roleA/1700000002000.mp4')
  const library = catalog.library([{ id: 'roleA', name: '豆包' }])
  const ids = (library.groups[0]?.recordings || []).map((item) => item.id)
  assert.deepEqual(ids, ['roles/roleA/1700000001000.flv'])
  assert.equal(catalog.listRole('roleA').some((item) => item.id === uploaded.id), true)
  assert.equal(catalog.listRole('roleA').some((item) => item.id === 'roles/roleA/1700000002000.mp4'), true)
})
