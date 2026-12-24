# Funloom 登录正式与测试配置 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台基础页把 Funloom 登录拆成正式、测试两套参数，并用「当前使用」选择哪一套生效。

**Architecture:** `data/funloom.json` 保存 `active`、`official`、`test`。`loadFunloom()` 只返回当前生效的那一套，登录和商店继续读这一套。保存接口接收两套参数；`active` 变化时清观众登录、踢掉在线观众、丢掉未完成扣费，并按新配置刷新道具。

**Tech Stack:** 现有 Node 直播服务、`node:test`、管理后台 TypeScript 页面。

## Global Constraints

- 「基础」页仍用一张「Funloom 登录」表单，里面分成「当前使用」、正式配置、测试配置。底下仍是一个「保存登录参数」。
- 「当前使用」是「正式」「测试」两个单选项。打开页面时显示现在生效的那一套。
- 正式、测试各自包含：应用 ID、应用密钥、API 地址、前端地址、宿主源站。密钥已保存时只显示末四位，输入框留空表示不改。观众页和公开接口都看不到密钥。
- 现有已保存的单套参数迁到正式，并继续作为当前使用。测试初始为空。
- 正式、测试各自独立。一套里所有字段都空，表示还没配置。只要填了其中任一字段，这一套就必须填完整：应用 ID、密钥、API 地址、前端地址都要有。宿主源站仍可留空。密钥已经保存过时，输入框留空仍算这一套已有密钥。
- 保存后，当前正在使用的那一套必须完整。当前使用的那一套不能改成不完整。
- 保存只改参数，不因为改了字段就自动切换。要换生效配置，先选好「当前使用」，再点保存。
- 目标那一套还没填完整时，保存失败，当前使用、观众登录和道具目录都保持原样。
- 只改参数、不改当前使用时，观众登录状态和道具目录都保持原样。
- 切换成功后，服务器清掉现有观众登录。正在看直播的人被要求重新登录。旧登录凭证不能再用在新配置上。
- 切换成功后，登录、钱包、充值、送礼、弹幕扣费都改用新配置。道具目录立刻按新配置重新从 Funloom 拉取。新目录里仍有的同一条道具，保留原来的启用状态、图标和时长。
- `funloom.config.json` 写成当前生效那一套的应用 ID、API 地址和前端地址。
- 新配置已经切过去，但重新拉道具失败时，登录已经按新配置生效，后台提示道具刷新失败。
- 角色卡直播测试继续不走 Funloom 登录和扣费。
- 切换后，未完成的弹幕扣费不再用旧配置向 Funloom 补扣，按失败处理。
- 用户未要求时不提交 git。
- 用户未授权时不部署、不改线上服务器。

## File Structure

- Modify: `server/src/configStore.js` — 读写正式/测试两套 Funloom 参数；`loadFunloom()` 返回当前生效套。
- Modify: `server/test/configStore.test.js` — 迁移、分套保存、切换校验。
- Modify: `server/src/funloomLogin.js` — 增加 `clearViewers()`。
- Modify: `server/src/funloomShop.js` — 增加 `dropPendingHolds()`，切换时丢掉未完成扣费并清空道具缓存。
- Modify: `server/src/hub.js` — 增加 `kickAll(message)`。
- Modify: `server/src/http.js` — 保存后如发生切换，清登录、踢观众、丢扣费、刷新道具。
- Modify: `server/src/index.js` — 把 `kickAll` 接到 HTTP。
- Modify: `server/test/funloomLogin.test.js`、`server/test/funloomShop.test.js`、`server/test/httpConfig.test.js` — 改用新的保存结构，并覆盖切换。
- Modify: `client/admin.html`、`client/src/admin.ts`、`client/src/api.js` — 基础页两组字段和当前使用。
- Modify: `client/src/watch.ts` — 被踢下线时显示服务器返回的提示。
- Modify: `client/test/watchMarkup.test.js`、`client/test/api.test.js`。

保存请求统一用这个结构，后文称为 `funloomPayload`：

```javascript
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
```

---

### Task 1: 正式与测试两套参数分开保存

**Files:**
- Modify: `server/src/configStore.js:252-273,556-557,594-631`
- Modify: `server/test/configStore.test.js:13-54`
- Modify: `server/test/funloomLogin.test.js:14-20`
- Modify: `server/test/funloomShop.test.js:18-24,86-87,246-247`
- Modify: `server/test/httpConfig.test.js:31-45`

