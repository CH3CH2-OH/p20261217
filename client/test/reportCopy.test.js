import test from 'node:test'
import assert from 'node:assert/strict'
import { reportedLine } from '../src/reportCopy.js'

test('reported danmaku shows nickname and text', () => {
  assert.equal(reportedLine('小北', '晚上好！'), '小北：晚上好！')
  assert.equal(reportedLine('', '来啦'), '玩家：来啦')
})
