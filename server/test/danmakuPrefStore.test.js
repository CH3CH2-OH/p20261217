import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createDanmakuPrefStore } from '../src/danmakuPrefStore.js'

function store() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'danmaku-prefs-'))
  return { dataDir, prefs: createDanmakuPrefStore({ dataDir }) }
}

test('a saved default danmaku stays with that player', () => {
  const { dataDir, prefs } = store()
  assert.deepEqual(prefs.current('p1'), { itemId: '' })
  assert.deepEqual(prefs.save('p1', 'item_blue'), { itemId: 'item_blue' })
  assert.deepEqual(prefs.current('p1'), { itemId: 'item_blue' })
  assert.deepEqual(prefs.current('p2'), { itemId: '' })
  const again = createDanmakuPrefStore({ dataDir })
  assert.deepEqual(again.current('p1'), { itemId: 'item_blue' })
})

test('clearing the default danmaku removes that player preference', () => {
  const { prefs } = store()
  prefs.save('p1', 'item_blue')
  assert.deepEqual(prefs.save('p1', ''), { itemId: '' })
  assert.deepEqual(prefs.current('p1'), { itemId: '' })
})
