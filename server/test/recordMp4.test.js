import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { convertFinishedFlvs, remuxFlvToMp4 } from '../src/recordMp4.js'

const require = createRequire(import.meta.url)

function ffmpegPath() {
  return require('ffmpeg-static')
}

function writeSampleFlv(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'testsrc=size=160x120:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'flv', file,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to write sample flv')
}

test('a finished flv remuxes to mp4 without dropping the recording', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const flv = path.join(root, '1700000000000.flv')
  writeSampleFlv(flv)
  const mp4 = remuxFlvToMp4(flv)
  assert.equal(mp4, path.join(root, '1700000000000.mp4'))
  assert.equal(fs.existsSync(mp4), true)
  assert.equal(fs.readFileSync(mp4).subarray(4, 8).toString(), 'ftyp')
  assert.equal(fs.existsSync(flv), true)
})

test('a broken flv stays in place when remux fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const flv = path.join(root, '1700000000000.flv')
  fs.writeFileSync(flv, 'not-a-video')
  assert.equal(remuxFlvToMp4(flv), '')
  assert.equal(fs.existsSync(flv), true)
  assert.equal(fs.existsSync(path.join(root, '1700000000000.mp4')), false)
})

test('converted role recordings keep title and shown state', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('roles/roleA/1700000000000.flv', '开场')
  catalog.setShown('roles/roleA/1700000000000.flv', true)
  const converted = convertFinishedFlvs({ recordDir, catalog })
  assert.equal(converted, 1)
  assert.equal(fs.existsSync(flv), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')), true)
  const item = catalog.listRole('roleA')[0]
  assert.equal(item.id, 'roles/roleA/1700000000000.mp4')
  assert.equal(item.title, '开场')
  assert.equal(item.shown, true)
  assert.equal(catalog.publicReplays('roleA')[0].kind, 'file')
})

test('uncategorized recordings keep title and shown state after remux', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('live/room/1700000000000.flv', '旅客的故事')
  catalog.setShown('live/room/1700000000000.flv', true)
  assert.equal(convertFinishedFlvs({ recordDir, catalog }), 1)
  const item = catalog.list().find((entry) => entry.id === 'live/room/1700000000000.mp4')
  assert.equal(item.title, '旅客的故事')
  assert.equal(item.shown, true)
  assert.equal(fs.existsSync(flv), false)
})

test('a live recording that is still being written is left as flv', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(convertFinishedFlvs({ recordDir, catalog, skipIds: ['live/room/1700000000000.flv'] }), 0)
  assert.equal(fs.existsSync(flv), true)
  assert.equal(fs.existsSync(path.join(recordDir, 'live', 'room', '1700000000000.mp4')), false)
})
