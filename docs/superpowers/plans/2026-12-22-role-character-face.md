# 角色图改由第一张差分承担 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 角色编辑页去掉形象图片 URL，第一张差分成为角色图和开场画面，开播时把本地图上传给 Guhwoo。

**Architecture:** `configStore` 保证每张角色至少有一张角色图差分，并把 `role.image` 同步成这张图。正式开播和角色测试用第一张图作为 `character.image`，后面有图的差分才进入 `scenes`。管理页只允许本地上传新图；旧 https 图迁移后仍可保存。`guhwoo.js` 继续把 `data:image` 和旧 `https` 图变成 `asset_id`。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore`、`createGuhwooGateway`、管理页 TypeScript。

## Global Constraints

- 角色编辑页基础信息只保留角色名、性别和直播间标题，去掉「形象图片 URL」。
- 打开角色时差分列表至少有一张。第一张标题固定为「角色图·开场画面」，没有「开场」单选，也不能删除。
- 第一张的 `opening` 固定为 `true`，其余差分的 `opening` 固定为 `false`。
- 第一张不进入 `images`。不传 `start_image`。后面有图的差分按卡片顺序成为 `scenes`。
- 新上传必须是 `data:image`。已经保存在该角色上的 https 图可以继续保存。其他新提交的 https 地址拒绝。
- 打开或保存旧角色时：差分列表为空则补上第一张；第一张没图且角色仍有旧 `image` 时，把旧图写入第一张；第一张已有图则不覆盖。
- 草稿可以没有角色图。发布、正式开播和角色测试要求第一张有图，错误为「请填写形象图片」。
- 角色详情和总览封面若是本地图，改写成 `/api/admin/roles/{roleId}/faces/{faceId}`。
- Tools 页继续使用 https 形象图片 URL、场景图和开场画面。
- 直播中临场「加入场景」仍要求 https 地址。
- `data:image` 解码后上传；旧 `https://` 先下载再上传。两者都使用返回的 `asset_id`。
- `voice_source: client` 时只上传角色图，不传额外画面。
- 自动测试不连接真实 Guhwoo，也不开启真实直播。
- 未经用户明确要求，不创建 git commit。

---

## File structure

- `server/src/configStore.js`：补齐第一张角色图、同步封面、校验本地图、从后续差分生成开播场景。
- `server/src/http.js`：总览封面和角色详情里的本地图改写成读取地址。
- `server/src/index.js`：正式开播继续走 `prepareLiveScenes()`，角色图来自已同步的第一张。
- `client/admin.html`：去掉角色编辑页形象 URL。
- `client/src/admin.ts`：第一张角色图卡片、本地预览、保存时不再提交独立形象 URL。
- `server/test/configStore.test.js`：迁移、校验、开播场景、角色测试。
- `server/test/httpConfig.test.js`：详情和总览不回传 base64。
- `server/test/liveHttp.test.js`：正式开播和角色测试使用第一张图。
- `client/test/watchMarkup.test.js`：编辑页结构和第一张卡片行为。
- 现有仍用 https 新差分图保存角色的测试，改为 `data:image`，或改成断言旧图迁移。

### Task 1: 保存角色时用第一张差分作为角色图

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 现有 `assignFaceIds`、`normalizeFaces`、`saveRole`、`roleDetail`、`listRoles`、`createRole`。
- Produces: `ensureCharacterFace(role) -> role`。第一张 `name` 为 `角色图·开场画面`，`opening` 为 `true`。`role.image` 等于第一张 `image`。`createRole()` 新建角色时带一张空的第一张卡片。

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 追加：

