import test from 'node:test'
import assert from 'node:assert/strict'
import { displayName, loginMessage } from '../src/funloom.js'

test('hosted login copy', () => {
  assert.equal(displayName({ id: 'abcdef123', nickname: '' }), '玩家abcdef')
  assert.match(loginMessage('NOT_HOSTED'), /funloom hosted dev/)
})
