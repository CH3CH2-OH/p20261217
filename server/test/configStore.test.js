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

function funloomPayload(overrides = {}) {
  return {
    active: 'official',
    official: {
      appId: 'app-1',
      appSecret: 'fls_secretvalue',
      apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
      hostOrigin: '',
    },
    test: {
      appId: '',
      appSecret: '',
      apiBaseUrl: '',
      frontendBaseUrl: '',
      hostOrigin: '',
    },
    ...overrides,
  }
}

test('funloom save writes both files and public view hides base urls', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.deepEqual(store.publicFunloom(), { configured: false, appId: null, hostOrigin: null })
  const saved = store.saveFunloom(funloomPayload())
  assert.equal(saved.configured, true)
  assert.equal(saved.active, 'official')
  assert.equal(saved.official.appSecretMask, '••••alue')
  assert.equal(saved.test.appSecretMask, null)
  assert.equal('appSecret' in saved.official, false)
  assert.deepEqual(store.publicFunloom(), { configured: true, appId: 'app-1', hostOrigin: '' })
  assert.equal(JSON.stringify(store.publicFunloom()).includes('fls_secretvalue'), false)
  const cli = JSON.parse(fs.readFileSync(path.join(root, 'funloom.config.json'), 'utf8'))
  assert.deepEqual(cli, {
    appId: 'app-1',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
  })
  const stored = JSON.parse(fs.readFileSync(path.join(root, 'data', 'funloom.json'), 'utf8'))
  assert.equal(stored.active, 'official')
  assert.equal(stored.official.appSecret, 'fls_secretvalue')
  store.saveFunloom(funloomPayload({ official: { ...funloomPayload().official, appSecret: '' } }))
  const kept = JSON.parse(fs.readFileSync(path.join(root, 'data', 'funloom.json'), 'utf8'))
  assert.equal(kept.official.appSecret, 'fls_secretvalue')
})

test('funloom validation names the bad field', () => {
  const store = createConfigStore({ dataDir: os.tmpdir(), projectRoot: os.tmpdir() })
  assert.throws(() => store.saveFunloom(funloomPayload({ official: { appId: '', appSecret: 's', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: '' } })), /正式\.appId/)
  assert.throws(() => store.saveFunloom(funloomPayload({ official: { appId: 'a', appSecret: '', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: '' } })), /正式\.appSecret/)
  assert.throws(() => store.saveFunloom(funloomPayload({ official: { appId: 'a', appSecret: 's', apiBaseUrl: 'ftp://a', frontendBaseUrl: 'http://b', hostOrigin: '' } })), /正式\.apiBaseUrl/)
  assert.throws(() => store.saveFunloom(funloomPayload({ official: { appId: 'a', appSecret: 's', apiBaseUrl: 'http://a', frontendBaseUrl: 'http://b', hostOrigin: 'http://h/path' } })), /正式\.hostOrigin/)
})

test('legacy funloom file loads as official and stays active', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  fs.mkdirSync(path.join(root, 'data'))
  fs.writeFileSync(path.join(root, 'data', 'funloom.json'), JSON.stringify({
    appId: 'app-legacy',
    appSecret: 'fls_legacysecret',
    apiBaseUrl: 'http://neo.kurangames.cn',
    frontendBaseUrl: 'http://neo.kurangames.cn/funloom',
    hostOrigin: '',
  }))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.equal(store.loadFunloom().appId, 'app-legacy')
  assert.equal(store.adminFunloom().active, 'official')
  assert.equal(store.adminFunloom().test.appId, '')
  assert.equal(store.publicFunloom().appId, 'app-legacy')
})

test('funloom can save a complete test profile without switching', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom(funloomPayload())
  const saved = store.saveFunloom(funloomPayload({
    test: {
      appId: 'app-test',
      appSecret: 'fls_testsecret',
      apiBaseUrl: 'http://test.example',
      frontendBaseUrl: 'http://test.example/funloom',
      hostOrigin: '',
    },
  }))
  assert.equal(saved.switched, false)
  assert.equal(saved.active, 'official')
  assert.equal(store.loadFunloom().appId, 'app-1')
  assert.equal(store.adminFunloom().test.appId, 'app-test')
  assert.equal(store.adminFunloom().test.appSecretMask, '••••cret')
})

test('funloom refuses to switch to an incomplete test profile', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom(funloomPayload())
  assert.throws(() => store.saveFunloom(funloomPayload({ active: 'test' })), /请先填完整目标配置/)
  assert.equal(store.adminFunloom().active, 'official')
  assert.equal(store.loadFunloom().appId, 'app-1')
})

