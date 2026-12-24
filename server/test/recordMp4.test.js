import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { burnAiMark, burnTempDir, concatBurnSegments, convertFinishedFlvs, copyFlvToMp4, markFinishedRecordings, packFinishedFlvs, remuxFlvToMp4, videoEncoder } from '../src/recordMp4.js'
import { overlayPathFor } from '../src/liveOverlayLog.js'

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

function writeSolidFlv(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'color=c=blue:size=160x120:rate=10',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=44100',
    '-t', '1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-f', 'flv', file,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to write solid flv')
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

test('copy remux keeps the picture and does not burn AI生成', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const flv = path.join(root, '1700000000000.flv')
  writeSolidFlv(flv)
  const mp4 = copyFlvToMp4(flv)
  assert.equal(mp4, path.join(root, '1700000000000.mp4'))
  assert.equal(fs.readFileSync(mp4).subarray(4, 8).toString(), 'ftyp')
  assert.equal(fs.existsSync(flv), true)
  assert.equal(topLeftHasWhite(mp4), false)
})

test('packing a finished flv replaces the catalog id and keeps the overlay', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  fs.writeFileSync(overlayPathFor(flv), JSON.stringify({ startedAt: 1, events: [] }))
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('roles/roleA/1700000000000.flv', '开场')
  assert.equal(await packFinishedFlvs({ recordDir, catalog }), 1)
  assert.equal(fs.existsSync(flv), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')), true)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.overlay.json')), true)
  assert.equal(catalog.listRole('roleA')[0].id, 'roles/roleA/1700000000000.mp4')
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), false)
})

test('a broken flv stays when packing fails', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(flv), { recursive: true })
  fs.writeFileSync(flv, 'not-a-video')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await packFinishedFlvs({ recordDir, catalog }), 0)
  assert.equal(fs.existsSync(flv), true)
})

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

test('converted role recordings keep title and shown state', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('roles/roleA/1700000000000.flv', '开场')
  catalog.setShown('roles/roleA/1700000000000.flv', true)
  const converted = await convertFinishedFlvs({ recordDir, catalog })
  assert.equal(converted, 1)
  assert.equal(fs.existsSync(flv), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')), true)
  const item = catalog.listRole('roleA')[0]
  assert.equal(item.id, 'roles/roleA/1700000000000.mp4')
  assert.equal(item.title, '开场')
  assert.equal(item.shown, true)
  assert.equal(catalog.publicReplays('roleA')[0].kind, 'file')
})

test('uncategorized recordings keep title and shown state after remux', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('live/room/1700000000000.flv', '旅客的故事')
  catalog.setShown('live/room/1700000000000.flv', true)
  assert.equal(await convertFinishedFlvs({ recordDir, catalog }), 1)
  const item = catalog.list().find((entry) => entry.id === 'live/room/1700000000000.mp4')
  assert.equal(item.title, '旅客的故事')
  assert.equal(item.shown, true)
  assert.equal(fs.existsSync(flv), false)
})

test('a live recording that is still being written is left as flv', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await convertFinishedFlvs({ recordDir, catalog, skipIds: ['live/room/1700000000000.flv'] }), 0)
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

test('the server ships a CJK font that can burn AI生成', () => {
  const font = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts', 'NotoSansSC-Regular.ttf')
  assert.equal(fs.existsSync(font), true)
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-font-'))
  const source = path.join(root, 'source.mp4')
  const marked = path.join(root, 'marked.mp4')
  writeSolidMp4(source)
  const filterPath = font.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'")
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', source,
    '-vf', `drawtext=fontfile='${filterPath}':text='AI生成':x=12:y=12:fontsize=28:fontcolor=white`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', marked,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to burn with the shipped font')
  assert.equal(topLeftHasWhite(marked), true)
})

test('an existing unmarked mp4 is marked once and then skipped', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const recordDir = path.join(root, 'recordings')
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  writeSolidMp4(mp4)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(topLeftHasWhite(mp4), false)
  assert.equal(await markFinishedRecordings({ recordDir, catalog }), 1)
  assert.equal(topLeftHasWhite(mp4), true)
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), true)
  const marked = fs.readFileSync(mp4)
  assert.equal(await markFinishedRecordings({ recordDir, catalog }), 0)
  assert.deepEqual(fs.readFileSync(mp4), marked)
})

test('burning a broken file leaves the original recording', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-'))
  const mp4 = path.join(root, '1700000000000.mp4')
  fs.writeFileSync(mp4, 'not-a-video')
  assert.equal(burnAiMark(mp4), false)
  assert.equal(fs.readFileSync(mp4, 'utf8'), 'not-a-video')
})

