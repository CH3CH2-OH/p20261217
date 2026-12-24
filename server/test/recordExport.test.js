import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { describeRecordExport } from '../src/recordExport.js'

function setup({ overlay = true, avatar = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-export-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  if (overlay) {
    fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), JSON.stringify({
      startedAt: 1700000000000,
      events: [{ at: 1000, type: 'danmaku.start', id: 'm1', nickname: '小明', avatarUrl: '/media/avatars/a.jpg', text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001000 }],
    }))
  }
  if (avatar) fs.writeFileSync(path.join(avatarDir, 'a.jpg'), 'avatar')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  return { catalog, avatarDir }
}

test('export description lists video, timeline, and avatars for any library clip', () => {
  const { catalog, avatarDir } = setup()
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.overlay, true)
  assert.deepEqual(item.missing, [])
  assert.deepEqual(item.files.map((file) => file.name), [
    '1700000000000.flv',
    '1700000000000.overlay.json',
    'a.jpg',
  ])
})

test('export description still lists the video when the timeline is missing', () => {
  const { catalog, avatarDir } = setup({ overlay: false })
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.overlay, false)
  assert.deepEqual(item.files.map((file) => file.name), ['1700000000000.flv'])
  assert.deepEqual(item.missing, ['1700000000000.overlay.json'])
})

test('export description names a missing avatar and keeps the other files', () => {
  const { catalog, avatarDir } = setup({ avatar: false })
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.files.some((file) => file.name === '1700000000000.flv'), true)
  assert.deepEqual(item.missing, ['a.jpg'])
})