test('funloom switch uses the test profile and rewrites the cli file', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom(funloomPayload({
    test: {
      appId: 'app-test',
      appSecret: 'fls_testsecret',
      apiBaseUrl: 'http://test.example',
      frontendBaseUrl: 'http://test.example/funloom',
      hostOrigin: '',
    },
  }))
  const saved = store.saveFunloom(funloomPayload({
    active: 'test',
    official: { ...funloomPayload().official, appSecret: '' },
    test: {
      appId: 'app-test',
      appSecret: '',
      apiBaseUrl: 'http://test.example',
      frontendBaseUrl: 'http://test.example/funloom',
      hostOrigin: '',
    },
  }))
  assert.equal(saved.switched, true)
  assert.equal(saved.active, 'test')
  assert.equal(store.loadFunloom().appId, 'app-test')
  assert.deepEqual(store.publicFunloom(), { configured: true, appId: 'app-test', hostOrigin: '' })
  const cli = JSON.parse(fs.readFileSync(path.join(root, 'funloom.config.json'), 'utf8'))
  assert.equal(cli.appId, 'app-test')
})

test('guhwoo save keeps the stream key and only updates ingest', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    aspectRatio: '9:16',
    ingestHost: '203.0.113.10',
  })
  assert.equal(store.adminGuhwoo().configured, true)
  assert.equal(store.adminGuhwoo().ingestHost, '203.0.113.10')
  assert.equal(store.publicGuhwoo().configured, false)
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
    ingestPort: 11913,
  })
  assert.equal(store.loadGuhwoo().streamKey, streamKey)
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
  assert.equal(store.adminGuhwoo().ingestPort, 11913)
  assert.match(store.adminGuhwoo().rtmpUrl, /^rtmp:\/\/203\.0\.113\.10:11913\/live\//)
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
  assert.equal(store.adminGuhwoo().ingestHost, '203.0.113.10')
  assert.equal(store.publicGuhwoo().hostName, '')
  assert.throws(() => store.saveGuhwoo({ ingestHost: '' }), /ingestHost/)
})

test('guhwoo ingest save ignores character fields and extra push urls', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '',
    brain: 'none',
    aspectRatio: '16:9',
    ingestHost: '203.0.113.10',
    maxDurationSeconds: 1800,
    idleTimeoutSeconds: 300,
    idlePrompt: '她看向镜头，轻轻点头',
    startImage: 'sofa',
    scenes: [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '一角有落地灯的沙发' }],
    extraRtmpUrls: ['rtmps://live.example.com/app/key'],
  })
  assert.equal(store.adminGuhwoo().ingestHost, '203.0.113.10')
  assert.equal('brain' in store.adminGuhwoo(), false)
  assert.equal('extraRtmpUrls' in store.adminGuhwoo(), false)
  assert.equal(JSON.stringify(store.publicGuhwoo()).includes('live.example.com'), false)
  assert.deepEqual(store.loadGuhwoo().extraRtmpUrls || [], [])
  assert.throws(() => store.saveGuhwoo({ ingestHost: '' }), /ingestHost/)
})

test('roles overview lists cards and the active role is what goes on air', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
  })
  const seeded = store.createRole().roles.find((role) => role.name === '新角色')
  store.saveRole(seeded.id, {
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    gender: '女', published: true,
    active: true,
  })
  const listed = store.listRoles()
  assert.equal(listed.roles.length, 1)
  assert.equal(listed.roles[0].name, 'Aster')
  assert.equal(listed.roles[0].image, 'https://example.com/aster.png')
  assert.equal(listed.roles[0].published, true)
  assert.equal(listed.roles[0].active, true)
  assert.equal(JSON.stringify(listed).includes('gw_live_secret'), false)

  const created = store.createRole()
  const draft = created.roles.find((role) => role.name === '新角色')
  assert.equal(draft.published, false)
  assert.equal(draft.active, false)
  assert.equal(draft.image, '')

  const copied = store.copyRole(listed.roles[0].id)
  const copy = copied.roles.find((role) => role.name === 'Aster 副本')
  assert.equal(copy.published, false)
  assert.equal(copy.active, false)
  assert.equal(copy.image, 'https://example.com/aster.png')

  store.saveRole(draft.id, {
    hostName: '琳',
    image: 'https://example.com/lin-cover.png',
    gender: '女', published: true,
    active: false,
    gender: '女',
    roomTitle: '午夜酒馆',
    personaLook: '温和而成熟',
    openingVoice: '低沉，语速缓慢',
    boundary: '可聊旅途',
    autoSwitch: true,
    replays: [{ title: '开场', seconds: 42 }],
    faces: [{ name: '举杯微笑', image: 'data:image/png;base64,aGVsbG8=', opening: true, targets: ['扑克牌'], condition: '准备举杯', maxRounds: '不限' }],
  })
  const detail = store.roleDetail(draft.id)
  assert.equal(store.listRoles().roles.find((role) => role.name === '琳').image, `/api/admin/roles/${draft.id}/faces/${detail.faces[0].id}`)
  assert.equal(detail.published, true)
  assert.equal(detail.active, false)
  assert.equal(detail.gender, '女')
  assert.equal(detail.roomTitle, '午夜酒馆')
  assert.equal(detail.personaLook, '温和而成熟')
  assert.equal(detail.openingVoice, '低沉，语速缓慢')
  assert.equal(detail.boundary, '可聊旅途')
  assert.equal(detail.autoSwitch, true)
  assert.deepEqual(detail.replays, [{ title: '开场', seconds: 42 }])
  assert.equal(detail.faces[0].name, '举杯微笑')
  assert.equal(detail.faces[0].opening, true)
  assert.equal(store.loadGuhwoo().hostName, 'Aster')

  store.saveRole(draft.id, {
    hostName: '琳',
    image: 'https://example.com/lin.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    gender: '女', published: true,
    active: true,
  })
  assert.equal(store.loadGuhwoo().hostName, '琳')
  assert.equal(store.loadGuhwoo().image, 'data:image/png;base64,aGVsbG8=')
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
  const after = store.listRoles().roles
  assert.equal(after.find((role) => role.name === '琳').active, true)
  assert.equal(after.find((role) => role.name === 'Aster').active, false)

  store.deleteRole(draft.id)
  assert.equal(store.listRoles().roles.some((role) => role.name === '琳'), false)
  assert.equal(store.publicGuhwoo().configured, false)
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
})

