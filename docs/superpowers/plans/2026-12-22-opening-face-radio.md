# 差分图片用「开场」单选指定角色图 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 差分卡片按设计稿显示「开场」单选，任意一张有图差分都可以成为角色图和开场画面。

**Architecture:** `configStore` 保证每张角色恰好一张开场差分，并把 `role.image` 同步成这张图。正式开播和角色测试用开场图作为 `character.image`，其余有图差分进入 `scenes`。管理页每张卡片都可改名、删除，并用单选切换开场。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore`、管理页 TypeScript。

## Global Constraints

- 去掉第一张卡片的固定标题「角色图·开场画面」。
- 每张差分都按设计稿显示：缩略图、「开场」单选、名称、删除、可换目标、切换条件、停留轮数。
- 同一时间只能选中一张「开场」。必须有一张。默认第一张。
- 没有图片的差分不能被点成开场。草稿里第一张可以还没有图，这时开场仍停在第一张。
- 每张都可以改名、删除。列表至少保留一张；只剩一张时隐藏删除。
- 删掉当前开场后，剩下的第一张自动成为开场。
- 开场差分不进入 `images`。不传 `start_image`。其余有图差分按卡片顺序成为 `scenes`。
- 新上传必须是 `data:image`。已经保存在该角色上的 https 图可以继续保存。其他新提交的 https 地址拒绝。
- 打开旧角色时：差分列表为空则补上一张空开场；当前开场没图且角色仍有旧 `image` 时，把旧图写入开场差分；开场已有图则不覆盖。
- 草稿可以没有角色图。发布、正式开播和角色测试要求开场有图，错误为「请填写形象图片」。
- 被标为开场但没有图、且另有有图差分时，保存拒绝，错误为「开场差分还没有图片」。
- 角色详情和总览封面若是本地图，改写成 `/api/admin/roles/{roleId}/faces/{faceId}`。总览封面读取开场差分。
- Tools 页继续使用 https 形象图片 URL、场景图和开场画面。
- 直播中临场「加入场景」仍要求 https 地址。
- 自动测试不连接真实 Guhwoo，也不开启真实直播。
- 未经用户明确要求，不创建 git commit。

---

## File structure

- `server/src/configStore.js`：规范化开场单选、同步封面、从非开场差分生成开播场景。
- `server/src/http.js`：总览封面和角色详情封面改读开场差分。
- `client/src/admin.ts`：按设计稿渲染每张差分，预览和保存跟随开场。
- `client/src/styles.css`：开场卡片高亮边框，缩略图「换一张」。
- `server/test/configStore.test.js`：开场选择、封面同步、开播场景。
- `server/test/httpConfig.test.js`：总览封面来自开场差分。
- `server/test/liveHttp.test.js`：正式开播使用开场差分。
- `client/test/watchMarkup.test.js`：编辑页结构和开场单选。

### Task 1: 保存角色时用开场差分作为角色图

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 现有 `assignFaceIds`、`normalizeFaces`、`saveRole`、`roleDetail`、`listRoles`、`createRole`。
- Produces: `ensureCharacterFace(role, previousFaces) -> role`。恰好一张 `opening` 为 `true`。`role.image` 等于开场差分的 `image`。`createRole()` 新建一张名为 `差分1` 的空开场卡片。`openingFace(faces)` 返回开场差分，没有开场时返回第一张。

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 末尾追加：

```javascript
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
```

同时改这些现有断言，使它们不再要求第一张锁死名称：

- `roles overview lists cards`：`detail.faces[0].name` 改为 `'举杯微笑'`。
- `face scene ids stay stable across saves`：重排后第一张名称保持 `'厨房'`，`opening` 为 `true`。
- `saving a role uses the first face as the character picture`：改成上面的新测试后删除旧测试，或把旧测试改成断言开场可以不是第一张。
- `publishing a role without a character picture is refused`：草稿名称改为 `'差分1'`。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`
Expected: FAIL，新建角色第一张仍叫「角色图·开场画面」，或保存后 `role.image` 仍是第一张。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/configStore.js` 替换角色图辅助函数：

```javascript
function blankCharacterFace() {
  return { id: '', name: '差分1', image: '', opening: true, targets: [], condition: '', maxRounds: '不限' }
}

