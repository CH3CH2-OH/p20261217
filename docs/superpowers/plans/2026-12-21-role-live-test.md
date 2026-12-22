# 角色卡后台直播测试 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 角色卡编辑页左侧可以开一场不公开的测试直播，用测试 key 和已保存角色配置看画面、字幕、公屏，并按档位发弹幕；正式直播同时继续给观众看。

**Architecture:** `data/guhwoo.json` 同时保存正式 key 与测试 key，测试流使用单独的 `testStreamKey`。`createLiveRoom` 再实例化一场测试房，播放地址固定为 `/media/role-test.flv`。正式房、观众页、排期和录制仍只认正式流。测试弹幕走阅读规则，但不调用 Funloom 扣费或退款。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore`、`createLiveRoom`、`createReadingPolicy`、`admin.ts`、Vite。

## Global Constraints

- 「基础」页保存两把 Guhwoo 密钥：正式 key、测试 key。
- 已保存时输入框留空表示不修改。页面只显示末四位，不回传完整密钥。
- 正式开播、排期开播、直播间临时开播、Tools 测试开播继续使用正式 key。
- 角色卡「直播测试」只使用测试 key。
- Tools 页不再编辑 Guhwoo 密钥。保存 Tools 测试配置不改正式 key，也不改测试 key。
- 收流主机、收流端口继续共用。测试场使用单独的推流密钥。
- 测试 key 还没保存时，开始测试失败，并提示先到「基础」填写测试 key。
- 正式直播继续推到现有观众流。观众页、`/api/live`、`/media/live.flv` 只反映正式场。
- 测试场推到另一条流。画面只在角色卡编辑页左侧播放。
- 开始或停止测试不停正式直播，不切换当前在播角色，不写入临时开播，不改变排期。
- 同一时间只有一场角色测试。另一张角色卡开始测试时，先停掉正在进行的测试，再开这一张。
- 测试场不记入观众页直播记录、回放和在线人数。即使「开启保存视频」打开，测试流也不写入观众回放。
- 「开始测试」使用当前正在编辑的角色卡里已经保存的配置。
- 开场画面使用该角色的形象图片。有图差分作为可切换场景上传，不把开场差分设成开场画面。
- 草稿角色也可以测试。
- 编辑页相对最近一次加载或保存有未保存修改时，不能开始测试，并提示先保存。
- 保存后的角色缺少形象图片、外貌、声音，或 hosted 大脑缺少人设时，不能开始测试，并指出缺少的项。
- 未开测时，左侧继续显示角色封面、标题和静态输入提示。
- 开测后，左侧显示测试直播画面、主播字幕、公屏，以及按档位发送弹幕。
- 档位来自现有已启用弹幕档。发送后进入测试场公屏，并交给测试场的数字人。
- 不登录、不送礼、不充值、不显示真实观看人数，也不扣 KK 币。
- 数字人使用现有「阅读」回复规则：高价档优先，同档按发送先后；主播正在说时先避让，说完再接下一句。测试场不向 Funloom 扣费，未读弹幕也不做退款。
- 右侧「直播测试」页签只保留「开始测试 / 停止测试」。弹幕从左侧直播间发送，原来的「模拟发送」输入框去掉。
- 测试开播或停播失败不影响正在进行的正式直播。
- 自动测试不连接真实 Guhwoo，也不开启真实付费直播。
- 用户没有要求时不要提交 git。

---

## File structure

- `server/src/configStore.js`：正式 key、测试 key、测试推流密钥；按角色 id 组装测试开播配置。
- `server/src/liveRoom.js`：播放地址可配置，测试房使用 `/media/role-test.flv`。
- `server/src/http.js`：基础密钥接口、角色测试开停和弹幕、测试 FLV 代理。
- `server/src/index.js`：第二间直播房，不记账、不录制、不改正式房。
- `server/test/configStore.test.js`：密钥分离和角色测试配置。
- `server/test/liveHttp.test.js`：正式场与测试场同时存在。
- `server/test/recording.test.js`：测试流不触发正式录制。
- `client/admin.html`、`client/src/admin.ts`、`client/src/styles.css`：基础密钥和左侧测试直播间。
- `client/src/api.js`：密钥和角色测试请求。
- `client/test/watchMarkup.test.js`：页面结构。

### Task 1: 正式 key 与测试 key 分开保存

**Files:**
- Modify: `server/src/configStore.js`
- Modify: `server/test/configStore.test.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: `maskApiKey`、`loadAccount()`、`saveGuhwoo()`
- Produces:
  - `store.saveAccountKeys({ apiKey, testApiKey })` 返回 `{ apiKeyMask, testApiKeyMask }`
  - `store.adminAccountKeys()` 返回同样的掩码对象，不含完整密钥
  - `store.loadAccount()` 返回账号对象，含正式 `apiKey`、`testApiKey`、`testStreamKey`；这个对象只给服务器用，不进入任何 HTTP 响应
  - `saveGuhwoo(input)` 忽略 `input.apiKey`，正式 key 保持原值

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 追加：