test('saving a role can change the public ingest port used in the RTMP URL', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
    ingestPort: 11913,
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    gender: '女', published: true,
    active: true,
    ingestHost: '203.0.113.10',
    ingestPort: 10206,
  })
  assert.equal(store.loadGuhwoo().ingestPort, 10206)
  assert.equal(store.roleDetail(roleId).ingestPort, 10206)
  assert.match(store.roleDetail(roleId).rtmpUrl, /^rtmp:\/\/203\.0\.113\.10:10206\/live\//)
  store.saveRole(roleId, {
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    gender: '女', published: true,
    active: true,
  })
  assert.equal(store.loadGuhwoo().ingestPort, 10206)
  assert.throws(() => store.saveRole(roleId, {
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    gender: '女', published: true,
    active: true,
    ingestPort: 0,
  }), /ingestPort/)
  assert.equal(store.loadGuhwoo().ingestPort, 10206)
})

test('face scene ids stay stable across saves', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '豆包',
    gender: '女', published: true,
    faces: [
      { name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
      { name: '厨房', image: 'data:image/jpeg;base64,Yg==', opening: true },
    ],
  })
  const first = store.roleDetail(roleId).faces.map((face) => face.id)
  assert.deepEqual(first, ['face1', 'face2'])
  store.saveRole(roleId, {
    hostName: '豆包',
    gender: '女', published: true,
    faces: [
      { id: 'face2', name: '厨房', image: 'data:image/jpeg;base64,Yg==', opening: true },
      { id: 'customRoom', name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
    ],
  })
  assert.deepEqual(store.roleDetail(roleId).faces.map((face) => [face.id, face.name, face.opening]), [
    ['face2', '厨房', true],
    ['customRoom', '卧室', false],
  ])
})

test('live scenes come from later faces and ignore tools scenes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
    scenes: [{ id: 'sofa', image: 'https://example.com/sofa.jpg', description: '沙发' }],
    startImage: 'sofa',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: '豆包',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    gender: '女', published: true,
    active: true,
    faces: [
      { name: '举杯微笑', image: 'data:image/png;base64,aGVsbG8=', opening: false },
      { name: '扑克牌', image: 'data:image/jpeg;base64,YQ==', opening: true },
      { name: '空图', image: '', opening: false },
    ],
  })
  assert.deepEqual(store.prepareLiveScenes(), {
    scenes: [{ id: 'face1', image: 'data:image/png;base64,aGVsbG8=', description: '举杯微笑' }],
    startImage: '',
  })
  assert.equal(store.loadOfficialGuhwoo().image, 'data:image/jpeg;base64,YQ==')
  assert.throws(() => store.saveRole(roleId, {
    gender: '女', published: true,
    active: true,
    faces: [{ name: '差分1', image: '', opening: true }],
  }), /请填写形象图片/)
})

test('reply line range rejects out-of-order or non-integer values', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  const roleId = store.createRole().roles[0].id
  const base = {
    hostName: '琳', image: 'https://example.com/lin.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  }
  assert.throws(() => store.saveRole(roleId, { ...base, minReplyLines: 5, maxReplyLines: 2 }), /minReplyLines/)
  assert.throws(() => store.saveRole(roleId, { ...base, minReplyLines: 1.5 }), /minReplyLines/)
  assert.throws(() => store.saveRole(roleId, { ...base, maxReplyLines: -1 }), /maxReplyLines/)
  assert.throws(() => store.saveRole(roleId, { ...base, minReplyLines: 0, maxReplyLines: 3 }), /minReplyLines/)
  store.saveRole(roleId, { ...base, minReplyLines: 2, maxReplyLines: 4 })
  assert.equal(store.roleDetail(roleId).minReplyLines, 2)
  assert.equal(store.roleDetail(roleId).maxReplyLines, 4)
})

test('live start refuses a published role whose character picture is missing', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'roles.json'), JSON.stringify({
    activeId: 'roleempty',
    roles: [{
      id: 'roleempty',
      hostName: '豆包',
      image: '',
      description: '外貌',
      voice: '声音',
      persona: '人设',
      gender: '女',
      published: true,
      faces: [{ id: 'face1', name: '差分1', image: '', opening: true }],
    }],
  }))
  const store = createConfigStore({ dataDir, projectRoot: root })
  assert.throws(() => store.prepareLiveScenes(), /请填写形象图片/)
})

