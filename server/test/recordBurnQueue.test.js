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
  await queue.start()
  await queue.idle()
  assert.deepEqual(started, catalog.list().map((item) => item.id))
})

test('pause stops the current clip and resume continues it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  fs.mkdirSync(recordDir, { recursive: true })
  fs.writeFileSync(path.join(recordDir, '1.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  let pausedAt = 0
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (_id, control) => {
      control.progress(40)
      queue.pause()
      pausedAt = control.progressValue()
      await control.waitIfPaused()
      control.progress(100)
      return { ok: true }
    },
  })
  const running = queue.start()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(queue.snapshot().paused, true)
  assert.equal(pausedAt, 40)
  queue.resume()
  await running
  assert.equal(queue.snapshot().items[0].progress, 100)
})
