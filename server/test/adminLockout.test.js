import test from 'node:test'
import assert from 'node:assert/strict'
import { createAdminLockout } from '../src/adminLockout.js'

test('five remote login failures lock the ip until unlock', () => {
  const lockout = createAdminLockout()
  for (let i = 0; i < 4; i += 1) lockout.fail('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), false)
  lockout.fail('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), true)
  assert.deepEqual(lockout.lockedIps(), ['203.0.113.8'])
  lockout.unlock('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), false)
  assert.deepEqual(lockout.lockedIps(), [])
})

test('successful login clears failures and localhost never locks', () => {
  const lockout = createAdminLockout()
  lockout.fail('203.0.113.8')
  lockout.succeed('203.0.113.8')
  for (let i = 0; i < 4; i += 1) lockout.fail('203.0.113.8')
  assert.equal(lockout.locked('203.0.113.8'), false)
  for (let i = 0; i < 6; i += 1) lockout.fail('127.0.0.1')
  assert.equal(lockout.locked('127.0.0.1'), false)
  assert.deepEqual(lockout.lockedIps(), [])
})