test('live scenes refuse more than 19 pictured faces', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  const faces = Array.from({ length: 21 }, (_, index) => ({
    name: index === 0 ? '差分1' : `差分${index}`,
    image: `data:image/jpeg;base64,${Buffer.from(`face${index + 1}`).toString('base64')}`,
    opening: index === 0,
  }))
  store.saveRole(roleId, {
    hostName: 'Aster',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    gender: '女', published: true,
    active: true,
    faces,
  })
  assert.equal(store.roleDetail(roleId).faces.length, 21)
  assert.throws(() => store.prepareLiveScenes(), /差分图片最多 19 张/)
  assert.throws(() => store.roleTestConfig(roleId), /差分图片最多 19 张/)
  store.saveRole(roleId, {
    gender: '女', published: true,
    active: true,
    faces: faces.slice(0, 20).concat([{ name: '空图', image: '', opening: false }]),
  })
  assert.equal(store.prepareLiveScenes().scenes.length, 19)
  assert.equal(store.roleTestConfig(roleId).scenes.length, 19)
})

test('saving ingest settings does not change the active role or official live config', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret',
    hostName: 'ToolsHost',
    image: 'https://example.com/tools.png',
    description: '测试外貌',
    voice: '测试声音',
    persona: '测试人设',
    ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '豆包',
    image: 'https://example.com/role.png',
    description: '角色外貌',
    voice: '角色声音',
    persona: '角色人设',
    gender: '女', published: true,
    active: true,
  })
  store.saveGuhwoo({
    apiKey: '',
    hostName: 'ToolsHost2',
    image: 'https://example.com/tools2.png',
    description: '测试外貌2',
    voice: '测试声音2',
    persona: '测试人设2',
    ingestHost: '203.0.113.10',
  })
  assert.equal(store.roleDetail(roleId).hostName, '豆包')
  assert.equal(store.roleDetail(roleId).image, 'https://example.com/role.png')
  assert.equal(store.loadOfficialGuhwoo().hostName, '豆包')
  assert.equal(store.loadOfficialGuhwoo().image, 'https://example.com/role.png')
  assert.equal(store.adminGuhwoo().ingestHost, '203.0.113.10')
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_secret')
  assert.equal(store.publicGuhwoo().hostName, '豆包')
})

test('saving a temporary live marks overlapped plans for that date only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T01:00:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleA = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleA, { hostName: '主播A', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const roleC = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleC, { hostName: '主播C', image: 'https://example.com/c.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true })
  store.saveSchedule({
    enabled: false, startTime: '09:00', endTime: '22:00', timezone: 'Asia/Shanghai',
    plans: [{ id: 'hosta', kind: 'weekly', roleId: roleA, weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true }],
  })
  assert.throws(
    () => store.saveTempLive({ source: 'role', roleId: roleC, startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }),
    (error) => error.status === 409 && error.message === '排期冲突' && error.conflicts[0].planId === 'hosta',
  )
  const saved = store.saveTempLive({
    source: 'role', roleId: roleC, startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00', confirmConflicts: true,
  })
  assert.equal(saved.tempLive.roleId, roleC)
  assert.deepEqual(saved.skipMarks, [{ planId: 'hosta', date: '2026-12-21' }])
  assert.throws(
    () => store.saveTempLive({ source: 'tools', startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }),
    /开播时间不正确/,
  )
})

test('leftover tools temp live is ignored', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T01:00:00Z'),
  })
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'schedule.json'), JSON.stringify({
    enabled: false,
    timezone: 'Asia/Shanghai',
    tempLive: { source: 'tools', roleId: '', startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00', stopped: false },
  }))
  assert.equal(store.loadSchedule().tempLive, null)
  assert.equal(store.liveSource(), 'role')
})

