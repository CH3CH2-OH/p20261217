import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { burnAiMark, convertFinishedFlvs, markFinishedRecordings, remuxFlvToMp4 } from '../src/recordMp4.js'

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

function writeSolidMp4(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=blue:size=160x120:rate=10',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-f', 'mp4', file,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to write sample mp4')
}

function topLeftHasWhite(file) {
  const raw = `${file}.rgb`
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to read frame')
  const pixels = fs.readFileSync(raw)
  fs.rmSync(raw, { force: true })
  let white = 0
  for (let y = 4; y < 28; y += 1) {
    for (let x = 4; x < 70; x += 1) {
      const i = (y * 160 + x) * 3
      if (pixels[i] > 220 && pixels[i + 1] > 220 && pixels[i + 2] > 220) white += 1
    }
  }
  return white > 20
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

test('a finished recording burns AI生成 into the saved mp4', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const flv = path.join(root, '1700000000000.flv')
  writeSampleFlv(flv)
  const mp4 = remuxFlvToMp4(flv)
  assert.equal(mp4, path.join(root, '1700000000000.mp4'))
  assert.equal(topLeftHasWhite(mp4), true)
})

test('an existing unmarked mp4 is marked once and then skipped', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  writeSolidMp4(mp4)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(topLeftHasWhite(mp4), false)
  assert.equal(markFinishedRecordings({ recordDir, catalog }), 1)
  assert.equal(topLeftHasWhite(mp4), true)
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), true)
  const marked = fs.readFileSync(mp4)
  assert.equal(markFinishedRecordings({ recordDir, catalog }), 0)
  assert.deepEqual(fs.readFileSync(mp4), marked)
})

test('burning a broken file leaves the original recording', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const mp4 = path.join(root, '1700000000000.mp4')
  fs.writeFileSync(mp4, 'not-a-video')
  assert.equal(burnAiMark(mp4), false)
  assert.equal(fs.readFileSync(mp4, 'utf8'), 'not-a-video')
})
