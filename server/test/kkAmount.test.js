import test from 'node:test'
import assert from 'node:assert/strict'
import { addKk, isKkAmount, kkAmount, subKk } from '../src/kkAmount.js'

test('KK amounts keep at most two decimal places', () => {
  assert.equal(kkAmount(135.67), 135.67)
  assert.equal(kkAmount(10), 10)
  assert.equal(kkAmount(1.5), 1.5)
  assert.equal(kkAmount(0), 0)
  assert.equal(isKkAmount(135.67), true)
  assert.equal(kkAmount(1.234), null)
  assert.equal(kkAmount(-1), null)
  assert.equal(kkAmount(Number.NaN), null)
})

test('KK arithmetic stays on two decimal places', () => {
  assert.equal(subKk(135.67, 1), 134.67)
  assert.equal(subKk(10.1, 1.1), 9)
  assert.equal(addKk(134.67, 1), 135.67)
  assert.equal(addKk(0.1, 0.2), 0.3)
})
