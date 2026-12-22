import test from 'node:test'
import assert from 'node:assert/strict'
import { isKkAmount, kkAmount } from '../src/kkAmount.js'

test('client KK amounts keep at most two decimal places', () => {
  assert.equal(kkAmount(135.67), 135.67)
  assert.equal(kkAmount(10), 10)
  assert.equal(isKkAmount(1.5), true)
  assert.equal(kkAmount(1.234), null)
  assert.equal(kkAmount(-0.01), null)
})
