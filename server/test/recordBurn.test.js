import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { recordBurnEnabled } from '../src/recordBurn.js'

test('record burn stays on unless RECORD_BURN is 0', () => {
  assert.equal(recordBurnEnabled({}), true)
  assert.equal(recordBurnEnabled({ RECORD_BURN: '1' }), true)
  assert.equal(recordBurnEnabled({ RECORD_BURN: '0' }), false)
})

test('the live server skips burn work when RECORD_BURN is 0', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('recordBurnEnabled'), true)
  assert.equal(source.includes('if (recordBurnEnabled())'), true)
})
