import test from 'node:test'
import assert from 'node:assert/strict'
import { callbackProblem, displayName, loginMessage, viewerExternalUserId } from '../src/funloom.js'

test('hosted login copy', () => {
  assert.equal(displayName({ id: 'abcdef123', nickname: '' }), '玩家abcdef')
  assert.match(loginMessage('NOT_HOSTED'), /funloom hosted dev/)
})

test('callback rejects a mismatched login state', () => {
  assert.equal(callbackProblem({ code: 'c', state: 'other', error: null, externalUserId: null }, 'expected', 'viewer-abcdef12'), '登录状态已失效，请重新点击 Funloom 登录')
  assert.equal(callbackProblem({ code: 'c', state: 'expected', error: null, externalUserId: null }, 'expected', 'viewer-abcdef12'), '')
})

test('viewer external id stays stable', () => {
  assert.equal(viewerExternalUserId('viewer-abcdef12'), 'viewer-abcdef12')
  assert.match(viewerExternalUserId(''), /^viewer-[a-f0-9]{16}$/)
})