```javascript
test('saving a role uses the first face as the character picture', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const created = store.createRole().roles[0]
  assert.equal(store.roleDetail(created.id).faces.length, 1)
  assert.equal(store.roleDetail(created.id).faces[0].name, '角色图·开场画面')
  assert.equal(store.roleDetail(created.id).faces[0].opening, true)
  const picture = 'data:image/png;base64,aGVsbG8='
  store.saveRole(created.id, {
    hostName: '豆包',
    published: false,
    faces: [
      { name: '随便', image: picture, opening: false },
      { name: '厨房', image: 'data:image/jpeg;base64,YQ==', opening: true },
    ],
  })
  const detail = store.roleDetail(created.id)
  assert.equal(detail.image, picture)
  assert.equal(detail.faces[0].name, '角色图·开场画面')
  assert.equal(detail.faces[0].image, picture)
  assert.equal(detail.faces[0].opening, true)
  assert.equal(detail.faces[1].opening, false)
  assert.equal(store.listRoles().roles[0].image, picture)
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

test('publishing a role without a character picture is refused', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '草稿', published: false, faces: [{ name: '角色图·开场画面', image: '', opening: true }] })
  assert.equal(store.roleDetail(roleId).image, '')
  assert.throws(() => store.saveRole(roleId, {
    hostName: '草稿',
    gender: '女',
    published: true,
    faces: [{ name: '角色图·开场画面', image: '', opening: true }],
  }), /请填写形象图片/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`
Expected: FAIL，新建角色没有第一张卡片，或 `detail.image` 仍来自单独提交的 URL。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/configStore.js` 的 `coverUrl` 旁增加：

```javascript
const CHARACTER_FACE_NAME = '角色图·开场画面'

function blankCharacterFace() {
  return { id: '', name: CHARACTER_FACE_NAME, image: '', opening: true, targets: [], condition: '', maxRounds: '不限' }
}

function ensureCharacterFace(role) {
  const faces = Array.isArray(role?.faces) ? role.faces.map((face) => ({ ...face })) : []
  if (faces.length === 0) faces.push(blankCharacterFace())
  if (!text(faces[0].image) && coverUrl(role?.image)) faces[0].image = text(role.image)
  faces[0].name = CHARACTER_FACE_NAME
  faces[0].opening = true
  for (let index = 1; index < faces.length; index += 1) faces[index].opening = false
  const assigned = assignFaceIds(faces)
  role.faces = assigned
  role.image = text(assigned[0].image)
  return role
}
```

`createRole` 写入角色时带上 `faces: [blankCharacterFace()]`。

`normalizeFaces(input, existingFaces, roleId)` 改为：

- 先把 `input` 交给现有恢复图片地址逻辑。
- 结果为空时改用 `[blankCharacterFace()]`。
- 第一张名称固定为 `角色图·开场画面`，`opening` 为 `true`。
- 其余卡片 `opening` 为 `false`。
- 图片为空可以通过。非空时：`data:image` 通过；https 仅当它等于该编号已保存图片，或等于迁移前第一张/旧封面时通过；否则 `throw new Error('faces')`。

`saveRole` 在 `applyProfile` 之后调用 `ensureCharacterFace`，并用第一张图覆盖 `character.image`。`published === true` 且第一张没有图时 `throw new Error('请填写形象图片')`。

`roleDetail`、`listRoles`、`loadOfficialGuhwoo` 读取角色前先 `ensureCharacterFace`；若角色内容因此变化，写回 `roles.json`。

`guhwooReady` 拆成 Tools 仍要求 `httpsUrl(value.image)`，正式角色改为 `coverUrl(value.image)`，这样本地角色图也能让 `publicGuhwoo().configured` 为真。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js`
Expected: 本任务新增的 3 个测试 PASS。旧测试若仍向新角色提交从未保存过的 https 差分图，先改成 `data:image/png;base64,aGVsbG8=`，或改成先写入旧 `roles.json` 再断言迁移。

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 2: 开播和角色测试使用第一张角色图