**Interfaces:**
- Consumes: 现有 `createConfigStore({ dataDir, projectRoot })`、`maskApiKey`、`httpUrl`、`originOnly`
- Produces:
  - `store.loadFunloom()` 返回当前生效套 `{ appId, appSecret, apiBaseUrl, frontendBaseUrl, hostOrigin }`
  - `store.adminFunloom()` 返回 `{ configured, active, official, test }`，每套含 `configured, appId, apiBaseUrl, frontendBaseUrl, hostOrigin, appSecretMask`，不含完整密钥
  - `store.saveFunloom(input)` 接收 `{ active, official, test }`，返回 `{ ...adminFunloom(), switched }`
  - `store.publicFunloom()` 仍只反映当前生效套

- [ ] **Step 1: Write the failing tests**

把 `server/test/configStore.test.js` 里现有 Funloom 测试改成新结构，并追加迁移和切换测试：

```javascript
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
```

同步改这些旧调用，让 `loadFunloom()` 仍能读到正式配置：

- `server/test/funloomLogin.test.js` 的 `savedStore()` 改为 `store.saveFunloom(funloomPayload())`，文件顶部放入同一个 `funloomPayload`
- `server/test/funloomShop.test.js` 三处 `store.saveFunloom({...})` 改为 `store.saveFunloom(funloomPayload())`，文件顶部放入同一个 `funloomPayload`
- `server/test/httpConfig.test.js` 的 PUT body 改为 `funloomPayload()`，并断言 `adminBody.official.appSecretMask === '••••alue'`

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/configStore.test.js server/test/httpConfig.test.js`

Expected: FAIL。旧 `saveFunloom` 不认识 `official`，或 `adminFunloom().active` 为 `undefined`。

- [ ] **Step 3: Write the store implementation**

在 `server/src/configStore.js` 把 Funloom 读写换成下面这套。`emptyFunloom` 改名为单套空配置，并新增文档读写：

```javascript
const emptyFunloom = { appId: '', apiBaseUrl: '', frontendBaseUrl: '', hostOrigin: '', appSecret: '' }
const emptyFunloomDoc = { active: 'official', official: { ...emptyFunloom }, test: { ...emptyFunloom } }

function readFunloomProfile(raw) {
  const value = raw && typeof raw === 'object' ? raw : {}
  return {
    appId: text(value.appId),
    apiBaseUrl: text(value.apiBaseUrl),
    frontendBaseUrl: text(value.frontendBaseUrl),
    hostOrigin: text(value.hostOrigin),
    appSecret: text(value.appSecret),
  }
}

function loadFunloomDoc() {
  const saved = readJson(funloomFile, {})
  if (saved && (saved.official || saved.test || saved.active)) {
    return {
      active: saved.active === 'test' ? 'test' : 'official',
      official: readFunloomProfile(saved.official),
      test: readFunloomProfile(saved.test),
    }
  }
  return {
    active: 'official',
    official: readFunloomProfile(saved),
    test: { ...emptyFunloom },
  }
}

function loadFunloom() {
  const doc = loadFunloomDoc()
  return { ...doc[doc.active] }
}

function funloomBlank(value) {
  return !value.appId && !value.appSecret && !value.apiBaseUrl && !value.frontendBaseUrl && !value.hostOrigin
}

function readFunloomInput(input, existing) {
  return {
    appId: text(input?.appId),
    apiBaseUrl: text(input?.apiBaseUrl),
    frontendBaseUrl: text(input?.frontendBaseUrl),
    hostOrigin: text(input?.hostOrigin),
    appSecret: text(input?.appSecret) || existing.appSecret,
  }
}

function validateFunloomProfile(value, label) {
  if (funloomBlank(value)) return value
  if (!value.appId || codePoints(value.appId) > 128) throw new Error(`${label}.appId`)
  if (!value.appSecret || codePoints(value.appSecret) > 512) throw new Error(`${label}.appSecret`)
  if (!httpUrl(value.apiBaseUrl)) throw new Error(`${label}.apiBaseUrl`)
  if (!httpUrl(value.frontendBaseUrl)) throw new Error(`${label}.frontendBaseUrl`)
  if (value.hostOrigin && !originOnly(value.hostOrigin)) throw new Error(`${label}.hostOrigin`)
  return value
}