```js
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
  assert.equal(store.loadToolsGuhwoo().apiKey, 'gw_live_official')
  assert.equal(store.loadGuhwoo().testApiKey, 'gw_live_testkey')
  assert.notEqual(store.loadGuhwoo().testStreamKey, store.loadGuhwoo().streamKey)
})
```

现有 `saveGuhwoo({ apiKey })` 调用在本任务改为先 `saveAccountKeys({ apiKey })`，再调用不再携带会改写密钥的 `apiKey`。`guhwoo save masks the key` 改为断言 `saveAccountKeys` 的掩码，并断言随后 `saveGuhwoo({ apiKey: 'gw_live_other', ... })` 后 `loadToolsGuhwoo().apiKey` 仍是原来的正式 key。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/configStore.test.js`  
工作目录：`server`  
Expected: FAIL，`saveAccountKeys is not a function`

- [ ] **Step 3: Write minimal implementation**

在 `accountBasics` 中加入：

```js
testApiKey: account.testApiKey || '',
testStreamKey: account.testStreamKey || '',
```

`saveGuhwoo` 里把 `apiKey: text(input?.apiKey) || existing.apiKey` 改为 `apiKey: existing.apiKey`。写入 `guhwoo.json` 时保留 `testApiKey` 和 `testStreamKey`。

新增：

```js
saveAccountKeys(input) {
  const account = loadAccount()
  if (text(input?.apiKey)) account.apiKey = text(input.apiKey)
  if (text(input?.testApiKey)) account.testApiKey = text(input.testApiKey)
  if (!account.testStreamKey) account.testStreamKey = randomBytes(9).toString('hex')
  writeJsonAtomic(guhwooFile, {
    apiKey: account.apiKey,
    testApiKey: account.testApiKey,
    testStreamKey: account.testStreamKey,
    ingestHost: account.ingestHost,
    ingestPort: account.ingestPort || 1935,
    streamKey: account.streamKey,
    extraRtmpUrls: account.extraRtmpUrls || [],
  })
  return this.adminAccountKeys()
},
adminAccountKeys() {
  const account = loadAccount()
  return { apiKeyMask: maskApiKey(account.apiKey), testApiKeyMask: maskApiKey(account.testApiKey) }
},
```

在返回对象上增加 `loadAccount() { return loadAccount() }`。`loadGuhwoo()` 继续是正式配置。`testApiKey` 不要放进 `publicGuhwoo()` 或 `adminGuhwoo()`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/configStore.test.js`  
工作目录：`server`  
Expected: PASS

### Task 2: 按已保存角色组装测试开播配置

**Files:**
- Modify: `server/src/configStore.js`
- Modify: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: `saveAccountKeys`、`saveRole`、`liveScenesFromFaces`
- Produces: `store.roleTestConfig(roleId)`  
  成功时返回正式收流主机/端口、测试 key、测试推流密钥，加上该角色已保存的数字人字段和 `{ scenes, startImage: '' }`。  
  失败时抛出带中文 `message` 的 Error：`请先在基础里保存测试 key`、`请先保存角色`、`请填写形象图片`、`请填写外貌`、`请填写声音`、`请填写人设`。

- [ ] **Step 1: Write the failing test**

```js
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
    faces: [{ name: '厨房', image: 'https://example.com/kitchen.jpg', opening: true }],
  })
  const config = store.roleTestConfig(roleId)
  assert.equal(config.apiKey, 'gw_live_testkey')
  assert.equal(config.image, 'https://example.com/new.jpg')
  assert.equal(config.hostName, '新角色')
  assert.equal(config.startImage, '')
  assert.deepEqual(config.scenes.map((scene) => scene.description), ['厨房'])
  assert.notEqual(config.streamKey, store.loadGuhwoo().streamKey)
  assert.equal(store.listRoles().roles.find((role) => role.active), undefined)
  assert.throws(() => store.roleTestConfig('missing'), /请先保存角色/)
})
```

