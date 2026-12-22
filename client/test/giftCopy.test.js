import test from 'node:test'
import assert from 'node:assert/strict'
import { diamondLabel, giftCaption } from '../src/giftCopy.js'

test('gift copy uses KK coins and the send caption', () => {
  assert.equal(diamondLabel(10), '10 KK币')
  assert.equal(diamondLabel(135.67), '135.67 KK币')
  assert.equal(giftCaption('玫瑰'), '送出了玫瑰')
})