function adminFunloomProfile(value) {
  return {
    configured: funloomReady(value),
    appId: value.appId,
    apiBaseUrl: value.apiBaseUrl,
    frontendBaseUrl: value.frontendBaseUrl,
    hostOrigin: value.hostOrigin,
    appSecretMask: maskApiKey(value.appSecret),
  }
}
```

`publicFunloom()` 继续用 `loadFunloom()`。`adminFunloom()` 和 `saveFunloom()` 改成：

```javascript
adminFunloom() {
  const doc = loadFunloomDoc()
  const current = doc[doc.active]
  return {
    configured: funloomReady(current),
    active: doc.active,
    official: adminFunloomProfile(doc.official),
    test: adminFunloomProfile(doc.test),
  }
},
saveFunloom(input) {
  const existing = loadFunloomDoc()
  const official = validateFunloomProfile(readFunloomInput(input?.official, existing.official), '正式')
  const test = validateFunloomProfile(readFunloomInput(input?.test, existing.test), '测试')
  const active = input?.active === 'test' ? 'test' : input?.active === 'official' ? 'official' : ''
  if (!active) throw new Error('请选择当前使用正式还是测试')
  const chosen = active === 'test' ? test : official
  if (!funloomReady(chosen)) {
    if (active !== existing.active) throw new Error('请先填完整目标配置')
    throw new Error('当前使用的配置必须完整')
  }
  const switched = active !== existing.active
  writeJsonAtomic(funloomFile, { active, official, test })
  writeJsonAtomic(path.join(projectRoot, 'funloom.config.json'), {
    appId: chosen.appId,
    apiBaseUrl: chosen.apiBaseUrl,
    frontendBaseUrl: chosen.frontendBaseUrl,
  })
  return { ...this.adminFunloom(), switched }
},
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/configStore.test.js server/test/funloomLogin.test.js server/test/funloomShop.test.js server/test/httpConfig.test.js`

Expected: PASS

- [ ] **Step 5: Skip commit**

用户未要求时不提交。

---

### Task 2: 切换时清登录并丢掉未完成扣费

**Files:**
- Modify: `server/src/funloomLogin.js:68-151`
- Modify: `server/src/funloomShop.js:223-367`
- Modify: `server/test/funloomLogin.test.js`
- Modify: `server/test/funloomShop.test.js`

**Interfaces:**
- Consumes: Task 1 的 `store.loadFunloom()`、`store.saveFunloom()`
- Produces:
  - `funloomLogin.clearViewers()`：清空内存和 `viewers.json` 里的全部观众凭证
  - `shop.dropPendingHolds()`：把未完成扣费记为失败，清空 holds 和道具平台缓存，不向 Funloom 补扣

- [ ] **Step 1: Write the failing tests**

在 `server/test/funloomLogin.test.js` 追加：

```javascript
test('clearing viewers invalidates existing chat tokens', async () => {
  const login = createFunloomLogin(savedStore(), {
    createClient() {
      return {
        auth: {
          async exchangeCode() {
            return { link: { funloomUserId: 'user-1' }, profileAccessToken: 'profile-token' }
          },
          async getUserProfile() {
            return { nickname: '小明', avatarUrl: '' }
          },
        },
        wallet: { async getBalance() { return { balance: 10 } } },
      }
    },
  })
  const session = await login.exchange({ code: 'code-1' })
  assert.equal(login.viewer(session.chatToken).id, 'user-1')
  login.clearViewers()
  assert.equal(login.viewer(session.chatToken), null)
})
```

在 `server/test/funloomShop.test.js` 追加：

```javascript
test('dropping pending holds does not charge Funloom', async () => {
  const asked = []
  const { shop } = fixture({
    app: { async getConfig() { return { items: [{ itemId: 'rose', name: '玫瑰', exchangePrice: 10 }] } } },
    items: {
      async exchange(request) {
        asked.push(request)
        return { balance: 90, itemName: '玫瑰' }
      },
    },
    wallet: { async getBalance() { return { balance: 100, currency: 'diamonds' } } },
  })
  await shop.save({ items: [{ itemId: 'rose', emoji: '🌹', enabled: true }] })
  await shop.quoteDanmaku('token-1', { itemId: 'rose', idempotencyKey: 'hold-key-1' })
  shop.dropPendingHolds()
  await shop.recoverHolds()
  assert.deepEqual(asked, [])
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/funloomLogin.test.js server/test/funloomShop.test.js`

Expected: FAIL，`clearViewers is not a function` 或 `dropPendingHolds is not a function`

- [ ] **Step 3: Write the implementation**

在 `createFunloomLogin` 返回对象中、`viewer` 旁边增加：

```javascript
clearViewers() {
  viewers.clear()
  persist()
},
```

在 `createFunloomShop` 返回对象中、`refresh` 旁边增加：

```javascript
dropPendingHolds() {
  for (const [idempotencyKey, held] of holds) {
    noteSpend({ id: held.playerId, nickname: '' }, held, 'failed', { key: idempotencyKey })
  }
  holds.clear()
  persistHolds()
  platformCache = null
  balances.clear()
  balanceReads.clear()
},
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/funloomLogin.test.js server/test/funloomShop.test.js`

Expected: PASS

- [ ] **Step 5: Skip commit**

用户未要求时不提交。

---

### Task 3: 保存接口在切换后让观众重新登录并刷新道具

**Files:**
- Modify: `server/src/hub.js:164-177,419-421`
- Modify: `server/src/http.js:207,532-535`
- Modify: `server/src/index.js:138,220-274`
- Modify: `server/test/httpConfig.test.js`
- Modify: `client/src/watch.ts:27-28,1643-1645,1836-1839`
- Modify: `client/test/watchMarkup.test.js:33-43`

**Interfaces:**
- Consumes: `store.saveFunloom()` 的 `switched`；`funloomLogin.clearViewers()`；`shop.dropPendingHolds()`；`shop.refresh()`
- Produces:
  - `hub.kickAll(message)`：给所有已登录观众发送 `{ type: 'session.replaced', message }`
  - `PUT /api/admin/funloom` 在 `switched` 为 true 时执行切换副作用；道具刷新失败时仍返回 200，并带 `refreshError: '道具刷新失败'`
  - 观众页 `session.replaced` 显示服务器给的 `message`

- [ ] **Step 1: Write the failing tests**

在 `server/test/httpConfig.test.js` 追加。这个测试自己起带 `funloomLogin` 和 `shop` 的服务：

```javascript
test('switching funloom logs viewers out and refreshes products', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom({
    active: 'official',
    official: {
      appId: 'app-1', appSecret: 'fls_secretvalue', apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
    },
    test: {
      appId: 'app-test', appSecret: 'fls_testsecret', apiBaseUrl: 'http://test.example',
      frontendBaseUrl: 'http://test.example/funloom', hostOrigin: '',
    },
  })
  const viewers = new Map([['token-1', { id: 'user-1', nickname: '小明', avatarUrl: '' }]])
  const kicked = []
  let refreshed = 0
  let dropped = 0
  const funloomLogin = {
    viewer(token) { return viewers.get(token) || null },
    clearViewers() { viewers.clear() },
    config() { return { configured: true, appId: store.loadFunloom().appId } },
  }
  const shop = {
    dropPendingHolds() { dropped += 1 },
    async refresh() { refreshed += 1; return { items: [] } },
  }
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
    funloomLogin,
    shop,
    kickViewers: (message) => kicked.push(message),
  }))
  const { headers } = await adminLogin(base)
  const saved = await fetch(base + '/api/admin/funloom', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      active: 'test',
      official: {
        appId: 'app-1', appSecret: '', apiBaseUrl: 'http://neo.kurangames.cn',
        frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
      },
      test: {
        appId: 'app-test', appSecret: '', apiBaseUrl: 'http://test.example',
        frontendBaseUrl: 'http://test.example/funloom', hostOrigin: '',
      },
    }),
  })
  const body = await saved.json()
  assert.equal(saved.status, 200)
  assert.equal(body.active, 'test')
  assert.equal(body.switched, true)
  assert.equal(viewers.size, 0)
  assert.deepEqual(kicked, ['登录配置已切换，请重新登录'])
  assert.equal(dropped, 1)
  assert.equal(refreshed, 1)
  const login = await fetch(base + '/api/funloom/login').then((response) => response.json())
  assert.equal(login.appId, 'app-test')
})