再补一个没有测试 key 时抛 `请先在基础里保存测试 key` 的断言。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "role test config" test/configStore.test.js`  
工作目录：`server`  
Expected: FAIL，`roleTestConfig is not a function`

- [ ] **Step 3: Write minimal implementation**

```js
roleTestConfig(roleId) {
  const account = loadAccount()
  if (!account.testApiKey) throw new Error('请先在基础里保存测试 key')
  const role = readCatalog().roles.find((item) => item.id === roleId)
  if (!role) throw new Error('请先保存角色')
  const character = characterOf(role)
  if (!httpsUrl(character.image)) throw new Error('请填写形象图片')
  if (!character.description) throw new Error('请填写外貌')
  if (!character.voice) throw new Error('请填写声音')
  if ((character.brain || 'hosted') !== 'none' && !character.persona) throw new Error('请填写人设')
  if (!account.testStreamKey) {
    account.testStreamKey = randomBytes(9).toString('hex')
    writeJsonAtomic(guhwooFile, { ...accountBasics(account), testApiKey: account.testApiKey, testStreamKey: account.testStreamKey, extraRtmpUrls: account.extraRtmpUrls || [] })
  }
  const scenes = liveScenesFromFaces(role.faces || [])
  return {
    ...accountBasics(account),
    apiKey: account.testApiKey,
    streamKey: account.testStreamKey,
    ...character,
    scenes: scenes.scenes,
    startImage: '',
  }
},
```

`characterOf(role)` 已包含角色自己的 `startImage`。返回值必须在展开 character 之后再次写 `startImage: ''` 和 `scenes`。不要调用 `activateRole`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/configStore.test.js`  
工作目录：`server`  
Expected: PASS

### Task 3: 测试房播放地址与正式房隔离

**Files:**
- Modify: `server/src/liveRoom.js`
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/test/liveHttp.test.js`
- Modify: `server/test/recording.test.js`

**Interfaces:**
- Consumes: `createLiveRoom({ playbackPath })`、`store.roleTestConfig(roleId)`
- Produces:
  - 测试房 `getState().playbackUrl === '/media/role-test.flv'`
  - 测试房状态还包含 `caption`（最近一句主播台词）和 `chats`（测试场公屏，最多保留 50 条）
  - `GET /api/admin/role-test`
  - `POST /api/admin/role-test` body `{ roleId }`
  - `DELETE /api/admin/role-test`
  - `GET /media/role-test.flv` 只代理 `testStreamKey`
  - `GET /api/live` 与 `GET /media/live.flv` 仍只看正式房

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 追加。用假的 `openSession`，不要请求 Guhwoo：

```js
test('role test stays off the public live', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_official', testApiKey: 'gw_live_testkey' })
  store.saveGuhwoo({ hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10' })
  const activeId = store.createRole().roles[0].id
  store.saveRole(activeId, { hostName: '豆包', image: 'https://example.com/doubao.jpg', description: '外貌', voice: '声音', persona: '人设', published: true, active: true })
  const draftId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(draftId, { hostName: '新角色', image: 'https://example.com/new.jpg', description: '外貌', voice: '声音', persona: '人设', published: false })
  const opened = []
  function roomFor(playbackPath) {
    return createLiveRoom({
      playbackPath,
      openSession: async (config) => {
        opened.push({ apiKey: config.apiKey, image: config.image, playbackPath })
        return { sessionId: 'sess', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }
      },
    })
  }
  const room = roomFor('/media/live.flv')
  const roleTest = roomFor('/media/role-test.flv')
  await room.start(store.loadOfficialGuhwoo())
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, roleTest,
    voices: async () => [],
    media: { httpPort: 8000, streamName: () => store.loadGuhwoo().streamKey, testStreamName: () => store.loadAccount().testStreamKey },
  })
  const base = await listen(server)
  const started = await fetch(base + '/api/admin/role-test', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ roleId: draftId }) })
  const body = await started.json()
  assert.equal(started.status, 200)
  assert.equal(body.status, 'live')
  assert.equal(body.playbackUrl, '/media/role-test.flv')
  assert.equal(body.hostName, '新角色')
  assert.equal(opened.at(-1).apiKey, 'gw_live_testkey')
  assert.equal(opened.at(-1).image, 'https://example.com/new.jpg')
  const official = await fetch(base + '/api/live').then((response) => response.json())
  assert.equal(official.status, 'live')
  assert.equal(official.hostName, '豆包')
  assert.equal(official.playbackUrl, '/media/live.flv')
  assert.equal(store.listRoles().roles.find((role) => role.active).name, '豆包')
})
```

`createApp` 目前没有 `roleTest` 参数，这个测试会先失败。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "role test stays off" test/liveHttp.test.js`  
工作目录：`server`  
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

