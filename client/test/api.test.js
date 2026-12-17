import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/api.js'

test('save sends the bearer token and surfaces the field error', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.headers.authorization])
    return { ok: false, status: 400, json: async () => ({ error: 'appId' }) }
  })
  await assert.rejects(client.saveFunloom({ appId: '' }), /appId/)
  assert.equal(calls[0][1], 'Bearer secret')
})
