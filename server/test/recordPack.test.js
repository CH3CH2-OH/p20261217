import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { collectRecordPack, replaceBurnedMp4 } from '../src/recordPack.js'

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), JSON.stringify({
    startedAt: 1700000000000,
    events: [{ at: 1000, type: 'danmaku.start', id: 'm1', nickname: '小明', avatarUrl: '/media/avatars/a.jpg', text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001000 }],
  }))
  fs.writeFileSync(path.join(avatarDir, 'a.jpg'), 'avatar')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  return { recordDir, avatarDir, catalog, roleDir }
}

test('export pack includes video, timeline, and referenced avatars', () => {
  const { recordDir, avatarDir, catalog } = setup()
  const pack = collectRecordPack({ recordDir, catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.deepEqual(pack.missing, [])
  assert.deepEqual(pack.files.map((item) => item.name).sort(), [
    'avatars/a.jpg',
    'roles/roleA/1700000000000.flv',
    'roles/roleA/1700000000000.overlay.json',
  ])
})

test('export pack reports the missing avatar by name', () => {
  const { recordDir, avatarDir, catalog } = setup()
  fs.rmSync(path.join(avatarDir, 'a.jpg'))
  const pack = collectRecordPack({ recordDir, catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.deepEqual(pack.missing, ['avatars/a.jpg'])
})

test('replacing a burned mp4 removes the flv and timeline', () => {
  const { recordDir, catalog, roleDir } = setup()
  const next = replaceBurnedMp4({
    recordDir,
    catalog,
    id: 'roles/roleA/1700000000000.flv',
    bytes: Buffer.from('....ftypisom'),
  })
  assert.equal(next, 'roles/roleA/1700000000000.mp4')
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.flv')), false)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.overlay.json')), false)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.mp4')), true)
  assert.equal(catalog.isBurned(next), true)
  assert.equal(catalog.list().find((item) => item.id === next).shown, false)
})
