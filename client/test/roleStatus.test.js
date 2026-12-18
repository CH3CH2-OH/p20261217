import test from 'node:test'
import assert from 'node:assert/strict'
import { roleStatusText } from '../src/roleStatus.js'

test('role cards use the overview status lines', () => {
  assert.equal(roleStatusText({ published: true, active: true }), '已发布 · 当前在播')
  assert.equal(roleStatusText({ published: true, active: false }), '已发布')
  assert.equal(roleStatusText({ published: false, active: false }), '草稿')
})