test('each role keeps its own digital human config', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/tools.png', description: '测试外貌', voice: '测试声音', persona: '测试人设', ingestHost: '203.0.113.10',
  })
  const roleA = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleA, {
    hostName: '主播A',
    image: 'https://example.com/a.png',
    description: '外貌A',
    voice: '声音A',
    persona: '人设A',
    aspectRatio: '9:16',
    brain: 'hosted',
    voiceSource: 'platform',
    maxDurationSeconds: 120,
    idleTimeoutSeconds: 30,
    idlePrompt: '看镜头',
    minReplyLines: 2,
    maxReplyLines: 4,
    gender: '女', published: true,
    active: true,
  })
  const roleB = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleB, {
    hostName: '主播B',
    image: 'https://example.com/b.png',
    description: '外貌B',
    voice: '声音B',
    persona: '人设B',
    aspectRatio: '16:9',
    brain: 'none',
    voiceSource: 'client',
    maxDurationSeconds: 60,
    idleTimeoutSeconds: 10,
    idlePrompt: '挥手',
    gender: '女', published: true,
  })
  store.saveRole(roleA, {
    hostName: '主播A',
    image: 'https://example.com/a.png',
    description: '外貌A2',
    voice: '声音A2',
    persona: '人设A2',
    aspectRatio: 'auto',
    brain: 'hosted',
    voiceSource: 'platform',
    maxDurationSeconds: 180,
    idleTimeoutSeconds: 40,
    idlePrompt: '点头',
    gender: '女', published: true,
    active: true,
  })
  const detailB = store.roleDetail(roleB)
  assert.equal(detailB.description, '外貌B')
  assert.equal(detailB.voice, '声音B')
  assert.equal(detailB.persona, '人设B')
  assert.equal(detailB.aspectRatio, '16:9')
  assert.equal(detailB.brain, 'none')
  assert.equal(detailB.voiceSource, 'client')
  assert.equal(detailB.maxDurationSeconds, 60)
  assert.equal(detailB.idleTimeoutSeconds, 10)
  assert.equal(detailB.idlePrompt, '挥手')
  const detailA = store.roleDetail(roleA)
  assert.equal(detailA.minReplyLines, 2)
  assert.equal(detailA.maxReplyLines, 4)
  assert.equal(store.loadOfficialGuhwoo().minReplyLines, 2)
  assert.equal(store.loadOfficialGuhwoo().maxReplyLines, 4)
  store.activateRole(roleA)
  assert.equal(store.loadOfficialGuhwoo().hostName, '主播A')
  assert.equal(store.loadOfficialGuhwoo().aspectRatio, 'auto')
  assert.equal(store.loadOfficialGuhwoo().maxDurationSeconds, 180)
  store.activateRole(roleB)
  assert.equal(store.loadOfficialGuhwoo().hostName, '主播B')
  assert.equal(store.loadOfficialGuhwoo().aspectRatio, '16:9')
  assert.equal(store.loadOfficialGuhwoo().brain, 'none')
  assert.equal(store.loadOfficialGuhwoo().voiceSource, 'client')
  assert.equal(store.adminGuhwoo().ingestHost, '203.0.113.10')
})

test('role voice stays separate from the opening line', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '琳',
    image: 'https://example.com/lin.png',
    description: '外貌',
    persona: '主持',
    voice: '温柔女声',
    openingVoice: '坐吧。今晚想聊些什么？',
    gender: '女', published: true,
  })
  const detail = store.roleDetail(roleId)
  assert.equal(detail.voice, '温柔女声')
  assert.equal(detail.openingVoice, '坐吧。今晚想聊些什么？')
  store.saveRole(roleId, {
    hostName: '琳',
    openingVoice: '换一句开场白',
    gender: '女', published: true,
  })
  assert.equal(store.roleDetail(roleId).voice, '温柔女声')
  assert.equal(store.roleDetail(roleId).openingVoice, '换一句开场白')
})

test('live configs carry the role opening line and duration limit', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({
    hostName: 'Dev', image: 'https://example.com/tools.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: '琳',
    image: 'https://example.com/lin.png',
    description: '外貌',
    persona: '主持',
    voice: '温柔女声',
    openingVoice: '坐吧。今晚想聊些什么？',
    maxDurationSeconds: 120,
    minReplyLines: 3,
    maxReplyLines: 3,
    gender: '女', published: true, active: true,
    faces: [{ name: '差分1', image: 'data:image/png;base64,aGVsbG8=', opening: true }],
  })
  assert.equal(store.loadOfficialGuhwoo().openingVoice, '坐吧。今晚想聊些什么？')
  assert.equal(store.loadOfficialGuhwoo().maxDurationSeconds, 120)
  assert.equal(store.loadOfficialGuhwoo().minReplyLines, 3)
  assert.equal(store.loadOfficialGuhwoo().maxReplyLines, 3)
  assert.equal(store.roleTestConfig(roleId).openingVoice, '坐吧。今晚想聊些什么？')
  assert.equal(store.roleTestConfig(roleId).maxDurationSeconds, 120)
  assert.equal(store.roleTestConfig(roleId).minReplyLines, 3)
  assert.equal(store.roleTestConfig(roleId).maxReplyLines, 3)
})

test('reaching the role duration limit holds the current live window', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-22T08:03:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: '琳', image: 'https://example.com/lin.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  store.saveTempLive({ source: 'role', roleId, startAt: '2026-12-22T16:03', endAt: '2026-12-22T17:03' })
  store.holdLiveAfterLimit('idle_timeout')
  assert.equal(store.loadSchedule().tempLive.stopped, false)
  store.holdLiveAfterLimit('max_duration')
  assert.equal(store.loadSchedule().tempLive.stopped, true)
})

test('copying a role does not share later face edits with the source', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/tools.png', description: '测试外貌', voice: '测试声音', persona: '测试人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '主播A',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    faces: [{ name: '卧室', image: 'data:image/png;base64,aGVsbG8=', opening: true, targets: [], condition: '', maxRounds: '不限' }],
    gender: '女', published: true,
    active: true,
  })
  const copied = store.copyRole(roleId).roles.find((role) => role.name === '主播A 副本')
  store.saveRole(roleId, {
    hostName: '主播A',
    image: 'https://example.com/a.png',
    faces: [{ name: '厨房', image: 'data:image/png;base64,a2l0Y2hlbg==', opening: true, targets: [], condition: '', maxRounds: '不限' }],
    gender: '女', published: true,
    active: true,
  })
  assert.equal(store.roleDetail(roleId).faces[0].image, 'data:image/png;base64,a2l0Y2hlbg==')
  assert.equal(store.roleDetail(copied.id).faces[0].image, 'data:image/png;base64,aGVsbG8=')
  assert.equal(store.roleDetail(copied.id).aspectRatio, store.roleDetail(roleId).aspectRatio)
})

