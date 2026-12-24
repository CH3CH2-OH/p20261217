import test from 'node:test'
import assert from 'node:assert/strict'
import { isAllowedOrigin } from '../src/origins.js'

test('allows configured origins and private-network pages', () => {
  const allowed = ['http://localhost:5173']
  assert.equal(isAllowedOrigin('', allowed), true)
  assert.equal(isAllowedOrigin('http://localhost:5173', allowed), true)
  assert.equal(isAllowedOrigin('http://192.168.1.20:5173', allowed), true)
  assert.equal(isAllowedOrigin('http://10.0.0.8:3000', allowed), true)
  assert.equal(isAllowedOrigin('http://172.16.4.2:5173', allowed), true)
  assert.equal(isAllowedOrigin('http://100.64.164.2:5173', allowed), true)
  assert.equal(isAllowedOrigin('http://100.64.164.2:3010', allowed), true)
  assert.equal(isAllowedOrigin('http://100.127.0.1:3010', allowed), true)
  assert.equal(isAllowedOrigin('http://100.63.255.255:3010', allowed), false)
  assert.equal(isAllowedOrigin('http://100.128.0.1:3010', allowed), false)
  assert.equal(isAllowedOrigin('https://evil.example', allowed), false)
  assert.equal(isAllowedOrigin('http://192.168.1.20.evil.example', allowed), false)
  assert.equal(isAllowedOrigin('http://8.8.8.8:5173', allowed), false)
})
