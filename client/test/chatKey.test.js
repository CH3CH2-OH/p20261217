import test from 'node:test'
import assert from 'node:assert/strict'
import { createChatKey } from '../src/chatKey.js'

test('chat key still works when the page cannot use randomUUID', () => {
  const key = createChatKey({
    getRandomValues(bytes) {
      for (let index = 0; index < bytes.length; index += 1) bytes[index] = index + 1
      return bytes
    },
  })
  assert.match(key, /^[A-Za-z0-9_-]{8,80}$/)
  assert.equal(key, '0102030405060708090a0b0c0d0e0f10')
})

test('chat key uses randomUUID when the browser provides it', () => {
  assert.equal(createChatKey({ randomUUID: () => 'chat-key-1' }), 'chat-key-1')
})