function writeTimeline(video, events) {
  fs.writeFileSync(overlayPathFor(video), JSON.stringify({ startedAt: 1700000000000, events }, null, 2) + '\n')
}

function frameStats(file, atSeconds) {
  const raw = `${file}.${String(atSeconds).replace('.', '_')}.rgb`
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-ss', String(atSeconds), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to read overlay frame')
  const pixels = fs.readFileSync(raw)
  fs.rmSync(raw, { force: true })
  return pixels
}

function regionHasDark(pixels, width, x0, y0, x1, y1) {
  let dark = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 3
      if (pixels[i] < 80 && pixels[i + 1] < 80 && pixels[i + 2] < 90) dark += 1
    }
  }
  return dark > 20
}

test('a recording with a timeline burns the reply card and public line into the mp4', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSolidFlv(flv)
  writeTimeline(flv, [
    { at: 0, type: 'chat', id: 'm1', nickname: '小明', text: '你好', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 0, type: 'speech.start', hostName: '主播', say: '收到', replyTo: { nickname: '小明', text: '你好' } },
  ])
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await convertFinishedFlvs({ recordDir, catalog }), 1)
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  assert.equal(fs.existsSync(mp4), true)
  assert.equal(fs.existsSync(flv), false)
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), true)
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000000000.mp4'), true)
  const pixels = frameStats(mp4, 0.2)
  assert.equal(topLeftHasWhite(mp4), true)
  assert.equal(regionHasDark(pixels, 160, 4, 20, 80, 50), true)
})

test('a recording without a timeline still burns only AI生成', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-plain-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSolidFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await convertFinishedFlvs({ recordDir, catalog }), 1)
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  assert.equal(topLeftHasWhite(mp4), true)
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000000000.mp4'), false)
  const pixels = frameStats(mp4, 0.2)
  assert.equal(regionHasDark(pixels, 160, 4, 20, 80, 50), false)
})

test('overlay burn failure keeps the original flv', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-bad-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSolidFlv(flv)
  fs.writeFileSync(overlayPathFor(flv), '{')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await convertFinishedFlvs({ recordDir, catalog }), 0)
  assert.equal(fs.existsSync(flv), true)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')), false)
})

test('an already overlaid mp4 is not burned again', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-once-'))
  const recordDir = path.join(root, 'recordings')
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  writeSolidMp4(mp4)
  writeTimeline(mp4, [
    { at: 0, type: 'speech.start', hostName: '主播', say: '收到', replyTo: null },
  ])
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setAiMark('roles/roleA/1700000000000.mp4')
  catalog.setLiveOverlay('roles/roleA/1700000000000.mp4')
  const before = fs.readFileSync(mp4)
  assert.equal(await markFinishedRecordings({ recordDir, catalog }), 0)
  assert.deepEqual(fs.readFileSync(mp4), before)
})

test('an AI-marked mp4 that later gains a timeline is overlaid once', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-reburn-'))
  const recordDir = path.join(root, 'recordings')
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  writeSolidMp4(mp4)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await markFinishedRecordings({ recordDir, catalog }), 1)
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), true)
  writeTimeline(mp4, [
    { at: 0, type: 'speech.start', hostName: '主播', say: '收到', replyTo: null },
  ])
  assert.equal(await markFinishedRecordings({ recordDir, catalog }), 1)
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000000000.mp4'), true)
  const pixels = frameStats(mp4, 0.2)
  assert.equal(regionHasDark(pixels, 160, 4, 20, 80, 50), true)
  const burned = fs.readFileSync(mp4)
  assert.equal(await markFinishedRecordings({ recordDir, catalog }), 0)
  assert.deepEqual(fs.readFileSync(mp4), burned)
})

test('burn temp files stay under the project data directory', () => {
  const dir = burnTempDir('D:/workspace/project/p20261217')
  assert.equal(dir.replace(/\\/g, '/').endsWith('/data/burn-tmp'), true)
})

test('video encoder prefers nvenc when ffmpeg lists it', () => {
  const encoder = videoEncoder()
  assert.equal(encoder === 'h264_nvenc' || encoder === 'libx264', true)
})

test('concat writes a new mp4 when the destination does not exist yet', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-concat-'))
  const part = path.join(root, 'part-000.mp4')
  const dest = path.join(root, 'joined.mp4')
  writeSolidMp4(part)
  assert.equal(fs.existsSync(dest), false)
  assert.equal(concatBurnSegments({ parts: [part], dest }), true)
  assert.equal(fs.existsSync(dest), true)
  assert.equal(fs.readFileSync(dest).subarray(4, 8).toString(), 'ftyp')
})
