import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { createRecordBurnQueue } from '../src/recordBurnQueue.js'

test('burn queue runs one clip at a time and keeps later clips waiting', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1.flv'), 'flv')
  fs.writeFileSync(path.join(roleDir, '2.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const started = []
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (id, control) => {
      started.push(id)
      await control.waitIfPaused()
      return { ok: true }
    },
  })
  const ids = catalog.list().map((item) => item.id)
  await queue.start(ids[0])
  await queue.idle()
  assert.deepEqual(started, [ids[0]])
  await queue.start(ids[1])
  await queue.idle()
  assert.deepEqual(started, ids)
})

test('pause stops the current clip and resume continues it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  fs.mkdirSync(recordDir, { recursive: true })
  fs.writeFileSync(path.join(recordDir, '1.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  let pausedAt = 0
  let pausedOnce = false
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (id, control) => {
      if (!pausedOnce) {
        control.progress(40)
        pausedOnce = true
        queue.pause(id)
        pausedAt = control.progressValue()
        await control.waitIfPaused()
        if (control.paused()) return { ok: false, paused: true }
      }
      control.progress(100)
      return { ok: true }
    },
  })
  const id = catalog.list()[0].id
  const running = queue.start(id)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(queue.snapshot().items[0].status, 'paused')
  assert.equal(pausedAt, 40)
  await queue.start(id)
  await running
  await queue.idle()
  assert.equal(queue.snapshot().items[0].progress, 100)
})

test('pausing one clip leaves another queued clip able to start', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1.flv'), 'flv')
  fs.writeFileSync(path.join(roleDir, '2.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const started = []
  let releaseFirst = () => {}
  const firstGate = new Promise((resolve) => { releaseFirst = resolve })
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (id, control) => {
      started.push(id)
      if (started.length === 1) {
        await firstGate
        await control.waitIfPaused()
        if (control.paused()) return { ok: false, paused: true }
      }
      return { ok: true }
    },
  })
  const ids = catalog.list().map((item) => item.id)
  const running = queue.start(ids[0])
  await new Promise((resolve) => setTimeout(resolve, 20))
  await queue.start(ids[1])
  queue.pause(ids[0])
  releaseFirst()
  await queue.idle()
  await running
  assert.equal(started.includes(ids[1]), true)
  assert.equal(queue.snapshot().items.find((item) => item.id === ids[0]).status, 'paused')
  assert.equal(queue.snapshot().items.find((item) => item.id === ids[1]).status, 'done')
})

test('dropping a burning clip stops the burn instead of finishing it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  fs.mkdirSync(recordDir, { recursive: true })
  fs.writeFileSync(path.join(recordDir, '1.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  let finished = false
  let release = () => {}
  const gate = new Promise((resolve) => { release = resolve })
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (id, control) => {
      await gate
      await control.waitIfPaused()
      if (control.paused()) return { ok: false, paused: true }
      finished = true
      return { ok: true }
    },
  })
  const id = catalog.list()[0].id
  const running = queue.start(id)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(queue.snapshot().current, id)
  queue.drop(id)
  release()
  await running
  await queue.idle()
  assert.equal(finished, false)
  assert.equal(queue.snapshot().current, '')
})