test('saving funloom without switching keeps viewers and skips product refresh', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const viewers = new Map([['token-1', { id: 'user-1', nickname: '小明', avatarUrl: '' }]])
  let refreshed = 0
  const funloomLogin = {
    viewer(token) { return viewers.get(token) || null },
    clearViewers() { viewers.clear() },
  }
  const shop = {
    dropPendingHolds() {},
    async refresh() { refreshed += 1; return { items: [] } },
  }
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
    funloomLogin,
    shop,
    kickViewers: () => {},
  }))
  const { headers } = await adminLogin(base)
  const payload = {
    active: 'official',
    official: {
      appId: 'app-1', appSecret: 'fls_secretvalue', apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
    },
    test: { appId: '', appSecret: '', apiBaseUrl: '', frontendBaseUrl: '', hostOrigin: '' },
  }
  assert.equal((await fetch(base + '/api/admin/funloom', { method: 'PUT', headers, body: JSON.stringify(payload) })).status, 200)
  const again = await fetch(base + '/api/admin/funloom', {
    method: 'PUT',
    headers,
    body: JSON.stringify({ ...payload, official: { ...payload.official, appSecret: '', apiBaseUrl: 'http://neo.kurangames.cn/v2' } }),
  })
  assert.equal(again.status, 200)
  assert.equal((await again.json()).switched, false)
  assert.equal(viewers.size, 1)
  assert.equal(refreshed, 0)
})