test('account keys keep official and test secrets separate', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const first = store.saveAccountKeys({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' })
  assert.deepEqual(first, { apiKeyMask: '••••cial', testApiKeyMask: '••••tkey' })
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_official')
  assert.equal(store.adminAccountKeys().testApiKeyMask, '••••tkey')
  assert.equal(JSON.stringify(store.adminAccountKeys()).includes('gw_live_'), false)
  store.saveAccountKeys({ apiKey: '', testApiKey: '' })
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_official')
  assert.equal(store.loadGuhwoo().testApiKey, 'gw_live_testkey')
  store.saveGuhwoo({
    apiKey: 'gw_live_should_not_replace',
    hostName: 'Dev',
    image: 'https://example.com/tools.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    ingestHost: '203.0.113.10',
  })
  assert.equal(store.loadGuhwoo().apiKey, 'gw_live_official')
  assert.equal(store.loadGuhwoo().testApiKey, 'gw_live_testkey')
  assert.notEqual(store.loadGuhwoo().testStreamKey, store.loadGuhwoo().streamKey)
})

test('publishing a role requires male or female gender', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: '草稿',
    image: 'https://example.com/draft.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    published: false,
  })
  assert.equal(store.roleDetail(roleId).published, false)
  assert.throws(() => store.saveRole(roleId, {
    hostName: '草稿',
    image: 'https://example.com/draft.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    published: true,
  }), /请选择性别/)
  store.saveRole(roleId, {
    hostName: '草稿',
    image: 'https://example.com/draft.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    gender: '女',
    published: true,
    active: true,
  })
  assert.equal(store.roleDetail(roleId).published, true)
  assert.equal(store.roleDetail(roleId).gender, '女')
  assert.equal(store.loadOfficialGuhwoo().gender, '女')
})

test('role test config uses the saved role and the test key', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({
    hostName: 'Dev', image: 'https://example.com/tools.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: '新角色',
    image: 'https://example.com/new.jpg',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    published: false,
    faces: [{ name: '厨房', image: 'data:image/jpeg;base64,YQ==', opening: true }],
  })
  assert.throws(() => store.roleTestConfig(roleId), /请选择性别/)
  store.saveRole(roleId, {
    hostName: '新角色',
    image: 'https://example.com/new.jpg',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    gender: '男',
    published: false,
    faces: [{ name: '厨房', image: 'data:image/jpeg;base64,YQ==', opening: true }],
  })
  const config = store.roleTestConfig(roleId)
  assert.equal(config.apiKey, 'gw_live_testkey')
  assert.equal(config.image, 'data:image/jpeg;base64,YQ==')
  assert.equal(config.hostName, '新角色')
  assert.equal(config.gender, '男')
  assert.equal(config.startImage, '')
  assert.deepEqual(config.scenes.map((scene) => scene.description), [])
  assert.notEqual(config.streamKey, store.loadGuhwoo().streamKey)
  assert.equal(store.listRoles().roles.find((role) => role.active), undefined)
  assert.throws(() => store.roleTestConfig('missing'), /请先保存角色/)
  const bare = createConfigStore({ dataDir: path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'live-')), 'data'), projectRoot: root })
  assert.throws(() => bare.roleTestConfig(roleId), /请先在基础里保存测试 key/)
})

test('role faces keep every picture and a long switch condition', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  const condition = '准备举杯'.repeat(20)
  const faces = Array.from({ length: 13 }, (_, index) => ({
    name: `差分${index + 1}`,
    image: index === 0 ? 'data:image/png;base64,aGVsbG8=' : '',
    opening: index === 0,
    condition,
  }))
  store.saveRole(roleId, { hostName: 'Aster', published: false, faces })
  const saved = store.roleDetail(roleId).faces
  assert.equal(saved.length, 13)
  assert.equal(saved[12].condition, condition)
  assert.equal(saved[0].id, 'face1')
  assert.equal(saved[12].id, 'face13')
})

test('saving a role keeps a stored face picture when the editor sends the picture address', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  const picture = 'data:image/png;base64,aGVsbG8='
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [{ name: '举杯微笑', image: picture, opening: true }],
  })
  const faceId = store.roleDetail(roleId).faces[0].id
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [{ id: faceId, name: '举杯微笑', image: `/api/admin/roles/${roleId}/faces/${faceId}`, opening: true }],
  })
  assert.equal(store.roleDetail(roleId).faces[0].image, picture)
  assert.equal(store.faceImage(roleId, faceId), picture)
})

