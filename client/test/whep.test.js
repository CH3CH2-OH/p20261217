import test from 'node:test'
import assert from 'node:assert/strict'
import { retryDelay, closedReason } from '../src/whep.js'

test('whep retry and closed reasons', () => {
  assert.equal(retryDelay({ headers: { get: () => '2' } }, 0), 2000)
  assert.equal(retryDelay({ headers: { get: () => null } }, 0), 1000)
  assert.equal(retryDelay({ headers: { get: () => null } }, 30000), null)
  assert.equal(closedReason('balance_exhausted'), '余额不足')
  assert.equal(closedReason('client'), '主播已结束')
})
