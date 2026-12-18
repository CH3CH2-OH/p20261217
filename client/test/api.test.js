import test from 'node:test'
import assert from 'node:assert/strict'
import { api } from '../src/api.js'

test('product save uses the admin bearer token', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method, options.headers.authorization, options.body])
    return { ok: true, json: async () => ({ items: [] }) }
  })
  await client.saveProducts({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/products')
  assert.equal(calls[0][1], 'PUT')
  assert.equal(calls[0][2], 'Bearer secret')
  assert.match(calls[0][3], /rose/)
})

test('save sends the bearer token and surfaces the field error', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.headers.authorization])
    return { ok: false, status: 400, json: async () => ({ error: 'appId' }) }
  })
  await assert.rejects(client.saveFunloom({ appId: '' }), /appId/)
  assert.equal(calls[0][1], 'Bearer secret')
})
