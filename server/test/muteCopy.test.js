import test from 'node:test'
import assert from 'node:assert/strict'
import { muteDurationCopy, muteNotice } from '../src/muteCopy.js'

test('mute duration copy uses minutes hours and days', () => {
  assert.equal(muteDurationCopy(10 * 60 * 1000), '10分钟')
  assert.equal(muteDurationCopy(90 * 60 * 1000), '1小时30分钟')
  assert.equal(muteDurationCopy(24 * 60 * 60 * 1000), '1天')
  assert.equal(muteDurationCopy(30 * 1000), '1分钟')
})

test('mute notice uses the required wording', () => {
  assert.equal(
    muteNotice(10 * 60 * 1000),
    '禁止发言 10分钟，原因：因发言不当，被其他用户举报弹幕',
  )
})
