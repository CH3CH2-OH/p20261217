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
    appSecret: 'fls_secretvalue',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  })
  assert.equal(saved.configured, true)
  assert.equal(saved.appSecretMask, '••••alue')
  assert.equal('appSecret' in saved, false)
  assert.deepEqual(store.publicFunloom(), { configured: true, appId: 'app-1', hostOrigin: '' })
  assert.equal(JSON.stringify(store.publicFunloom()).includes('fls_secretvalue'), false)
  const cli = JSON.parse(fs.readFileSync(path.join(root, 'funloom.config.json'), 'utf8'))
  assert.deepEqual(cli, {
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
  })
  const stored = JSON.parse(fs.readFileSync(path.join(root, 'data', 'funloom.json'), 'utf8'))
  assert.equal(stored.appSecret, 'fls_secretvalue')
  store.saveFunloom({
    appId: 'app-1',
    appSecret: '',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  })
  const kept = JSON.parse(fs.readFileSync(path.join(root, 'data', 'funloom.json'), 'utf8'))
  assert.equal(kept.appSecret, 'fls_secretvalue')
})

test('funloom validation names the bad field', () => {
  const store = createConfigStore({ dataDir: os.tmpdir(), projectRoot: os.tmpdir() })
  assert.throws(() => store.saveFunloom({ appId: '', appSecret: 's', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /appId/)
  assert.throws(() => store.saveFunloom({ appId: 'a', appSecret: '', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /appSecret/)
  assert.throws(() => store.saveFunloom({ appId: 'a', appSecret: 's', apiBaseUrl: 'ftp://a', frontendBaseUrl: 'http://b', hostOrigin: '' }), /apiBaseUrl/)
  assert.throws(() => store.saveFunloom({ appId: 'a', appSecret: 's', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: 'http://h/path' }), /hostOrigin/)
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
    ingestHost: '203.0.113.10',
  })
  assert.equal(store.adminGuhwoo().apiKeyMask, '••••cret')
  assert.equal(store.publicGuhwoo().configured, true)
  assert.equal('apiKey' in store.publicGuhwoo(), false)
  assert.equal(JSON.stringify(store.publicGuhwoo()).includes('rtmp://'), false)
  assert.match(store.adminGuhwoo().rtmpUrl, /^rtmp:\/\/203\.0\.113\.10:1935\/live\//)
  const streamKey = store.loadGuhwoo().streamKey
  store.saveGuhwoo({
    apiKey: '',
    image: 'https://example.com/b.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
  })
  assert.equal(store.loadGuhwoo().streamKey, streamKey)
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
  assert.equal(store.loadGuhwoo().image, 'https://example.com/b.png')
  assert.equal(store.loadGuhwoo().aspectRatio, 'auto')
  assert.equal(store.loadGuhwoo().brain, 'hosted')
  assert.equal(store.loadGuhwoo().language, 'zh')
  assert.equal(store.publicGuhwoo().hostName, '')
  store.saveGuhwoo({
    apiKey: '',
    hostName: 'Aster',
    image: 'https://example.com/b.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
  })
  assert.equal(store.publicGuhwoo().hostName, 'Aster')
  assert.throws(() => store.saveGuhwoo({
    apiKey: '', image: 'https://example.com/b.png', description: '外貌', voice: '温柔女声', persona: '主持', ingestHost: '203.0.113.10', hostName: '名'.repeat(33),
  }), /hostName/)
})

test('guhwoo session settings are saved and extra push urls stay off the public view', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '',
    brain: 'none',
    language: 'en',
    aspectRatio: '16:9',
    ingestHost: '203.0.113.10',
    maxDurationSeconds: 1800,
    idleTimeoutSeconds: 300,
    idlePrompt: '她看向镜头，轻轻点头',
    startImage: 'sofa',
    scenes: [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '一角有落地灯的沙发' }],
    extraRtmpUrls: ['rtmps://live.example.com/app/key'],
  })
  const saved = store.loadGuhwoo()
  assert.equal(saved.brain, 'none')
  assert.equal(saved.language, 'en')
  assert.equal(saved.maxDurationSeconds, 1800)
  assert.equal(saved.idleTimeoutSeconds, 300)
  assert.equal(saved.startImage, 'sofa')
  assert.deepEqual(saved.scenes, [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '一角有落地灯的沙发' }])
  assert.deepEqual(saved.extraRtmpUrls, ['rtmps://live.example.com/app/key'])
  assert.equal(JSON.stringify(store.publicGuhwoo()).includes('live.example.com'), false)
  assert.equal(store.adminGuhwoo().extraRtmpUrls[0], 'rtmps://live.example.com/app/key')
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '',
    brain: 'none',
    language: 'en',
    ingestHost: '203.0.113.10',
    voiceSource: 'client',
    idlePrompt: '看镜头 | 2\n整理头发 | 1',
  })
  assert.equal(store.loadGuhwoo().voiceSource, 'client')
  assert.deepEqual(store.loadGuhwoo().idleActions, [
    { prompt: '看镜头', weight: 2 },
    { prompt: '整理头发', weight: 1 },
  ])
  assert.throws(() => store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '温柔女声', persona: '主持', ingestHost: '203.0.113.10', brain: 'other',
  }), /brain/)
  assert.throws(() => store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '温柔女声', persona: '主持', ingestHost: '203.0.113.10', extraRtmpUrls: ['rtmp://a.example/a', 'rtmp://b.example/b', 'rtmp://c.example/c', 'rtmp://d.example/d', 'rtmp://e.example/e'],
  }), /extraRtmpUrls/)
})