`createLiveRoom` 增加参数 `playbackPath = '/media/live.flv'`。`publicState` 使用它，并带上 `caption` 和最多 50 条 `chats`。`chat` 发出公屏事件时把观众消息追加到 `chats`。`speech.started` 时把 `event.say` 写入 `caption`，并把主播台词追加到 `chats`。

`http.js` 的 `createApp` 增加 `roleTest = null`。在 `/media/live.flv` 之后：

```js
if (req.method === 'GET' && url.pathname === '/media/role-test.flv') {
  const streamName = media?.testStreamName?.()
  if (!media || !streamName) return send(res, 404, { error: 'not found' })
  proxyFlv(req, res, media.httpPort, streamName)
  return
}
if (req.method === 'GET' && url.pathname === '/api/admin/role-test') {
  const state = roleTest?.getState?.() || { status: 'idle', playbackUrl: null }
  return send(res, 200, { ...state, hostName: roleTest?.hostName?.() || '' })
}
if (req.method === 'POST' && url.pathname === '/api/admin/role-test') {
  const body = await readBody(req)
  if (roleTest.getState().status !== 'idle') await roleTest.stop()
  const config = store.roleTestConfig(body.roleId)
  return send(res, 200, { ...(await roleTest.start(config)), hostName: config.hostName || '' })
}
if (req.method === 'DELETE' && url.pathname === '/api/admin/role-test') {
  return send(res, 200, await roleTest.stop())
}
```

`index.js` 创建 `roleTest = createLiveRoom({ playbackPath: '/media/role-test.flv', dialoguePolicy: 'reading', onRead: async () => {}, onReturn: () => {}, openSession, hostName })`。`openSession` 对测试房直接使用传入的 `config.scenes` 和 `config.startImage`，不要调用 `prepareLiveScenes()`，否则会改到当前正式角色。用 `config.streamKey === store.loadAccount().testStreamKey` 区分。测试房的 `subscribe` 不调用 `beginBroadcast` / `finishBroadcast`。`media.testStreamName` 返回 `store.loadAccount().testStreamKey`。`relay.livePath` 继续只返回正式 `streamKey`。

- [ ] **Step 4: Run tests**

Run: `node --test test/liveHttp.test.js test/recording.test.js`  
工作目录：`server`  
Expected: PASS。现有录制测试已经断言 `/live/other` 不录制；确认 `index.js` 的 `livePath` 没有改成测试流。

### Task 4: 测试弹幕不扣费，并按阅读规则交给数字人

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `roleTest.chat(player, text, tier, seconds, price, id)`
- Produces: `POST /api/admin/role-test/chat` body `{ text, tier, seconds, price }`  
  返回 `{ ok: true }`。不调用 Funloom。高档先于低档进入 `userText`。

- [ ] **Step 1: Write the failing test**

