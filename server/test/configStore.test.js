import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createConfigStore, maskApiKey } from '../src/configStore.js'

test('maskApiKey keeps the last four characters', () => {
  assert.equal(maskApiKey(null), null)
  assert.equal(maskApiKey('gw_live_abcd'), '••••abcd')
})

test('funloom save writes both files and public view hides base urls', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.deepEqual(store.publicFunloom(), { configured: false, appId: null, hostOrigin: null })
  const saved = store.saveFunloom({
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  })
  assert.equal(saved.configured, true)
  assert.deepEqual(store.publicFunloom(), { configured: true, appId: 'app-1', hostOrigin: '' })
  const cli = JSON.parse(fs.readFileSync(path.join(root, 'funloom.config.json'), 'utf8'))
  assert.deepEqual(cli, {
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
  })
})

test('funloom validation names the bad field', () => {
  const store = createConfigStore({ dataDir: os.tmpdir(), projectRoot: os.tmpdir() })
  assert.throws(() => store.saveFunloom({ appId: '', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /appId/)
  assert.throws(() => store.saveFunloom({ appId: 'a', apiBaseUrl: 'ftp://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /apiBaseUrl/)
  assert.throws(() => store.saveFunloom({ appId: 'a', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: 'http://h/path' }), /hostOrigin/)
})

test('guhwoo save masks the key and an empty key keeps the old one', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    aspectRatio: '9:16',
  })
  assert.equal(store.adminGuhwoo().apiKeyMask, '••••cret')
  assert.equal(store.publicGuhwoo().configured, true)
  assert.equal('apiKey' in store.publicGuhwoo(), false)
  store.saveGuhwoo({
    apiKey: '',
    image: 'https://example.com/b.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
  })
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
  assert.equal(store.loadGuhwoo().image, 'https://example.com/b.png')
  assert.equal(store.loadGuhwoo().aspectRatio, 'auto')
})