test('live session queues keep every open id until that session is closed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'liveSessions.json'), JSON.stringify({ official: 'sess_old', roleTest: '' }))
  const store = createConfigStore({ dataDir, projectRoot: root })
  assert.deepEqual(store.loadLiveSessions(), { official: ['sess_old'], roleTest: [] })
  store.rememberLiveSession('official', 'sess_new')
  store.rememberLiveSession('official', 'sess_new')
  store.rememberLiveSession('roleTest', 'sess_test')
  assert.deepEqual(store.loadLiveSessions(), { official: ['sess_old', 'sess_new'], roleTest: ['sess_test'] })
  store.forgetLiveSession('official', 'sess_old')
  assert.deepEqual(store.loadLiveSessions(), { official: ['sess_new'], roleTest: ['sess_test'] })
})

test('saving a role uses the opening face as the character picture', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const created = store.createRole().roles[0]
  assert.equal(store.roleDetail(created.id).faces.length, 1)
  assert.equal(store.roleDetail(created.id).faces[0].name, '差分1')
  assert.equal(store.roleDetail(created.id).faces[0].opening, true)
  const first = 'data:image/png;base64,aGVsbG8='
  const second = 'data:image/jpeg;base64,YQ=='
  store.saveRole(created.id, {
    hostName: '豆包',
    published: false,
    faces: [
      { name: '举杯微笑', image: first, opening: false },
      { name: '扑克牌', image: second, opening: true },
    ],
  })
  const detail = store.roleDetail(created.id)
  assert.equal(detail.image, second)
  assert.equal(detail.faces[0].name, '举杯微笑')
  assert.equal(detail.faces[0].opening, false)
  assert.equal(detail.faces[1].name, '扑克牌')
  assert.equal(detail.faces[1].opening, true)
  assert.equal(store.listRoles().roles[0].image, `/api/admin/roles/${created.id}/faces/${detail.faces[1].id}`)
  assert.throws(() => store.saveRole(created.id, {
    hostName: '豆包',
    published: false,
    faces: [
      { name: '举杯微笑', image: first, opening: false },
      { name: '空开场', image: '', opening: true },
    ],
  }), /开场差分还没有图片/)
})

test('opening an old role copies the previous cover onto an empty first face', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'roles.json'), JSON.stringify({
    activeId: 'roleold',
    roles: [{
      id: 'roleold',
      hostName: '旧角色',
      image: 'https://example.com/old.png',
      description: '外貌',
      voice: '声音',
      persona: '人设',
      published: true,
      faces: [],
    }],
  }))
  const store = createConfigStore({ dataDir, projectRoot: root })
  const detail = store.roleDetail('roleold')
  assert.equal(detail.faces[0].image, 'https://example.com/old.png')
  assert.equal(detail.image, 'https://example.com/old.png')
  store.saveRole('roleold', {
    hostName: '旧角色',
    published: true,
    gender: '女',
    faces: [
      { id: detail.faces[0].id, name: '角色图·开场画面', image: 'https://example.com/old.png', opening: true },
      { name: '厨房', image: 'data:image/jpeg;base64,YQ==', opening: false },
    ],
  })
  assert.equal(store.roleDetail('roleold').faces[0].image, 'https://example.com/old.png')
  assert.throws(() => store.saveRole('roleold', {
    hostName: '旧角色',
    published: false,
    faces: [
      { id: detail.faces[0].id, name: '角色图·开场画面', image: 'https://example.com/old.png', opening: true },
      { name: '新图床', image: 'https://example.com/new-face.jpg', opening: false },
    ],
  }), /faces/)
})

test('face targets save as ids and rewrite old names', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [
      { name: '坐下', image: 'data:image/png;base64,aGVsbG8=', opening: true, targets: ['站起来'] },
      { name: '站起来', image: 'data:image/png;base64,aGVsbG8=', opening: false, targets: ['坐下', '没有这张'] },
    ],
  })
  const saved = store.roleDetail(roleId).faces
  assert.deepEqual(saved[0].targets, ['face2'])
  assert.deepEqual(saved[1].targets, ['face1'])
})

test('saved empty face targets stay empty', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [
      { name: '坐下', image: 'data:image/png;base64,aGVsbG8=', opening: true, targets: [] },
      { name: '站起来', image: 'data:image/png;base64,aGVsbG8=', opening: false, targets: [] },
    ],
  })
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: store.roleDetail(roleId).faces,
  })
  assert.deepEqual(store.roleDetail(roleId).faces.map((face) => face.targets), [[], []])
})

test('role stores auto switch cooldown and rejects a long face condition', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: true,
    active: true,
    gender: '女',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    autoSwitchCooldown: 5,
    faces: [{ name: '坐下', image: 'data:image/png;base64,aGVsbG8=', opening: true }],
  })
  assert.equal(store.roleDetail(roleId).autoSwitchCooldown, 5)
  assert.equal(store.liveFaceRules().autoSwitchCooldown, 5)
  assert.throws(() => store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [{ name: '坐下', image: 'data:image/png;base64,aGVsbG8=', opening: true, condition: '条'.repeat(81) }],
  }), /faces/)
})

test('publishing a role without a character picture is refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '草稿', published: false, faces: [{ name: '差分1', image: '', opening: true }] })
  assert.equal(store.roleDetail(roleId).image, '')
  assert.throws(() => store.saveRole(roleId, {
    hostName: '草稿',
    gender: '女',
    published: true,
    faces: [{ name: '差分1', image: '', opening: true }],
  }), /请填写形象图片/)
})