test('funloom switch still succeeds when product refresh fails', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveFunloom({
    active: 'official',
    official: {
      appId: 'app-1', appSecret: 'fls_secretvalue', apiBaseUrl: 'http://neo.kurangames.cn',
      frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
    },
    test: {
      appId: 'app-test', appSecret: 'fls_testsecret', apiBaseUrl: 'http://test.example',
      frontendBaseUrl: 'http://test.example/funloom', hostOrigin: '',
    },
  })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
    adminUsers: adminUsersFor(root),
    funloomLogin: { viewer() { return null }, clearViewers() {} },
    shop: { dropPendingHolds() {}, async refresh() { throw new Error('Funloom 请求失败，请重试') } },
    kickViewers: () => {},
  }))
  const { headers } = await adminLogin(base)
  const saved = await fetch(base + '/api/admin/funloom', {
    method: 'PUT',
    headers,
    body: JSON.stringify({
      active: 'test',
      official: {
        appId: 'app-1', appSecret: '', apiBaseUrl: 'http://neo.kurangames.cn',
        frontendBaseUrl: 'http://neo.kurangames.cn/funloom', hostOrigin: '',
      },
      test: {
        appId: 'app-test', appSecret: '', apiBaseUrl: 'http://test.example',
        frontendBaseUrl: 'http://test.example/funloom', hostOrigin: '',
      },
    }),
  })
  const body = await saved.json()
  assert.equal(saved.status, 200)
  assert.equal(body.active, 'test')
  assert.equal(body.refreshError, '道具刷新失败')
})
```

把 `client/test/watchMarkup.test.js` 里被踢提示的断言补上服务器文案：

```javascript
assert.match(script, /event\.message/)
assert.match(script, /登录配置已切换，请重新登录/)
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/httpConfig.test.js client/test/watchMarkup.test.js`

Expected: FAIL。切换后观众还在，或观众页还不会读 `event.message`。

- [ ] **Step 3: Write the implementation**

`createApp` 参数增加 `kickViewers = () => {}`。把 Funloom 保存改成：

```javascript
if (req.method === 'PUT' && url.pathname === '/api/admin/funloom') {
  const saved = store.saveFunloom(await readBody(req))
  if (saved.switched) {
    funloomLogin?.clearViewers?.()
    kickViewers('登录配置已切换，请重新登录')
    shop?.dropPendingHolds?.()
    try {
      if (shop?.refresh) await shop.refresh()
    } catch {
      return send(res, 200, { ...saved, refreshError: '道具刷新失败' })
    }
  }
  return send(res, 200, saved)
}
```

`server/src/hub.js` 在 `kickAccount` 旁增加并导出：

```javascript
function kickAll(message) {
  const text = String(message || '再其他端登陆了')
  let changed = false
  for (const socket of sockets) {
    if (!socket.player) continue
    send(socket, { type: 'session.replaced', message: text })
    socket.player = null
    socket.chatToken = ''
    changed = true
  }
  if (changed) publishAudience()
}
```

`kickAccount` 继续发送现有文案 `再其他端登陆了`。返回对象增加 `kickAll`。

`server/src/index.js`：

```javascript
let kickAccount = () => {}
let kickViewers = () => {}
```

`createApp({...})` 增加 `kickViewers: (message) => kickViewers(message)`。`attachHub` 之后：

```javascript
kickAccount = hub.kickAccount
kickViewers = hub.kickAll
```

`client/src/watch.ts`：

```javascript
const kickTitle = document.querySelector<HTMLElement>('#kick-title')!

