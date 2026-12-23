import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveStatus } from '../src/liveStatus.js'

test('official live snapshot is saved, reread, and cleared', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-status-'))
  const store = createLiveStatus({ dataDir })
  assert.equal(store.read(), null)
  store.save({
    status: 'live',
    hostName: 'Aster',
    stage: '真正在开播',
    stages: [{ text: '正在开播' }, { text: '真正在开播' }],
  })
  const file = path.join(dataDir, 'liveStatus.json')
  assert.equal(fs.existsSync(file), true)
  assert.deepEqual(store.read(), {
    status: 'live',
    hostName: 'Aster',
    stage: '真正在开播',
    stages: [{ text: '正在开播' }, { text: '真正在开播' }],
  })
  store.clear()
  assert.equal(store.read(), null)
  assert.equal(fs.existsSync(file), false)
})
