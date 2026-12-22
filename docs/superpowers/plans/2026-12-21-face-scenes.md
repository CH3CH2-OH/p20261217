# 差分图片接入 SDK 场景图 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 开播时只用当前角色卡的差分图片生成 Guhwoo 场景图，开场差分成为 `start_image`，其余有图差分成为可切换画面。

**Architecture:** `configStore` 给差分分配稳定编号，并在开播前从当前角色差分算出 `scenes` 与 `startImage`。`index.js` 的唯一 `openSession` 用这份结果替换 Tools 场景图。`guhwoo.js` 把 `https` 和 `data:image` 都上传到 `/v1/live/assets`。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore` 与 `createGuhwooGateway`。

## Global Constraints

- 角色卡差分卡片的名称、本地上传图、开场选择保持不变。
- 自动切换、可去目标、停留轮数继续保存，开播和直播中都不读取。
- Tools 的场景图和开场画面继续可保存，不进入 Guhwoo 会话。
- 角色形象图片仍是角色本人，不改成差分图。
- 场景编号以英文字母开头，只含字母、数字、下划线和连字符，长度 1 到 32，且不能是 `character`。
- 没有合法编号时按顺序分配 `face1`、`face2`，跳过已占用编号。已有合法编号再次保存不变。
- 差分名称作为场景说明。没有名称时用「差分」。
- 没有图片的差分不进入会话。开场差分没有图片时，错误为「开场差分还没有图片」。
- 没有可用差分时不传 `images`，也不传 `start_image`。
- 开场差分同时出现在 `images` 和 `start_image`。
- `voice_source: client` 时不上传额外画面，不传 `images` 和 `start_image`。
- `https://` 先下载再上传；`data:image/...;base64,...` 解码后按声明类型上传。两者都使用返回的 `asset_id`。
- 手动开播和排期自动开播走同一个 `openSession`。
- 自动测试不连接真实 Guhwoo，也不开启真实直播。

---

## File structure

- `server/src/configStore.js`：分配差分编号，从当前角色差分生成开播场景。
- `server/src/guhwoo.js`：上传 `data:image` 和 `https` 图片。
- `server/src/index.js`：创建会话前替换场景参数。
- `server/test/configStore.test.js`：编号稳定、开场缺图、Tools 场景不参与开播。
- `server/test/guhwoo.test.js`：两种图片都上传成 `asset_id`，client voice 仍不传场景。
- `client/src/admin.ts`：保存角色卡时把已有差分编号原样送回。

