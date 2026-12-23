import test from 'node:test'
import assert from 'node:assert/strict'
import { loadAdminMedia } from '../src/adminMedia.js'

test('admin face pictures are fetched with the login session', async () => {
  const calls = []
  const src = await loadAdminMedia('/api/admin/roles/role1/faces/face1', () => 'session-token', async (url, options) => {
    calls.push([url, options.headers.authorization])
    return {
      ok: true,
      blob: async () => new Blob(['cover'], { type: 'image/jpeg' }),
    }
  })
  assert.equal(calls[0][0], '/api/admin/roles/role1/faces/face1')
  assert.equal(calls[0][1], 'Bearer session-token')
  assert.match(src, /^blob:/)
  URL.revokeObjectURL(src)
})

test('plain picture addresses stay unchanged', async () => {
  assert.equal(await loadAdminMedia('https://example.com/a.png', () => 'session-token', async () => {
    throw new Error('should not fetch')
  }), 'https://example.com/a.png')
  assert.equal(await loadAdminMedia('data:image/png;base64,YQ==', () => 'session-token', async () => {
    throw new Error('should not fetch')
  }), 'data:image/png;base64,YQ==')
})
