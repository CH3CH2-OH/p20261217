import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createAvatarStore } from '../src/avatarStore.js'

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function storeWith(fetchImpl) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'avatars-'))
  return {
    dir,
    store: createAvatarStore({ dir, fetch: fetchImpl }),
  }
}

test('localize downloads a remote image and returns a same-origin avatar path', async () => {
  const { dir, store } = storeWith(async (url) => {
    assert.equal(url, 'http://neo.kurangames.cn/interactive-fiction-game-avatar/a.png')
    return {
      ok: true,
      url,
      headers: { get: (name) => (name === 'content-type' ? 'image/png' : null) },
      arrayBuffer: async () => png,
    }
  })
  const local = await store.localize('http://neo.kurangames.cn/interactive-fiction-game-avatar/a.png')
  assert.match(local, /^\/media\/avatars\/[a-f0-9]{64}\.png$/)
  const file = store.fileForPublic(local.slice('/media/avatars/'.length))
  assert.equal(path.dirname(file), dir)
  assert.deepEqual(fs.readFileSync(file), png)
})

test('localize reuses an already downloaded avatar for the same source URL', async () => {
  let downloads = 0
  const { store } = storeWith(async (url) => {
    downloads += 1
    return {
      ok: true,
      url,
      headers: { get: () => 'image/png' },
      arrayBuffer: async () => png,
    }
  })
  const first = await store.localize('https://cdn.example/a.png')
  const second = await store.localize('https://cdn.example/a.png')
  assert.equal(first, second)
  assert.equal(downloads, 1)
})

test('localize returns an empty avatar when download fails or the URL is not a public image', async () => {
  const { store } = storeWith(async () => ({ ok: false, status: 404, headers: { get: () => null }, arrayBuffer: async () => Buffer.alloc(0) }))
  assert.equal(await store.localize(''), '')
  assert.equal(await store.localize('javascript:alert(1)'), '')
  assert.equal(await store.localize('http://127.0.0.1/secret.png'), '')
  assert.equal(await store.localize('http://neo.kurangames.cn/missing.png'), '')
})

test('fileForPublic rejects path traversal and unknown files', () => {
  const { store } = storeWith(async () => { throw new Error('unused') })
  assert.equal(store.fileForPublic('../secret.png'), null)
  assert.equal(store.fileForPublic('missing.png'), null)
})