**Files:**
- Modify: `server/src/configStore.js`
- Modify: `server/src/index.js`
- Test: `server/test/configStore.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: Task 1 的 `ensureCharacterFace(role)`，第一张是角色图。
- Produces: `liveScenesFromFaces(faces)` 只把第二张及之后有图的差分放进 `scenes`，`startImage` 仍为 `''`。`prepareLiveScenes()` 和 `roleTestConfig(roleId)` 的 `image` 都是第一张图。第一张没图时抛出「请填写形象图片」。

- [ ] **Step 1: Write the failing test**

替换 `live scenes come from faces and ignore tools scenes` 的断言，并追加：

```javascript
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
      { name: '角色图·开场画面', image: 'data:image/png;base64,aGVsbG8=', opening: true },
      { name: '厨房', image: 'data:image/jpeg;base64,YQ==', opening: false },
      { name: '空图', image: '', opening: false },
    ],
  })
  assert.deepEqual(store.prepareLiveScenes(), {
    scenes: [{ id: 'face2', image: 'data:image/jpeg;base64,YQ==', description: '厨房' }],
    startImage: '',
  })
  assert.equal(store.loadOfficialGuhwoo().image, 'data:image/png;base64,aGVsbG8=')
  assert.deepEqual(store.loadToolsGuhwoo().scenes.map((scene) => scene.id), ['sofa'])
  assert.throws(() => store.saveRole(roleId, {
    gender: '女', published: true,
    active: true,
    faces: [{ name: '角色图·开场画面', image: '', opening: true }],
  }), /请填写形象图片/)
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
      faces: [{ id: 'face1', name: '角色图·开场画面', image: '', opening: true }],
    }],
  }))
  const store = createConfigStore({ dataDir, projectRoot: root })
  assert.throws(() => store.prepareLiveScenes(), /请填写形象图片/)
})
```

把 `role test uses saved role` 一类断言改成：`config.image` 等于第一张图，`config.scenes` 不含第一张。`liveHttp.test.js` 里 `opened.image` 改为第一张图；若测试只保存了旧 `image` URL、没有 faces，迁移后 `opened.image` 仍等于那张旧 URL。

`live scenes refuse more than 19 pictured faces` 改为：第一张是角色图，后面 20 张有图差分时拒绝；后面 19 张有图时通过。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js server/test/liveHttp.test.js`
Expected: FAIL，`scenes` 仍包含第一张，或角色测试仍要求 `httpsUrl(character.image)`。

- [ ] **Step 3: Write minimal implementation**

```javascript
export function liveScenesFromFaces(faces) {
  const assigned = assignFaceIds(ensureCharacterFace({ faces, image: '' }).faces)
  const scenes = assigned.slice(1).filter((face) => text(face.image)).map((face) => ({
    id: face.id,
    image: text(face.image),
    description: text(face.name) || '差分',
  }))
  if (scenes.length > 19) throw new Error('差分图片最多 19 张')
  return { faces: assigned, scenes, startImage: '' }
}
```

`prepareLiveScenes` 先 `ensureCharacterFace(role)`。第一张没有图时 `throw new Error('请填写形象图片')`。写回补齐后的 faces。

`roleTestConfig` 用 `coverUrl(character.image)` 代替 `httpsUrl(character.image)`，缺图仍报「请填写形象图片」。返回的 `scenes` 使用新的 `liveScenesFromFaces`。

`index.js` 正式开播继续 `store.prepareLiveScenes()`，不要改 Tools 分支。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js server/test/liveHttp.test.js server/test/guhwoo.test.js`
Expected: PASS。`guhwoo.js` 已能上传 `data:image` 和 `https`，本任务不改上传协议。

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 3: 管理接口不回传本地图原文

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/configStore.js`
- Test: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: Task 1 后 `listRoles().roles[].image` 和 `roleDetail().image` 可能是 `data:image`。
- Produces: `GET /api/admin/roles` 和 `GET /api/admin/roles/:id` 把本地封面改写成 `/api/admin/roles/{roleId}/faces/{firstFaceId}`。`GET` 该地址仍返回图片字节。

- [ ] **Step 1: Write the failing test**

把 `opening a role does not download embedded face pictures` 的第一张改成角色图，并追加总览断言：

```javascript
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [{ name: '角色图·开场画面', image: picture, opening: true }],
  })
  const listed = await (await fetch(base + '/api/admin/roles')).json()
  const detail = await (await fetch(base + '/api/admin/roles/' + roleId)).json()
  assert.equal(listed.roles[0].image, `/api/admin/roles/${roleId}/faces/${detail.faces[0].id}`)
  assert.equal(detail.image, listed.roles[0].image)
  assert.equal(JSON.stringify(listed).includes(picture), false)
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/httpConfig.test.js`
Expected: FAIL，总览仍直接返回 `data:image`。

- [ ] **Step 3: Write minimal implementation**