function openingFace(faces) {
  const list = Array.isArray(faces) ? faces : []
  return list.find((face) => face.opening === true) || list[0] || null
}

function ensureCharacterFace(role, previousFaces) {
  const faces = Array.isArray(role?.faces) ? role.faces.map((face) => ({ ...face })) : []
  if (faces.length === 0) faces.push(blankCharacterFace())
  let openingUsed = false
  for (const face of faces) {
    const opening = face.opening === true && !openingUsed
    face.opening = opening
    if (opening) openingUsed = true
  }
  if (!openingUsed) faces[0].opening = true
  const opening = openingFace(faces)
  const previousOpening = openingFace(previousFaces)
  const canMigrate = !previousOpening || !text(previousOpening.image)
  if (canMigrate && opening && !text(opening.image) && coverUrl(role?.image)) opening.image = text(role.image)
  if (opening && !text(opening.image) && faces.some((face) => text(face.image))) throw new Error('开场差分还没有图片')
  const assigned = assignFaceIds(faces)
  role.faces = assigned
  role.image = text(openingFace(assigned)?.image)
  return role
}
```

`normalizeFaces` 不再按序号锁名称和开场：

```javascript
function normalizeFaces(input, existingFaces, roleId, existingCover) {
  if (!Array.isArray(input)) throw new Error('faces')
  const source = input.length ? input : [blankCharacterFace()]
  const faces = source.map((item) => {
    const name = text(item?.name) || '差分'
    const id = text(item?.id)
    const image = restoreFaceImage(roleId, existingFaces, id, text(item?.image))
    const condition = text(item?.condition)
    const maxRounds = text(item?.maxRounds) || '不限'
    if (!name || codePoints(name) > 16 || codePoints(maxRounds) > 8) throw new Error('faces')
    if (image && !image.startsWith('data:image/') && !keptHttpsFace(image, existingFaces, id, existingCover)) throw new Error('faces')
    const opening = item?.opening === true
    const targets = Array.isArray(item?.targets) ? item.targets.map((target) => text(target)).filter(Boolean).slice(0, 8) : []
    return { id, name, image, opening, targets, condition, maxRounds }
  })
  return assignFaceIds(faces)
}
```

`keptHttpsFace` 继续允许：该差分已保存的同一 https 图，或与角色旧封面相同的 https 图。`saveRole` 仍在 `ensureCharacterFace` 之后检查发布必须有图。`roleCard` 的封面路径改为开场差分：

```javascript
function roleCard(role, activeId) {
  const opening = openingFace(role.faces)
  const raw = coverUrl(role.image)
  const image = raw.startsWith('data:image/') && opening?.id
    ? facePicturePath(role.id, opening.id)
    : raw
  return {
    id: role.id,
    name: role.hostName || '未命名',
    image,
    published: role.published === true,
    active: role.id === activeId,
  }
}
```

删除不再使用的 `CHARACTER_FACE_NAME`。`ensureCharacterFace` 在读取路径被调用时，若开场没图但另有图，旧数据按「默认第一张」处理：读取时不要抛「开场差分还没有图片」，只在 `saveRole` 抛出。读取实现：

```javascript
if (previousFaces !== undefined && opening && !text(opening.image) && faces.some((face) => text(face.image))) {
  throw new Error('开场差分还没有图片')
}
```

`persistCharacterFaces` 调用 `ensureCharacterFace(role)` 时不传 `previousFaces`，因此打开旧角色不会因为空开场失败。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js`
Expected: 本任务新增断言通过。若仍有「第一张固定名称」或「场景只取第一张之后」的旧断言失败，记下来留给 Task 2 和 Task 5，不要把开场重新锁回第一张。

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 2: 开播和角色测试使用开场差分

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: Task 1 的 `ensureCharacterFace`、`openingFace`。
- Produces: `liveScenesFromFaces(faces)` 排除开场差分。`prepareLiveScenes()` 和 `roleTestConfig()` 的 `character.image` 来自开场图。