function openKickDialog(message = '再其他端登陆了') {
  closeLoginDialog()
  kickTitle.textContent = message
  kickDialog.hidden = false
}

if (event.type === 'session.replaced') {
  openKickDialog(event.message || '再其他端登陆了')
  return
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/httpConfig.test.js server/test/funloomLogin.test.js client/test/watchMarkup.test.js`

Expected: PASS

- [ ] **Step 5: Skip commit**

用户未要求时不提交。

---

### Task 4: 基础页展示正式、测试和当前使用

**Files:**
- Modify: `client/admin.html:353-362`
- Modify: `client/src/admin.ts:12,856,1185-1216,1275-1292`
- Modify: `client/test/watchMarkup.test.js:486-508`
- Modify: `client/test/api.test.js:126-134`

**Interfaces:**
- Consumes: `GET/PUT /api/admin/funloom` 的 `{ active, official, test, switched, refreshError }`
- Produces: 基础页可分别填写两套参数，并选择当前使用

- [ ] **Step 1: Write the failing tests**

把 `client/test/watchMarkup.test.js` 中 `basic tab holds funloom login and ingest settings after the tools tab is removed` 补上：

```javascript
assert.match(basic, /当前使用/)
assert.match(basic, /name="funloomActive"/)
assert.match(basic, /value="official"/)
assert.match(basic, /value="test"/)
assert.match(basic, /正式配置/)
assert.match(basic, /测试配置/)
assert.match(basic, /name="officialAppId"/)
assert.match(basic, /name="testAppId"/)
assert.match(basic, /name="officialAppSecret"/)
assert.match(basic, /name="testAppSecret"/)
assert.match(basic, /id="official-secret-mask"/)
assert.match(basic, /id="test-secret-mask"/)
assert.match(script, /funloomActive/)
assert.match(script, /officialAppId/)
assert.match(script, /testAppId/)
```

`client/test/api.test.js` 现有 `saveFunloom({ appId: '' })` 可继续断言请求发到 `/api/admin/funloom`。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，基础页还没有 `funloomActive` 和测试配置字段。

- [ ] **Step 3: Write the page and save logic**

把 `client/admin.html` 的 `#funloom` 表单换成：

```html
<form id="funloom">
  <h2>Funloom 登录</h2>
  <fieldset>
    <legend>当前使用</legend>
    <label>正式 <input name="funloomActive" type="radio" value="official" /></label>
    <label>测试 <input name="funloomActive" type="radio" value="test" /></label>
  </fieldset>
  <h3>正式配置</h3>
  <label>应用 ID <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">Funloom 应用编号，保存后观众登录会用到。</span></span> <input name="officialAppId" /></label>
  <p class="mask" id="official-secret-mask"></p>
  <label>应用密钥 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">Funloom 的 appSecret。已保存时留空表示不修改。观众页和公开接口都不会看到它。</span></span> <input name="officialAppSecret" type="password" autocomplete="off" placeholder="已保存时留空表示不修改" /></label>
  <label>API 地址 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">Funloom 接口根地址，以 http:// 或 https:// 开头。</span></span> <input name="officialApiBaseUrl" /></label>
  <label>前端地址 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">观众点登录后跳转的 Funloom 页面地址，以 http:// 或 https:// 开头。</span></span> <input name="officialFrontendBaseUrl" /></label>
  <label>宿主源站 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">可选。只填协议和域名，例如 https://example.com，不要带路径。</span></span> <input name="officialHostOrigin" placeholder="可留空" /></label>
  <h3>测试配置</h3>
  <label>应用 ID <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">测试用的 Funloom 应用编号。只有当前使用选测试时，观众登录才会用到。</span></span> <input name="testAppId" /></label>
  <p class="mask" id="test-secret-mask"></p>
  <label>应用密钥 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">测试应用的 appSecret。已保存时留空表示不修改。观众页和公开接口都不会看到它。</span></span> <input name="testAppSecret" type="password" autocomplete="off" placeholder="已保存时留空表示不修改" /></label>
  <label>API 地址 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">测试 Funloom 接口根地址，以 http:// 或 https:// 开头。</span></span> <input name="testApiBaseUrl" /></label>
  <label>前端地址 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">测试环境下观众点登录后跳转的 Funloom 页面地址，以 http:// 或 https:// 开头。</span></span> <input name="testFrontendBaseUrl" /></label>
  <label>宿主源站 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">可选。只填协议和域名，例如 https://example.com，不要带路径。</span></span> <input name="testHostOrigin" placeholder="可留空" /></label>
  <button type="submit">保存登录参数</button>
</form>
```

`client/src/admin.ts` 把 `#secret-mask` 换成两个掩码节点，并改加载和保存：

```javascript
const officialSecretMask = document.querySelector<HTMLElement>('#official-secret-mask')!
const testSecretMask = document.querySelector<HTMLElement>('#test-secret-mask')!

function showFunloom(funloom: {
  active?: string
  official?: { appId?: string, apiBaseUrl?: string, frontendBaseUrl?: string, hostOrigin?: string, appSecretMask?: string | null }
  test?: { appId?: string, apiBaseUrl?: string, frontendBaseUrl?: string, hostOrigin?: string, appSecretMask?: string | null }
}) {
  const official = funloom.official || {}
  const test = funloom.test || {}
  fill(funloomForm, {
    officialAppId: official.appId || '',
    officialApiBaseUrl: official.apiBaseUrl || '',
    officialFrontendBaseUrl: official.frontendBaseUrl || '',
    officialHostOrigin: official.hostOrigin || '',
    testAppId: test.appId || '',
    testApiBaseUrl: test.apiBaseUrl || '',
    testFrontendBaseUrl: test.frontendBaseUrl || '',
    testHostOrigin: test.hostOrigin || '',
  })
  const active = funloom.active === 'test' ? 'test' : 'official'
  for (const input of funloomForm.querySelectorAll<HTMLInputElement>('input[name="funloomActive"]')) {
    input.checked = input.value === active
  }
  ;(funloomForm.elements.namedItem('officialAppSecret') as HTMLInputElement).value = ''
  ;(funloomForm.elements.namedItem('testAppSecret') as HTMLInputElement).value = ''
  officialSecretMask.textContent = official.appSecretMask ? `已保存应用密钥 ${official.appSecretMask}` : '尚未保存应用密钥'
  testSecretMask.textContent = test.appSecretMask ? `已保存应用密钥 ${test.appSecretMask}` : '尚未保存应用密钥'
}

function funloomProfile(data: FormData, prefix: 'official' | 'test') {
  return {
    appId: String(data.get(prefix + 'AppId') || ''),
    appSecret: String(data.get(prefix + 'AppSecret') || ''),
    apiBaseUrl: String(data.get(prefix + 'ApiBaseUrl') || ''),
    frontendBaseUrl: String(data.get(prefix + 'FrontendBaseUrl') || ''),
    hostOrigin: String(data.get(prefix + 'HostOrigin') || ''),
  }
}
```

`load()` 里用 `showFunloom(funloom)` 替换原来的单套 `fill`。提交改为：

```javascript
funloomForm.addEventListener('submit', async (event) => {
  event.preventDefault()
  const data = new FormData(funloomForm)
  try {
    const saved = await client().saveFunloom({
      active: String(data.get('funloomActive') || 'official'),
      official: funloomProfile(data, 'official'),
      test: funloomProfile(data, 'test'),
    })
    showFunloom(saved)
    if (saved.refreshError) showError(new Error(saved.refreshError))
    else showNote(saved.switched ? '已切换 Funloom 配置，观众需要重新登录' : '登录参数已保存')
  } catch (reason) {
    showError(reason)
  }
})
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/watchMarkup.test.js client/test/api.test.js`

Expected: PASS

- [ ] **Step 5: Skip commit**

用户未要求时不提交。

---

### Task 5: 全量回归并在后台核对页面

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`
- Verify: `client/admin.html` 基础页

**Interfaces:**
- Consumes: Task 1 到 Task 4 的保存、切换和页面
- Produces: 服务端和客户端测试通过；基础页能看到两套配置

- [ ] **Step 1: Run the full server suite**

Run: `node --test server/test/*.test.js`

Expected: PASS

- [ ] **Step 2: Run the full client suite**

Run: `node --test client/test/*.test.js`

Expected: PASS

- [ ] **Step 3: Check the admin page in the browser**

打开管理后台基础页。确认能看到「当前使用」、正式配置、测试配置。现有已保存参数出现在正式配置里，当前使用为正式。不要为了验证去切到未填完整的测试配置。不要改正式服。

- [ ] **Step 4: Skip commit**

用户未要求时不提交。