```js
test('role test chat reaches the host without charging', async () => {
  const sent = []
  let releaseFirst = () => {}
  let listener = () => {}
  const charges = []
  const refunds = []
  const roleTest = createLiveRoom({
    playbackPath: '/media/role-test.flv',
    dialoguePolicy: 'reading',
    onRead: async () => { charges.push('read') },
    onReturn: () => { refunds.push('return') },
    openSession: async () => ({
      sessionId: 'sess',
      ready: async () => {},
      userText: (text) => {
        sent.push(text)
        if (sent.length === 1) return new Promise((resolve) => { releaseFirst = resolve })
      },
      subscribe(fn) { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await roleTest.start({ apiKey: 'gw', image: 'https://example.com/a.jpg', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10', streamKey: 'testkey' })
  const server = createApp({
    store: { roleTestConfig() { return {} } },
    adminToken: '',
    allowedOrigins: ['http://localhost:5173'],
    room: createLiveRoom({ openSession: async () => { throw new Error('official') } }),
    roleTest,
    voices: async () => [],
  })
  const base = await listen(server)
  const low = await fetch(base + '/api/admin/role-test/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '低档', tier: 'blue', seconds: 30, price: 1 }) })
  const high = await fetch(base + '/api/admin/role-test/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: '高档', tier: 'red', seconds: 30, price: 9 }) })
  assert.equal(low.status, 200)
  assert.equal(high.status, 200)
  assert.deepEqual(sent, ['低档'])
  releaseFirst()
  listener({ type: 'speech.started', say: '收到低档', start: 0, end: 1 })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(sent, ['低档', '高档'])
  assert.deepEqual(charges, ['read', 'read'])
  assert.deepEqual(refunds, [])
  assert.equal(roleTest.getState().caption, '收到低档')
  assert.equal(roleTest.getState().chats.at(-1).text, '高档')
})
```

`onRead` 只计数，不调用 Funloom。`index.js` 传给测试房的 `onRead` 和 `onReturn` 保持空函数。`speech.started` 传对象，不传 JSON 字符串。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "role test chat" test/liveHttp.test.js`  
工作目录：`server`  
Expected: FAIL，404

- [ ] **Step 3: Write minimal implementation**

```js
if (req.method === 'POST' && url.pathname === '/api/admin/role-test/chat') {
  const body = await readBody(req)
  await roleTest.chat(
    { playerId: 'role-test', nickname: '测试', avatarUrl: '' },
    String(body.text || ''),
    body.tier,
    Number(body.seconds),
    Number(body.price),
    '',
  )
  return send(res, 200, { ok: true })
}
```

`index.js` 的测试房保持 `onRead: async () => {}` 和 `onReturn: () => {}`。不要把 `shop.danmaku` 接到这条路由。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/liveHttp.test.js test/dialoguePolicy.test.js`  
工作目录：`server`  
Expected: PASS

### Task 5: 基础页保存两把密钥，Tools 不再编辑密钥

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `server/src/http.js`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: `store.saveAccountKeys`、`store.adminAccountKeys`
- Produces:
  - `GET /api/admin/account-keys`
  - `PUT /api/admin/account-keys`
  - `client().accountKeys()`、`client().saveAccountKeys(value)`
  - 基础页两个密码框：`officialApiKey`、`testApiKey`

- [ ] **Step 1: Write the failing test**

`client/test/watchMarkup.test.js`：

```js
test('basic settings hold official and test guhwoo keys', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const basic = admin.slice(admin.indexOf('id="panel-basic"'), admin.indexOf('id="panel-tools"'))
  const tools = admin.slice(admin.indexOf('id="panel-tools"'), admin.indexOf('id="guhwoo"') + 800)
  assert.match(basic, /name="officialApiKey"/)
  assert.match(basic, /name="testApiKey"/)
  assert.match(basic, /已保存时留空表示不修改/)
  assert.equal(tools.includes('name="apiKey"'), false)
})
```

`server/test/httpConfig.test.js` 用临时 store 请求 `PUT /api/admin/account-keys`，断言响应只有掩码，随后 `GET` 相同，且 `GET /api/guhwoo` 正文不含密钥。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/watchMarkup.test.js`  
工作目录：`client`  
Expected: FAIL

Run: `node --test --test-name-pattern "account keys" test/httpConfig.test.js`  
工作目录：`server`  
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

`admin.html` 的基础表单在「保存基础设置」前加入正式 key、测试 key 两个 `type="password"` 输入，以及各自的掩码段落。删除 Tools 表单里的 API 密钥输入和 `#key-mask`。

基础保存先 `saveSchedule`，再 `saveAccountKeys({ apiKey: officialApiKey, testApiKey })`。成功后清空两个密码框，并显示掩码。加载后台时请求 `accountKeys()`。

`rolePayload` 删除 `apiKey`。`saveGuhwoo` 的服务端已经忽略它。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/watchMarkup.test.js`  
工作目录：`client`  
Expected: PASS

Run: `node --test test/httpConfig.test.js`  
工作目录：`server`  
Expected: PASS

### Task 6: 左侧测试直播间

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/styles.css`
- Modify: `client/src/api.js`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `POST /api/admin/role-test`、`DELETE /api/admin/role-test`、`GET /api/admin/role-test`、`POST /api/admin/role-test/chat`、`GET /api/products`
- Produces: 左侧 `#role-phone` 在未开测时显示封面；开测后包含 `#role-test-video`、`#role-test-caption`、`#role-test-screen`、`#role-test-chat`、`#role-test-tier`