- [ ] **Step 1: Write the failing test**

把 `live scenes come from later faces and ignore tools scenes` 改成：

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
  assert.deepEqual(store.loadToolsGuhwoo().scenes.map((scene) => scene.id), ['sofa'])
  assert.throws(() => store.saveRole(roleId, {
    gender: '女', published: true,
    active: true,
    faces: [{ name: '差分1', image: '', opening: true }],
  }), /请填写形象图片/)
})
```

`live scenes refuse more than 19 pictured faces` 里第一张名称改为 `'差分1'`，`opening: index === 0` 保持不变。21 张有图且第一张开场时，非开场有图差分是 20 张，仍应抛出「差分图片最多 19 张」。

`server/test/liveHttp.test.js` 的 `temporary live for a role opens that role image and faces`：角色 B 改成开场在第二张：

```javascript
store.saveRole(roleB, {
  hostName: '豆包',
  description: '外貌',
  voice: '声音',
  persona: '人设',
  gender: '女', published: true,
  faces: [
    { name: '厨房', image: 'data:image/jpeg;base64,Yg==', opening: false },
    { name: '扑克牌', image: 'data:image/png;base64,aGVsbG8=', opening: true },
  ],
})
```

断言改为：

```javascript
assert.equal(opened.image, 'data:image/png;base64,aGVsbG8=')
assert.equal(opened.scenes[0].description, '厨房')
assert.equal(opened.scenes.length, 1)
assert.equal(store.loadOfficialGuhwoo().image, 'data:image/png;base64,aGVsbG8=')
```

角色 A 的空开场草稿保持 `opening: true` 在第一张，并给第一张补上可发布的图，避免发布失败：

```javascript
faces: [
  { name: '差分1', image: 'data:image/jpeg;base64,YQ==', opening: true },
  { name: '卧室', image: 'data:image/jpeg;base64,YQ==', opening: false },
],
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js server/test/liveHttp.test.js`
Expected: FAIL，`prepareLiveScenes().scenes` 仍丢掉第一张，或 `character.image` 仍是第一张。

- [ ] **Step 3: Write minimal implementation**

```javascript
export function liveScenesFromFaces(faces) {
  const assigned = assignFaceIds(ensureCharacterFace({ faces, image: '' }).faces)
  const scenes = assigned.filter((face) => face.opening !== true && text(face.image)).map((face) => ({
    id: face.id,
    image: text(face.image),
    description: text(face.name) || '差分',
  }))
  if (scenes.length > 19) throw new Error('差分图片最多 19 张')
  return { faces: assigned, scenes, startImage: '' }
}
```

`prepareLiveScenes` 和 `roleTestConfig` 继续先 `persistCharacterFaces`，再用已同步的 `role.image` 检查「请填写形象图片」。不要改 Tools 分支。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js server/test/liveHttp.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 3: 管理接口封面读取开场差分

**Files:**
- Modify: `server/src/http.js`
- Test: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: Task 1 保存后的 `detail.image` 和 `faces[].opening`。
- Produces: `presentAdminRole(detail)` 把本地封面改写成开场差分的读取地址。

- [ ] **Step 1: Write the failing test**

把 `opening a role does not download embedded face pictures` 改成开场在第二张：

```javascript
test('opening a role does not download embedded face pictures', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const roleId = store.createRole().roles[0].id
  const first = 'data:image/png;base64,aGVsbG8='
  const opening = 'data:image/jpeg;base64,YQ=='
  store.saveRole(roleId, {
    hostName: 'Aster',
    published: false,
    faces: [
      { name: '举杯微笑', image: first, opening: false },
      { name: '扑克牌', image: opening, opening: true },
    ],
  })
  const base = await listen(createApp({
    store,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, whepUrl: null, host: null }) },
    voices: async () => [],
    assetsDir: null,
  }))
  const listed = await (await fetch(base + '/api/admin/roles')).json()
  const detail = await (await fetch(base + '/api/admin/roles/' + roleId)).json()
  assert.equal(listed.roles[0].image, `/api/admin/roles/${roleId}/faces/${detail.faces[1].id}`)
  assert.equal(detail.image, listed.roles[0].image)
  assert.equal(JSON.stringify(listed).includes(opening), false)
  assert.equal(detail.faces[1].name, '扑克牌')
  assert.equal(detail.faces[1].image.includes('base64'), false)
  assert.equal(detail.faces[1].image, `/api/admin/roles/${roleId}/faces/${detail.faces[1].id}`)
  const image = await fetch(base + detail.faces[1].image)
  assert.equal(image.status, 200)
  const saved = await fetch(base + '/api/admin/roles/' + roleId, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      hostName: 'Aster',
      published: false,
      faces: detail.faces.map((face) => ({ id: face.id, name: face.name, image: face.image, opening: face.opening })),
    }),
  })
  assert.equal(saved.status, 200)
  assert.equal(store.roleDetail(roleId).faces[1].image, opening)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/httpConfig.test.js`
Expected: FAIL，总览封面仍指向 `faces[0]`。

- [ ] **Step 3: Write minimal implementation**

```javascript
function presentAdminRole(detail) {
  const faces = (detail.faces || []).map((face) => ({
    ...face,
    image: typeof face.image === 'string' && face.image.startsWith('data:image/')
      ? `/api/admin/roles/${detail.id}/faces/${face.id}`
      : (face.image || ''),
  }))
  const opening = faces.find((face) => face.opening === true) || faces[0]
  const image = typeof detail.image === 'string' && detail.image.startsWith('data:image/') && opening?.id
    ? `/api/admin/roles/${detail.id}/faces/${opening.id}`
    : (detail.image || '')
  return { ...detail, image, faces }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/httpConfig.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 4: 角色编辑页按设计稿选择开场

**Files:**
- Modify: `client/src/admin.ts`
- Modify: `client/src/styles.css`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 3 返回的 `faces[].opening` 和封面地址。
- Produces: 编辑页每张差分都有「开场」单选。预览和保存使用当前开场。

- [ ] **Step 1: Write the failing test**

把 `role editor uses the first face as the character picture` 换成：

```javascript
test('role editor uses the opening face as the character picture', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const css = fs.readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')
  const editor = admin.slice(admin.indexOf('id="role-editor"'), admin.indexOf('id="panel-room"'))
  assert.equal(editor.includes('形象图片 URL'), false)
  assert.equal(editor.includes('id="role-image"'), false)
  assert.match(admin, /形象图片 URL/)
  const render = script.slice(script.indexOf('function renderFaces'), script.indexOf('function readVideoSeconds'))
  assert.equal(render.includes('角色图·开场画面'), false)
  assert.match(render, /开场/)
  assert.match(render, /换一张/)
  assert.match(render, /type = 'radio'|type=\"radio\"/)
  assert.match(css, /\.face-card\.is-opening/)
  const save = script.slice(script.indexOf('async function saveRoleCard'), script.indexOf('guhwooForm.addEventListener'))
  assert.equal(save.includes('opening: index === 0'), false)
  assert.match(script, /editorFaces\.find\(\(face\) => face\.opening\)/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`
Expected: FAIL，`renderFaces` 仍写着「角色图·开场画面」。

- [ ] **Step 3: Write minimal implementation**

`paintPhone` 改为：

```javascript
function openingEditorFace() {
  return editorFaces.find((face) => face.opening) || editorFaces[0]
}

function paintPhone() {
  const title = roleTitleInput().value.trim() || roleNameInput().value.trim() || '直播间'
  document.querySelector<HTMLElement>('#role-phone-title')!.textContent = title
  const stage = document.querySelector<HTMLElement>('#role-phone-stage')!
  const cover = document.querySelector<HTMLElement>('#role-phone-cover')!
  const image = openingEditorFace()?.image || ''
  stage.classList.toggle('has-image', Boolean(image))
  stage.style.backgroundImage = image ? `url("${image.replace(/"/g, '')}")` : ''
  cover.textContent = image ? '' : '待上传封面'
  cover.hidden = roleTestRunning
  fitRolePhone()
}
```

`renderFaces` 对每一张都渲染设计稿结构：

```javascript
function renderFaces() {
  const list = document.querySelector<HTMLElement>('#role-faces')!
  list.replaceChildren()
  if (!editorFaces.some((face) => face.opening) && editorFaces[0]) editorFaces[0].opening = true
  editorFaces.forEach((face, index) => {
    const card = document.createElement('article')
    card.className = face.opening ? 'face-card is-opening' : 'face-card'
    const thumb = document.createElement('div')
    thumb.className = 'face-thumb'
    thumb.textContent = face.image ? '换一张' : `第${['一', '二', '三', '四', '五', '六', '七', '八', '九', '十', '十一', '十二'][index] || index + 1}张`
    if (face.image) thumb.style.backgroundImage = `url("${face.image.replace(/"/g, '')}")`
    thumb.setAttribute('role', 'button')
    thumb.tabIndex = 0
    thumb.title = face.image ? '更换图片' : '上传图片'
    const pickFaceImage = () => {
      faceFileIndex = index
      document.querySelector<HTMLInputElement>('#role-face-file')!.click()
    }
    thumb.addEventListener('click', pickFaceImage)
    thumb.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        pickFaceImage()
      }
    })
    const body = document.createElement('div')
    const top = document.createElement('div')
    top.className = 'face-top'
    const openingLabel = document.createElement('label')
    const opening = document.createElement('input')
    opening.type = 'radio'
    opening.name = 'role-face-opening'
    opening.checked = face.opening
    opening.disabled = !face.image && !face.opening
    opening.addEventListener('change', () => {
      if (!face.image) return
      editorFaces.forEach((item, itemIndex) => { item.opening = itemIndex === index })
      renderFaces()
      paintPhone()
    })
    openingLabel.append(opening, document.createTextNode('开场'))
    const name = document.createElement('input')
    name.className = 'face-name'
    name.maxLength = 16
    name.value = face.name
    name.placeholder = '差分名称'
    name.addEventListener('input', () => { editorFaces[index].name = name.value })
    name.addEventListener('blur', () => renderFaces())
    top.append(openingLabel, name)
    if (editorFaces.length > 1) {
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'linkish'
      remove.textContent = '删除'
      remove.addEventListener('click', () => {
        const wasOpening = editorFaces[index].opening
        editorFaces.splice(index, 1)
        if (wasOpening && editorFaces[0]) {
          editorFaces.forEach((item, itemIndex) => { item.opening = itemIndex === 0 })
        }
        renderFaces()
        paintPhone()
      })
      top.append(remove)
    }
    const jump = document.createElement('p')
    jump.className = 'role-help'
    jump.textContent = '从这张能直接换到'
    const chips = document.createElement('div')
    chips.className = 'face-chips'
    editorFaces.forEach((other, otherIndex) => {
      if (otherIndex === index || !other.name.trim()) return
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.textContent = other.name.trim()
      chip.setAttribute('aria-pressed', String(face.targets.includes(other.name.trim())))
      chip.addEventListener('click', () => {
        const target = other.name.trim()
        const has = editorFaces[index].targets.includes(target)
        editorFaces[index].targets = has ? editorFaces[index].targets.filter((item) => item !== target) : [...editorFaces[index].targets, target]
        renderFaces()
      })
      chips.append(chip)
    })
    const condition = document.createElement('input')
    condition.value = face.condition
    condition.placeholder = '留空时仅手动切换'
    condition.addEventListener('input', () => { editorFaces[index].condition = condition.value })
    const roundsLabel = document.createElement('label')
    roundsLabel.textContent = '自动切换后最多停留几轮'
    const rounds = document.createElement('select')
    for (const option of ['不限', '1', '2', '3']) {
      const item = document.createElement('option')
      item.value = option
      item.textContent = option
      rounds.append(item)
    }
    rounds.value = ['不限', '1', '2', '3'].includes(face.maxRounds) ? face.maxRounds : '不限'
    rounds.addEventListener('change', () => { editorFaces[index].maxRounds = rounds.value })
    roundsLabel.append(rounds)
    body.append(top, jump, chips, condition, roundsLabel)
    card.append(thumb, body)
    list.append(card)
  })
}
```

`openRole`：

```javascript
editorFaces = (role.faces || []).map((item: RoleFace) => ({
  id: item.id || '',
  name: item.name,
  image: item.image || '',
  opening: item.opening === true,
  targets: item.targets || [],
  condition: item.condition || '',
  maxRounds: item.maxRounds || '不限',
}))
if (editorFaces.length === 0) {
  editorFaces = [{ id: '', name: '差分1', image: role.image || '', opening: true, targets: [], condition: '', maxRounds: '不限' }]
}
if (!editorFaces.some((face) => face.opening)) editorFaces[0].opening = true
```

保存和快照：

```javascript
faces: editorFaces.map((face) => ({ ...face, id: face.id || '', name: face.name.trim() || '差分', opening: face.opening === true })),
```

添加差分保持 `opening: false`。上传图片后如果当前没有任何有图开场，把刚上传的这张设为开场：

```javascript
editorFaces[faceFileIndex].image = await readFaceImage(file)
if (!editorFaces.some((face) => face.opening && face.image)) {
  editorFaces.forEach((face, index) => { face.opening = index === faceFileIndex })
}
```

`styles.css` 增加：

```css
.face-card.is-opening { border-color: #5544c8; }
.face-thumb { color: white; text-shadow: 0 1px 2px #0008; }
.face-top .linkish { margin-left: auto; color: #c45b7a; }
```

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

**Interfaces:**
- Consumes: Task 1 到 Task 4 的保存、开播和页面行为。
- Produces: 全套自动测试通过。Tools 保存仍接受 https 形象图。

- [ ] **Step 1: Write the failing test**

先跑全套，列出仍按「第一张固定为角色图」写的用例。重点改这些断言：

- 第一张名称不再被改成「角色图·开场画面」。
- 开场可以不是第一张时，`role.image` 和封面路径跟开场走。
- `live start refuses a published role whose character picture is missing` 的空开场名称改为 `'差分1'`。
- `opening an old role copies the previous cover onto an empty first face` 仍应把旧封面写到默认开场，也就是第一张。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: 仍有旧断言失败。

- [ ] **Step 3: Write minimal implementation**

只改测试数据和断言，使它们符合已确认规格。不改 Tools 的 https 校验，不改 `liveControl.js` 的加入场景规则。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: PASS

再打开管理页角色编辑：确认每张差分都有「开场」单选，默认第一张；有图才能改选；选中卡片有高亮边框；缩略图显示「换一张」；保存后总览封面来自开场图。Tools 页仍能保存 https 形象图。

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

## Spec coverage

- 去掉「角色图·开场画面」固定标题：Task 4
- 设计稿卡片结构和「开场」单选：Task 4
- 任意有图差分可成为角色图：Task 1、Task 4
- 封面、预览、正式开播、角色测试使用开场图：Task 1、Task 2、Task 3、Task 4
- 开场不进入 `images`：Task 2
- 空图不能选开场、删除后回落第一张：Task 1、Task 4
- Tools 与临场加入场景保持原样：Task 2、Task 5