### Task 1: 给差分分配稳定场景编号

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`
- Modify: `client/src/admin.ts`

**Interfaces:**
- Consumes: 现有 `normalizeFaces`、`saveRole`、`roleDetail`。
- Produces: `assignFaceIds(faces) -> faces`，每项包含原字段和 `id: string`。`normalizeFaces` 的返回值带 `id`。

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 末尾增加：

```js
test('face scene ids stay stable across saves', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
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
    published: true,
    faces: [
      { name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
      { name: '厨房', image: 'https://example.com/kitchen.jpg', opening: true },
    ],
  })
  const first = store.roleDetail(roleId).faces.map((face) => face.id)
  assert.deepEqual(first, ['face1', 'face2'])
  store.saveRole(roleId, {
    hostName: '豆包',
    published: true,
    faces: [
      { id: 'face2', name: '厨房', image: 'https://example.com/kitchen.jpg', opening: true },
      { id: 'customRoom', name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
    ],
  })
  assert.deepEqual(store.roleDetail(roleId).faces.map((face) => [face.id, face.name]), [
    ['face2', '厨房'],
    ['customRoom', '卧室'],
  ])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`

Expected: FAIL because `faces[0].id` is `undefined`.

- [ ] **Step 3: Write minimal implementation**

在 `server/src/configStore.js` 模块顶层、`createConfigStore` 之外导出。`normalizeFaces` 在函数内部调用它：

```js
const faceIdPattern = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/

export function assignFaceIds(faces) {
  const used = new Set()
  return (Array.isArray(faces) ? faces : []).map((face) => {
    const current = text(face?.id)
    if (faceIdPattern.test(current) && current !== 'character' && !used.has(current)) {
      used.add(current)
      return { ...face, id: current }
    }
    let number = 1
    while (used.has(`face${number}`)) number += 1
    const id = `face${number}`
    used.add(id)
    return { ...face, id }
  })
}
```

把 `normalizeFaces` 末尾的 `return input.map(...)` 改成先映射、再编号。校验保持不变：

```js
function normalizeFaces(input) {
  if (!Array.isArray(input) || input.length > 12) throw new Error('faces')
  let openingUsed = false
  const faces = input.map((item) => {
    const name = text(item?.name)
    const image = text(item?.image)
    const condition = text(item?.condition)
    const maxRounds = text(item?.maxRounds) || '不限'
    if (!name || codePoints(name) > 16 || codePoints(condition) > 80 || codePoints(maxRounds) > 8) throw new Error('faces')
    if (image && !coverUrl(image)) throw new Error('faces')
    const opening = item?.opening === true && !openingUsed
    if (opening) openingUsed = true
    const targets = Array.isArray(item?.targets) ? item.targets.map((target) => text(target)).filter(Boolean).slice(0, 8) : []
    return { id: text(item?.id), name, image, opening, targets, condition, maxRounds }
  })
  return assignFaceIds(faces)
}
```

`client/src/admin.ts` 把差分类型和读写补上编号：

```ts
type RoleFace = { id?: string, name: string, image: string, opening: boolean, targets: string[], condition: string, maxRounds: string }
```

`openRole` 读取 `id: item.id || ''`。`saveRoleCard` 的每个 face 带上 `id: face.id || ''`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js`

Expected: PASS。

- [ ] **Step 5: Commit**

```bash
git add server/src/configStore.js server/test/configStore.test.js client/src/admin.ts
git commit -m "feat: keep stable scene ids on role faces"
```

### Task 2: 开播场景只来自差分

**Files:**
- Modify: `server/src/configStore.js`
- Modify: `server/src/index.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: `assignFaceIds`。
- Produces: `liveScenesFromFaces(faces) -> { faces, scenes, startImage }`。`store.prepareLiveScenes() -> { scenes, startImage }`。缺开场图时抛出 `Error('开场差分还没有图片')`。

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 增加：

```js
test('live scenes come from faces and ignore tools scenes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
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
  const roleId = store.listRoles().roles[0].id
  store.saveRole(roleId, {
    hostName: '豆包',
    image: 'https://example.com/aster.png',
    description: '外貌',
    voice: '温柔女声',
    persona: '主持',
    published: true,
    active: true,
    faces: [
      { name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
      { name: '厨房', image: 'https://example.com/kitchen.jpg', opening: true },
      { name: '空图', image: '', opening: false },
    ],
  })
  assert.deepEqual(store.prepareLiveScenes(), {
    scenes: [
      { id: 'face1', image: 'data:image/jpeg;base64,YQ==', description: '卧室' },
      { id: 'face2', image: 'https://example.com/kitchen.jpg', description: '厨房' },
    ],
    startImage: 'face2',
  })
  assert.deepEqual(store.loadGuhwoo().scenes.map((scene) => scene.id), ['sofa'])
  store.saveRole(roleId, {
    published: true,
    active: true,
    faces: [{ name: '厨房', image: '', opening: true }],
  })
  assert.throws(() => store.prepareLiveScenes(), /开场差分还没有图片/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`

Expected: FAIL with `prepareLiveScenes is not a function`。

- [ ] **Step 3: Write minimal implementation**

在 `assignFaceIds` 后面导出：

```js
export function liveScenesFromFaces(faces) {
  const assigned = assignFaceIds(faces)
  const opening = assigned.find((face) => face.opening === true)
  if (opening && !text(opening.image)) throw new Error('开场差分还没有图片')
  const scenes = assigned.filter((face) => text(face.image)).map((face) => ({
    id: face.id,
    image: text(face.image),
    description: text(face.name) || '差分',
  }))
  return { faces: assigned, scenes, startImage: opening && text(opening.image) ? opening.id : '' }
}
```

在 `createConfigStore` 返回对象上增加：

```js
prepareLiveScenes() {
  const catalog = ensureCatalog()
  const role = catalog.roles.find((item) => item.id === catalog.activeId)
  if (!role) return { scenes: [], startImage: '' }
  const prepared = liveScenesFromFaces(role.faces || [])
  const previous = JSON.stringify(role.faces || [])
  if (previous !== JSON.stringify(prepared.faces)) {
    role.faces = prepared.faces
    writeCatalog(catalog)
  }
  return { scenes: prepared.scenes, startImage: prepared.startImage }
},
```

`server/src/index.js` 的 `openSession` 改为：

```js
openSession: (config) => {
  const liveScenes = store.prepareLiveScenes()
  return gateway.openSession({
    ...config,
    scenes: liveScenes.scenes,
    startImage: liveScenes.startImage,
    rtmpUrl: buildRtmpUrl(config.ingestHost, config.streamKey, Number(config.ingestPort) || rtmpPort),
  })
},
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js`

Expected: PASS。`loadGuhwoo().scenes` 仍是 Tools 保存的 `sofa`。

- [ ] **Step 5: Commit**

```bash
git add server/src/configStore.js server/src/index.js server/test/configStore.test.js
git commit -m "feat: build live scenes from the active role faces"
```

### Task 3: 上传差分图片并写入会话

**Files:**
- Modify: `server/src/guhwoo.js`
- Test: `server/test/guhwoo.test.js`

**Interfaces:**
- Consumes: `openSession(config)` 已有的 `scenes`、`startImage`、`voiceSource`。
- Produces: 会话 `images[id].image` 为 `asset_id`，`images[id].description` 为差分名称，`start_image` 为开场编号。

- [ ] **Step 1: Write the failing test**

在 `server/test/guhwoo.test.js` 增加：

```js
test('face images are uploaded and sent as session scenes', async () => {
  const calls = []
  const gateway = createGuhwooGateway({
    apiBase: 'https://api.guhwoo.com',
    fetch: async (url, options = {}) => {
      calls.push([options.method || 'GET', url, options.headers?.['content-type'], options.body])
      if (String(url).startsWith('https://example.com/')) {
        return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => new Uint8Array([1]).buffer }
      }
      if (url.endsWith('/v1/live/assets') && options.method === 'POST') {
        return json(200, { asset_id: options.headers['content-type'] === 'image/png' ? 'asset_room' : 'asset_kitchen' })
      }
      if (url.endsWith('/v1/live/sessions') && options.method === 'POST') {
        return json(201, { session_id: 'sess_faces', control_url: 'wss://api.guhwoo.com/control', stream: { whep_url: 'https://play.example/whep' } })
      }
      return json(200, {})
    },
    connectSocket: () => ({ send() {}, close() {}, onMessage(fn) { fn(JSON.stringify({ type: 'session.ready' })) }, onClose() {} }),
  })
  await gateway.openSession({
    ...savedConfig(),
    startImage: 'face2',
    scenes: [
      { id: 'face1', image: 'data:image/png;base64,YQ==', description: '卧室' },
      { id: 'face2', image: 'https://example.com/kitchen.jpg', description: '厨房' },
    ],
  })
  const body = JSON.parse(calls.find((call) => String(call[1]).endsWith('/v1/live/sessions'))[2])
  assert.equal(body.images.face1.image, 'asset_room')
  assert.equal(body.images.face1.description, '卧室')
  assert.equal(body.images.face2.image, 'asset_kitchen')
  assert.equal(body.start_image, 'face2')
  const uploads = calls.filter((call) => String(call[1]).endsWith('/v1/live/assets'))
  assert.equal(uploads[0][2], 'image/png')
  assert.equal(Buffer.from(uploads[0][3]).toString(), 'a')
})
```

现有 client voice 测试已经断言 `body.images` 为 `undefined`。实现后重跑它，确认传入的 `scenes` 仍被忽略。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/guhwoo.test.js`

Expected: FAIL。`data:image` 目前原样进入 `images.face1.image`，不是 `asset_room`。

- [ ] **Step 3: Write minimal implementation**

把 `uploadImage` 换成：

```js
function inlineImage(image) {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(image || ''))
  if (!match) return null
  return { type: match[1], body: Buffer.from(match[2].replace(/\s/g, ''), 'base64') }
}

async function uploadImage(apiKey, image) {
  const inline = inlineImage(image)
  let type = ''
  let body = null
  if (inline) {
    type = inline.type
    body = inline.body
  } else if (String(image || '').startsWith('https://')) {
    const downloaded = await fetch(image)
    if (!downloaded.ok) throw fail(400, '形象图片下载失败')
    type = String(downloaded.headers.get('content-type') || 'image/jpeg').split(';')[0]
    body = Buffer.from(await downloaded.arrayBuffer())
  } else {
    return image
  }
  const uploaded = await fetch(`${apiBase}/v1/live/assets`, {
    method: 'POST',
    headers: { authorization: `Bearer ${apiKey}`, 'content-type': type },
    body,
  })
  const payload = await uploaded.json().catch(() => ({}))
  if (!uploaded.ok) throw fail(uploaded.status, payload.error?.message || '形象图片上传失败')
  const assetId = payload.asset_id || payload.id || payload.data?.asset_id
  if (!assetId) throw fail(502, 'Guhwoo 没有返回形象编号')
  return assetId
}
```

`openSession` 里场景循环继续调用 `uploadImage`。`voiceSource === 'client'` 的分支不要上传 `config.scenes`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/guhwoo.test.js server/test/configStore.test.js`

Expected: PASS。

再跑全量：`node --test server/test/*.test.js client/test/*.test.js`

Expected: 全部 PASS。

- [ ] **Step 5: Commit**

```bash
git add server/src/guhwoo.js server/test/guhwoo.test.js
git commit -m "feat: upload role face images as live scenes"
```