在 `presentAdminRole` 中，若 `detail.image` 是 `data:image` 且第一张有 `id`，把 `detail.image` 改成该脸的读取地址。`listRoles` 对本地封面做同样改写；`configStore.listRoles` 可增加 `coverFaceId`，或由 `http.js` 在返回列表前读取每张角色的第一张编号。优先在 `listRoles` 返回的每项增加已有 `id`，并用第一张 `id` 拼地址。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/httpConfig.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 4: 角色编辑页改用第一张角色图

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 3 返回的角色详情，`faces[0]` 是角色图。
- Produces: 编辑页没有 `#role-image`。预览和保存都使用 `editorFaces[0].image`。第一张不能删除。

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('role editor uses the first face as the character picture', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const editor = admin.slice(admin.indexOf('id="role-editor"'), admin.indexOf('id="panel-room"'))
  assert.equal(editor.includes('形象图片 URL'), false)
  assert.equal(editor.includes('id="role-image"'), false)
  assert.match(admin, /形象图片 URL/)
  const render = script.slice(script.indexOf('function renderFaces'), script.indexOf('function readVideoSeconds'))
  assert.match(render, /角色图·开场画面/)
  assert.match(render, /index === 0/)
  assert.equal(script.includes('roleImageInput'), false)
  const save = script.slice(script.indexOf('async function saveRoleCard'), script.indexOf('guhwooForm.addEventListener'))
  assert.equal(save.includes('image: roleImageInput'), false)
})
```

Tools 页仍保留「形象图片 URL」，所以 `admin.includes('形象图片 URL')` 为真，但角色编辑片段里为假。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`
Expected: FAIL，编辑页仍有 `#role-image`。

- [ ] **Step 3: Write minimal implementation**

`client/admin.html` 删除：

```html
<label class="role-image-url">形象图片 URL <input id="role-image" type="url" placeholder="https:// 图片地址，用作角色卡封面" /></label>
```

`client/src/admin.ts`：

- 删除 `roleImageInput`。
- `paintPhone` 使用 `editorFaces[0]?.image`。
- `openRole` 若 `role.faces` 为空，设 `editorFaces = [{ id: '', name: '角色图·开场画面', image: role.image || '', opening: true, targets: [], condition: '', maxRounds: '不限' }]`；否则第一张名称显示为「角色图·开场画面」。
- `renderFaces` 在 `index === 0` 时不渲染「开场」单选和「删除」，名称输入改为只读标题「角色图·开场画面」。
- 添加差分时 `opening` 为 `false`，默认名仍为 `差分N`。
- `roleSnapshot` 和 `saveRoleCard` 不再提交独立 `image` 字段，只提交 `faces`。
- 名称和标题的 `input` 监听里去掉 `role-image`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 5: 回归现有角色保存和开播测试

**Files:**
- Modify: `server/test/configStore.test.js`
- Modify: `server/test/liveHttp.test.js`
- Modify: `server/test/httpConfig.test.js`
- Modify: `server/test/liveSessions.test.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: Task 1 到 Task 4 的保存、开播和页面行为。
- Produces: 全套自动测试通过。Tools 保存仍接受 https 形象图。

- [ ] **Step 1: Write the failing test**

先跑全套，把仍按旧规则写的用例列出来。重点改这些断言：

- 只保存 `image: 'https://example.com/...'`、不传 `faces` 的已发布角色：迁移后 `loadOfficialGuhwoo().image` 仍等于该 URL，可以继续开播。
- 同时保存旧封面 URL 和另一张第一差分图时，封面和 `character.image` 以第一张为准。
- `role faces keep every picture` 的第一张名称变为「角色图·开场画面」。
- 新提交 https 差分图的测试改为本地 `data:image`。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: 仍有旧断言失败。

- [ ] **Step 3: Write minimal implementation**

只改测试数据和断言，使它们符合已确认规格。不改 Tools 的 https 校验，不改 `liveControl.js` 的加入场景规则。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: PASS

再启动现有本地服务，打开管理页角色编辑：确认没有形象 URL，第一张可本地上传，保存后总览封面更新。Tools 页仍能保存 https 形象图。

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

## Spec coverage

- 去掉角色编辑页形象 URL：Task 4
- 第一张固定为角色图·开场画面：Task 1、Task 4
- 总览、预览、正式开播、角色测试使用第一张：Task 1、Task 2、Task 4
- 新图只接受本地上传，旧 https 可迁移：Task 1
- 开播上传 `asset_id`：Task 2，沿用现有 `guhwoo.js`
- Tools 与临场加入场景保持原样：Task 2、Task 5
- 缺图时发布、开播、测试失败：Task 1、Task 2
