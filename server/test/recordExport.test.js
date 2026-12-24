import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { describeRecordExport, buildRecordExportZip } from '../src/recordExport.js'
import { packFinishedFlvs } from '../src/recordMp4.js'
import { readZip } from '../src/recordZip.js'

const require = createRequire(import.meta.url)

function writeSampleFlv(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const result = spawnSync(require('ffmpeg-static'), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'flv', file,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to write sample flv')
}

async function setup({ overlay = true, avatar = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-export-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  writeSampleFlv(path.join(roleDir, '1700000000000.flv'))
  if (overlay) {
    fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), JSON.stringify({
      startedAt: 1700000000000,
      events: [{ at: 1000, type: 'danmaku.start', id: 'm1', nickname: '小明', avatarUrl: '/media/avatars/a.jpg', text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001000 }],
    }))
  }
  if (avatar) fs.writeFileSync(path.join(avatarDir, 'a.jpg'), 'avatar')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await packFinishedFlvs({ recordDir, catalog }), 1)
  return { catalog, avatarDir }
}

test('export description lists video, timeline, and avatars for any library clip', async () => {
  const { catalog, avatarDir } = await setup()
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.mp4' })
  assert.equal(item.overlay, true)
  assert.deepEqual(item.missing, [])
  assert.deepEqual(item.files.map((file) => file.name), [
    '1700000000000.mp4',
    '1700000000000.overlay.json',
    'a.jpg',
  ])
})

test('export description still lists the video when the timeline is missing', async () => {
  const { catalog, avatarDir } = await setup({ overlay: false })
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.mp4' })
  assert.equal(item.overlay, false)
  assert.deepEqual(item.files.map((file) => file.name), ['1700000000000.mp4'])
  assert.deepEqual(item.missing, ['1700000000000.overlay.json'])
})

test('export description names a missing avatar and keeps the other files', async () => {
  const { catalog, avatarDir } = await setup({ avatar: false })
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.mp4' })
  assert.equal(item.files.some((file) => file.name === '1700000000000.mp4'), true)
  assert.deepEqual(item.missing, ['a.jpg'])
})

test('export zip keeps one clip and its metadata inside a single folder', async () => {
  const { catalog, avatarDir } = await setup()
  const packed = buildRecordExportZip({ catalog, avatarDir, id: 'roles/roleA/1700000000000.mp4' })
  assert.equal(packed.name, '1700000000000.zip')
  const names = readZip(packed.bytes).map((file) => file.name).sort()
  assert.deepEqual(names, [
    '1700000000000/1700000000000.mp4',
    '1700000000000/1700000000000.overlay.json',
    '1700000000000/avatars/a.jpg',
  ])
})

test('a leftover flv can still be exported by the admin library', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-export-flv-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const item = describeRecordExport({ catalog, avatarDir: '', id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.files.some((file) => file.name === '1700000000000.flv'), true)
})
