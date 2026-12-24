import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { recordBurnAllowed, recordBurnEnabled } from '../src/recordBurn.js'

test('record burn stays on unless RECORD_BURN is 0', () => {
  assert.equal(recordBurnEnabled({}), true)
  assert.equal(recordBurnEnabled({ RECORD_BURN: '1' }), true)
  assert.equal(recordBurnEnabled({ RECORD_BURN: '0' }), false)
})

test('the live server packs finished flv files and still skips burn work when RECORD_BURN is 0', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('packFinishedFlvs'), true)
  assert.equal(source.includes('convertFinishedFlvs'), false)
  assert.equal(source.includes('markFinishedRecordings'), false)
})

test('the live server no longer starts hls playback', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('createLiveHls'), false)
  assert.equal(source.includes('hls.start'), false)
  assert.equal(source.includes('/media/role-test.m3u8'), false)
  assert.equal(source.includes('packFinishedFlvs'), true)
})

test('production RECORD_BURN=0 ignores the basic-page switch', () => {
  assert.equal(recordBurnAllowed({ env: { RECORD_BURN: '0' }, schedule: { recordBurn: true } }), false)
})

test('local burn follows the basic-page switch', () => {
  assert.equal(recordBurnAllowed({ env: {}, schedule: { recordBurn: true } }), true)
  assert.equal(recordBurnAllowed({ env: {}, schedule: { recordBurn: false } }), false)
  assert.equal(recordBurnAllowed({ env: {}, schedule: {} }), false)
})