- [ ] **Step 1: Write the failing test**

```js
test('role editor phone can run a private tiered live test', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const phone = admin.slice(admin.indexOf('class="role-phone"'), admin.indexOf('id="role-edit-pane"'))
  assert.match(phone, /id="role-test-video"/)
  assert.match(phone, /id="role-test-caption"/)
  assert.match(phone, /id="role-test-screen"/)
  assert.match(phone, /id="role-test-chat"/)
  assert.match(phone, /id="role-test-tier"/)
  assert.equal(phone.includes('id="wallet"'), false)
  assert.equal(phone.includes('id="recharge"'), false)
  assert.equal(phone.includes('id="gifts"'), false)
  assert.equal(admin.includes('id="role-test-line"'), false)
  assert.match(admin, /id="role-test-toggle"/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "private tiered" test/watchMarkup.test.js`  
工作目录：`client`  
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

`.role-phone` 结构：

```html
<div class="role-phone">
  <div class="role-phone-top">
    <span id="role-phone-title">直播间</span>
  </div>
  <div class="role-phone-stage" id="role-phone-stage">
    <video id="role-test-video" autoplay muted playsinline hidden></video>
    <p id="role-test-caption" hidden></p>
  </div>
  <div id="role-test-live" hidden>
    <div id="role-test-screen"></div>
    <form id="role-test-chat">
      <select id="role-test-tier"></select>
      <input name="text" maxlength="200" placeholder="说点什么…" />
      <button type="submit">发送</button>
    </form>
  </div>
  <div class="role-phone-input" id="role-phone-rest">说点什么…</div>
</div>
```

去掉右侧「模拟发送」区块。`#role-test-toggle` 仍在「直播测试」页签。

`openRole` 和成功 `saveRoleCard` 后记录 `savedSnapshot`，内容是 `saveRoleCard` 会提交的字段（不含 `published`、`active`）。开始测试前重新计算；不一致则 `showError(new Error('请先保存角色'))` 并返回。

开始测试调用 `client().startRoleTest(editingRoleId)`。成功后隐藏封面和静态输入，显示视频、字幕、公屏和档位表单，并用 `playPlatformStream` 播放返回的 `playbackUrl`。停止测试调用 `client().stopRoleTest()`，回到封面。

档位从 `GET /api/products` 里已启用的弹幕档填入 `#role-test-tier`。发送调用 `client().sendRoleTestChat({ text, tier, seconds, price })`，把这条弹幕追加到 `#role-test-screen`。测试房状态轮询 `GET /api/admin/role-test`。用返回的 `chats` 重绘 `#role-test-screen`，用返回的 `caption` 写入 `#role-test-caption`。`liveRoom` 在 `chat` 事件里追加 `chats`，在 `speech.started` 时更新 `caption`。不渲染人数、钱包、礼物、充值。

样式让视频铺满 `.role-phone-stage`，公屏和输入栏留在手机底部。未开测时 `#role-test-live` 隐藏。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchMarkup.test.js`  
工作目录：`client`  
Expected: PASS

- [ ] **Step 5: 浏览器检查**

打开 `http://localhost:5173/admin.html`。基础页能看到两把密钥输入。进入一张已保存角色，左侧仍是封面。改一个字段后点「开始测试」，提示先保存，且不请求开播。恢复原值或保存后，只有在测试 key 已保存时才允许请求开播。不要为了验证去创建真实 Guhwoo 会话。观众页 `/watch.html` 在正式场未开时仍显示休息中。

### Task 7: 全量回归

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

- [ ] **Step 1: Run both suites**

Run: `npm test`  
工作目录：`server`  
Expected: 全部 PASS

Run: `node --test test/*.test.js`  
工作目录：`client`  
Expected: 全部 PASS

- [ ] **Step 2: 对照规格**

逐条确认：正式 key 与测试 key 分离、Tools 保存不改 key、测试不改当前在播角色、观众页不出现测试画面、未保存不能开测、弹幕不扣 KK、测试流不进回放。