test('face stay rounds accept blank and any positive integer', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, {
    hostName: '豆包',
    published: false,
    faces: [{ name: '差分1', image: 'data:image/png;base64,aGVsbG8=', opening: true, maxRounds: '' }],
  })
  assert.equal(store.roleDetail(roleId).faces[0].maxRounds, '不限')
  store.saveRole(roleId, {
    hostName: '豆包',
    published: false,
    faces: [{ name: '差分1', image: 'data:image/png;base64,aGVsbG8=', opening: true, maxRounds: '5' }],
  })
  assert.equal(store.roleDetail(roleId).faces[0].maxRounds, '5')
  store.saveRole(roleId, {
    hostName: '豆包',
    published: false,
    faces: [{ name: '差分1', image: 'data:image/png;base64,aGVsbG8=', opening: true, maxRounds: '20' }],
  })
  assert.equal(store.roleDetail(roleId).faces[0].maxRounds, '20')
  for (const maxRounds of ['0', '-1', '1.5', 'abc']) {
    assert.throws(() => store.saveRole(roleId, {
      hostName: '豆包',
      published: false,
      faces: [{ name: '差分1', image: 'data:image/png;base64,aGVsbG8=', opening: true, maxRounds }],
    }), /faces/)
  }
})

test('tms defaults stay disabled and hide the secret key', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.deepEqual(store.adminTms(), {
    enabled: false,
    secretId: '',
    secretKeyMask: null,
    bizType: '',
    region: 'ap-guangzhou',
  })
  assert.equal(store.tmsReady(), false)
})

test('tms save keeps the previous secret key when the input is blank', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const saved = store.saveTms({
    enabled: true,
    secretId: 'AKIDexample',
    secretKey: 'tencent-secret-key',
    bizType: 'live_chat',
    region: '',
  })
  assert.equal(saved.secretKeyMask, '••••-key')
  assert.equal('secretKey' in saved, false)
  assert.equal(saved.region, 'ap-guangzhou')
  assert.equal(store.tmsReady(), true)
  store.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat', region: 'ap-shanghai' })
  assert.equal(store.loadTms().secretKey, 'tencent-secret-key')
  assert.equal(store.adminTms().region, 'ap-shanghai')
})

test('schedule keeps a watch return address and a later save without it does not clear it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', exitUrl: 'http://example.com/back' })
  assert.equal(store.loadSchedule().exitUrl, 'http://example.com/back')
  store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00' })
  assert.equal(store.loadSchedule().exitUrl, 'http://example.com/back')
  assert.throws(() => store.saveSchedule({ enabled: false, startTime: '09:00', endTime: '22:00', exitUrl: 'ftp://example.com' }), /返回地址必须是 http 或 https/)
})

test('tms cannot enable without secret id, secret key and biz type', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.throws(() => store.saveTms({ enabled: true, secretId: '', secretKey: 'k', bizType: 'live_chat' }), /请填写 SecretId/)
  assert.throws(() => store.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: '', bizType: 'live_chat' }), /请填写 SecretKey/)
  assert.throws(() => store.saveTms({ enabled: true, secretId: 'AKIDexample', secretKey: 'k', bizType: '' }), /请填写 BizType/)
  store.saveTms({ enabled: false, secretId: 'AKIDexample', secretKey: 'tencent-secret-key', bizType: 'live_chat' })
  assert.equal(store.tmsReady(), false)
  assert.equal(store.loadTms().secretKey, 'tencent-secret-key')
})

test('schedule stores the local record burn switch', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-cfg-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.equal(store.loadSchedule().recordBurn, false)
  store.saveSchedule({ ...store.loadSchedule(), recordBurn: true })
  assert.equal(store.loadSchedule().recordBurn, true)
})

test('starting the store clears legacy auto schedule slots', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  fs.mkdirSync(dataDir, { recursive: true })
  fs.writeFileSync(path.join(dataDir, 'schedule.json'), JSON.stringify({
    enabled: true,
    startTime: '09:00',
    endTime: '22:00',
    replayUrl: 'https://example.com/replay.mp4',
    exitUrl: 'https://example.com/home',
    saveVideo: true,
    slots: [{ date: '2026-12-19', startTime: '02:01', endTime: '20:10' }],
    virtualOnline: 3,
    timezone: 'Asia/Shanghai',
    plans: [],
  }))
  const store = createConfigStore({ dataDir, projectRoot: root })
  const schedule = store.loadSchedule()
  assert.equal(schedule.enabled, false)
  assert.deepEqual(schedule.slots, [])
  assert.equal(schedule.replayUrl, 'https://example.com/replay.mp4')
  assert.equal(schedule.exitUrl, 'https://example.com/home')
  assert.equal(schedule.saveVideo, true)
  assert.equal(schedule.virtualOnline, 3)
  const stored = JSON.parse(fs.readFileSync(path.join(dataDir, 'schedule.json'), 'utf8'))
  assert.equal(stored.enabled, false)
  assert.deepEqual(stored.slots, [])
})
