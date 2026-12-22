# 差分图片按切换规则自动换画面 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 角色差分按可换目标、自动换条件和停留轮数切画面；正式开播和角色测试由本平台判断后，用 Guhwoo SDK 切图。

**Architecture:** `configStore` 把差分 `targets` 规范成编号，并保存 `autoSwitchCooldown`。`faceSwitch.js` 根据当前画面、观众发言和本轮回复算出下一张图。`liveRoom` 在一轮回复结束后发送 `{ type: "image", image }`。管理页只在两张及以上差分时显示规则，新建差分默认勾选其他画面。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore`、`createLiveRoom`、管理页 TypeScript。

## Global Constraints

- 开场差分继续可自由选择。开场图作为 `character.image`，其余有图差分进入 `images`。不传 `start_image`。
- 只有一张差分时，不显示可换目标、条件和停留轮数。两张及以上时，开场差分和其他差分都显示这三项。
- 可换目标保存差分编号。芯片显示其他差分当前名称，选中状态按编号判断。
- 新建差分在编辑页默认勾选其他画面。保存时以提交的 `targets` 为准，服务端不把空 `targets` 改成全选。
- 旧数据里按名称保存的 `targets` 在打开或保存时改写成编号。对不上的名称丢弃。已保存的空 `targets` 保持为空。
- 条件最长 80 字。`maxRounds` 只能是 `不限`、`1`、`2`、`3`。`autoSwitchCooldown` 只能是 `1`、`2`、`3`、`5`，缺省 `2`。
- 切回开场发送 `character`。切到其他差分发送该差分编号。
- 一轮指一次观众发言，并且该轮角色回复已经结束。观众点名优先于自动切换。
- `voice_source: client` 时不传额外画面，也不自动切图。
- Tools 页、Tools 保存和 Tools 开播保持现状。
- 直播中临场「加入场景」仍要求 https 地址。
- 自动测试不连接真实 Guhwoo，也不开启真实直播。
- 未经用户明确要求，不创建 git commit。

---

## File structure

- `server/src/configStore.js`：规范化 `targets` 编号、条件长度、冷却轮数；提供本场差分规则。
- `server/src/faceSwitch.js`：纯函数，根据规则决定下一张画面，并维护停留和冷却。
- `server/src/liveRoom.js`：跟踪当前画面，在一轮回复结束后按规则切图。
- `server/src/index.js`：正式开播把当前角色差分规则交给直播间。Tools 开播不带差分规则。
- `client/admin.html`：冷却轮数控件。
- `client/src/admin.ts`：按张数显示规则，芯片改用编号，保存冷却轮数。
- `server/test/configStore.test.js`：编号改写、空目标、冷却、条件长度。
- `server/test/faceSwitch.test.js`：点名、自动切换、停留、冷却。
- `server/test/liveRoom.test.js`：回复结束后发送切图指令。
- `client/test/watchMarkup.test.js`：编辑页规则显示和冷却控件。

---

### Task 1: 保存差分编号目标和冷却轮数

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 现有 `assignFaceIds`、`ensureCharacterFace`、`normalizeFaces`、`profileOf`、`applyProfile`、`emptyProfile`、`roleTestConfig`
- Produces:
  - `rewriteFaceTargets(faces)`：把 `targets` 里的名称改成编号，去掉自身、空值和重复项，最多 19 个
  - 角色字段 `autoSwitchCooldown`：`1 | 2 | 3 | 5`
  - `store.liveFaceRules()`：`{ autoSwitch, autoSwitchCooldown, voiceSource, faces }`
  - `roleTestConfig(roleId)` 额外返回同样的 `faceRules`

- [ ] **Step 1: Write the failing tests**

在 `server/test/configStore.test.js` 末尾追加：

```js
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
    published: false,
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
```

把现有 `role faces keep every picture and a long switch condition` 的条件改成不超过 80 字：

```js
  const condition = '准备举杯'.repeat(20)
```

把现有保存 `targets: ['扑克牌']` 的用例改成不断言旧名称仍在，或改成先有对应名称的第二张差分。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test test/configStore.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL，`targets` 仍是名称，或 `autoSwitchCooldown` 为 `undefined`。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/configStore.js` 增加：

```js
export function rewriteFaceTargets(faces) {
  const list = Array.isArray(faces) ? faces : []
  const ids = new Set(list.map((face) => text(face?.id)).filter(Boolean))
  const names = new Map()
  for (const face of list) {
    const name = text(face?.name)
    if (name && !names.has(name)) names.set(name, text(face.id))
  }
  return list.map((face) => {
    const self = text(face?.id)
    const targets = []
    for (const raw of Array.isArray(face?.targets) ? face.targets : []) {
      const value = text(raw)
      const id = ids.has(value) ? value : names.get(value) || ''
      if (!id || id === self || targets.includes(id)) continue
      targets.push(id)
      if (targets.length >= 19) break
    }
    return { ...face, targets }
  })
}

function cooldownValue(value) {
  const number = Number(value)
  return [1, 2, 3, 5].includes(number) ? number : 2
}
```

`ensureCharacterFace` 在 `assignFaceIds` 之后调用 `rewriteFaceTargets`。

`normalizeFaces`：

```js
      const condition = text(item?.condition)
      const maxRounds = text(item?.maxRounds) || '不限'
      if (!name || codePoints(name) > 16 || codePoints(condition) > 80 || !['不限', '1', '2', '3'].includes(maxRounds)) throw new Error('faces')
```

先按提交内容收下 `targets`，等 `ensureCharacterFace` 分配编号后再改写。

`emptyProfile`、`profileOf`、`applyProfile` 增加：

```js
autoSwitchCooldown: 2
autoSwitchCooldown: cooldownValue(role?.autoSwitchCooldown)
autoSwitchCooldown: input?.autoSwitchCooldown === undefined ? cooldownValue(existing.autoSwitchCooldown) : cooldownValue(input.autoSwitchCooldown)
```

增加：

```js
    liveFaceRules() {
      const catalog = persistCharacterFaces(ensureCatalog())
      const role = catalog.roles.find((item) => item.id === catalog.activeId)
      if (!role) return { autoSwitch: true, autoSwitchCooldown: 2, voiceSource: 'platform', faces: [] }
      return {
        autoSwitch: role.autoSwitch !== false,
        autoSwitchCooldown: cooldownValue(role.autoSwitchCooldown),
        voiceSource: role.voiceSource || 'platform',
        faces: role.faces || [],
      }
    },
```

`roleTestConfig` 返回值增加 `faceRules: { autoSwitch, autoSwitchCooldown, voiceSource, faces }`，内容来自该角色，而不是当前在播角色。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/configStore.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 2: 按规则计算下一张画面

**Files:**
- Create: `server/src/faceSwitch.js`
- Test: `server/test/faceSwitch.test.js`

**Interfaces:**
- Consumes: 角色差分规则 `{ autoSwitch, autoSwitchCooldown, voiceSource, faces }`
- Produces:
  - `createFaceDirector(rules)`
  - `director.currentSdkId()`：开场为 `character`，否则为差分编号
  - `director.noteImage(sdkId)`
  - `director.finishRound({ viewerText, replyText })`：返回 `{ image }` 或 `null`

- [ ] **Step 1: Write the failing test**

创建 `server/test/faceSwitch.test.js`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import { createFaceDirector } from '../src/faceSwitch.js'

const rules = {
  autoSwitch: true,
  autoSwitchCooldown: 2,
  voiceSource: 'platform',
  faces: [
    { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
    { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '被惹急了、作势要走', maxRounds: '1' },
  ],
}

test('viewer naming a reachable face switches after the round', () => {
  const director = createFaceDirector(rules)
  assert.deepEqual(director.finishRound({ viewerText: '请站起来', replyText: '好' }), { image: 'face2' })
  director.noteImage('face2')
  assert.equal(director.currentSdkId(), 'face2')
})

test('condition does not switch when auto switch is off', () => {
  const director = createFaceDirector({ ...rules, autoSwitch: false })
  director.noteImage('face2')
  assert.equal(director.finishRound({ viewerText: '你怎么了', replyText: '我被惹急了' }), null)
})

test('auto switch respects stay rounds and cooldown', () => {
  const director = createFaceDirector(rules)
  assert.deepEqual(director.finishRound({ viewerText: '你太过分了', replyText: '我被惹急了' }), { image: 'face2' })
  director.noteImage('face2')
  assert.deepEqual(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), { image: 'character' })
  director.noteImage('character')
  assert.equal(director.finishRound({ viewerText: '你又怎么了', replyText: '我被惹急了' }), null)
})

test('client voice never switches faces', () => {
  const director = createFaceDirector({ ...rules, voiceSource: 'client' })
  assert.equal(director.finishRound({ viewerText: '请站起来', replyText: '好' }), null)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/faceSwitch.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL，`Cannot find module '../src/faceSwitch.js'`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/faceSwitch.js`：

```js
function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function phrases(condition) {
  const value = text(condition)
  if (!value) return []
  return [value, ...value.split(/[、，,。]/).map((item) => item.trim()).filter(Boolean)]
}

function hit(haystack, needles) {
  return needles.some((needle) => needle && haystack.includes(needle))
}

export function createFaceDirector(rules = {}) {
  const faces = Array.isArray(rules.faces) ? rules.faces : []
  const opening = faces.find((face) => face.opening === true) || faces[0] || null
  const byId = new Map(faces.map((face) => [face.id, face]))
  let currentId = opening?.id || ''
  let stayLeft = null
  let cooldownLeft = 0
  const enabled = rules.voiceSource !== 'client' && faces.length > 1

  function currentFace() {
    return byId.get(currentId) || opening
  }
  function sdkId(face) {
    if (!face || face.opening === true) return 'character'
    return face.id
  }
  function reachable(targetId) {
    return (currentFace()?.targets || []).includes(targetId)
  }

  return {
    currentSdkId() {
      return sdkId(currentFace())
    },
    noteImage(sdkIdValue) {
      if (sdkIdValue === 'character' || !sdkIdValue) {
        currentId = opening?.id || ''
        return
      }
      if (byId.has(sdkIdValue)) currentId = sdkIdValue
    },
    finishRound({ viewerText = '', replyText = '' } = {}) {
      if (!enabled) return null
      if (cooldownLeft > 0) cooldownLeft -= 1
      if (stayLeft != null) {
        stayLeft -= 1
        if (stayLeft <= 0) {
          stayLeft = null
          if (opening && reachable(opening.id) && currentId !== opening.id) return { image: 'character' }
        }
      }
      const spoken = text(viewerText)
      const reply = text(replyText)
      const named = faces.find((face) => face.id !== currentId && reachable(face.id) && spoken.includes(text(face.name)))
      if (named) {
        stayLeft = null
        return { image: sdkId(named) }
      }
      if (rules.autoSwitch === false || cooldownLeft > 0) return null
      const auto = faces.find((face) => face.id !== currentId && reachable(face.id) && hit(`${spoken}\n${reply}`, phrases(face.condition)))
      if (!auto) return null
      const rounds = text(auto.maxRounds)
      stayLeft = rounds === '不限' ? null : Number(rounds)
      cooldownLeft = [1, 2, 3, 5].includes(Number(rules.autoSwitchCooldown)) ? Number(rules.autoSwitchCooldown) : 2
      return { image: sdkId(auto) }
    },
  }
}
```

冷却从自动切换成功后的下一轮开始扣减。上面测试里，自动换到 `face2` 后，下一轮先把停留从 1 减到 0 并切回开场；再下一轮仍在冷却中，条件命中也不换。观众点名不受冷却限制。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/faceSwitch.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 3: 直播间在一轮回复结束后切图

**Files:**
- Modify: `server/src/liveRoom.js`
- Modify: `server/src/index.js`
- Modify: `server/src/configStore.js` 的 `prepareLiveScenes` 如需同时返回规则
- Test: `server/test/liveRoom.test.js`

**Interfaces:**
- Consumes: `createFaceDirector(rules)`、`store.liveFaceRules()`、`roleTestConfig().faceRules`
- Produces: 直播间 `start(config)` 读取 `config.faceRules`；Tools 开播不传 `faceRules`

- [ ] **Step 1: Write the failing test**

在 `server/test/liveRoom.test.js` 追加：

```js
test('named face switch is sent after the reply ends', async () => {
  const commands = []
  let listener
  const room = createLiveRoom({
    dialoguePolicy: 'reading',
    openSession: async () => ({
      sessionId: 'sess_face',
      ready: async () => {},
      userText: async () => {},
      command: (message) => commands.push(message),
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {},
    }),
  })
  await room.start({
    ...config,
    faceRules: {
      autoSwitch: true,
      autoSwitchCooldown: 2,
      voiceSource: 'platform',
      faces: [
        { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
        { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '', maxRounds: '不限' },
      ],
    },
  })
  await room.chat(player, '请站起来')
  listener({ type: 'speech.started', say: '我站起来了', start: 0, end: 1 })
  listener({ type: 'segment.ended', status: 'completed' })
  assert.deepEqual(commands, [{ type: 'image', image: 'face2' }])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/liveRoom.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL，`commands` 仍是 `[]`

- [ ] **Step 3: Write minimal implementation**

`liveRoom.js` 引入 `createFaceDirector`。`start` 成功后：

```js
          director = config.faceRules ? createFaceDirector(config.faceRules) : null
          pendingRound = null
```

`reset` 时清空 `director` 和 `pendingRound`。

`dialogue.deliver` 在 `handle.userText` 之后记录：

```js
      pendingRound = { viewerText: String(line.text || ''), replyText: '' }
```

订阅事件：

```js
            if (event.type === 'image.changed') director?.noteImage(event.image || 'character')
            if (event.type === 'speech.started' && pendingRound) pendingRound.replyText += event.say || ''
            if (event.type === 'segment.ended' && pendingRound && director && handle) {
              const next = director.finishRound(pendingRound)
              pendingRound = null
              if (next?.image && next.image !== director.currentSdkId()) {
                try {
                  handle.command({ type: 'image', image: next.image })
                } catch {
                  // 切图失败时保持当前画面
                }
              }
            }
```

`createLiveRoom` 增加 `faceRules = () => null`。official room 使用：

```js
  faceRules: () => (store.liveSource() === 'tools' ? null : store.liveFaceRules()),
```

`start` 成功后用 `faceRules()` 的返回值创建 director。roleTest 使用：

```js
  faceRules: () => roleTest.faceRules || null,
```

`http.js` 开始角色测试时设置 `roleTest.faceRules = config.faceRules`。Tools 开播不带差分规则。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/liveRoom.test.js test/faceSwitch.test.js test/configStore.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS

---

### Task 4: 角色编辑页对齐差分规则

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: 角色详情 `faces[].targets` 编号、`autoSwitchCooldown`
- Produces: 保存 `targets` 编号和 `autoSwitchCooldown`

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```js
test('face cards show switch rules only when there are two or more faces', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const editor = admin.slice(admin.indexOf('id="role-editor"'), admin.indexOf('id="panel-room"'))
  assert.match(editor, /id="role-auto-switch"/)
  assert.match(editor, /id="role-auto-cooldown"/)
  const render = script.slice(script.indexOf('function renderFaces'), script.indexOf('function readVideoSeconds'))
  assert.match(render, /editorFaces\.length > 1/)
  assert.match(render, /从这张能直接换到/)
  assert.match(render, /如：被惹急了、作势要走/)
  assert.match(render, /other\.id/)
  assert.match(script, /autoSwitchCooldown/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/watchMarkup.test.js`

Working directory: `D:\workspace\project\p20261217\client`

Expected: FAIL，页面还没有 `role-auto-cooldown`

- [ ] **Step 3: Write minimal implementation**

`client/admin.html` 在自动切换旁增加：

```html
                    <label class="role-check">冷却
                      <select id="role-auto-cooldown">
                        <option value="1">1</option>
                        <option value="2" selected>2</option>
                        <option value="3">3</option>
                        <option value="5">5</option>
                      </select>
                      轮
                    </label>
```

`admin.ts`：

- `renderFaces` 仅在 `editorFaces.length > 1` 时追加 jump、chips、condition、rounds。
- 芯片用 `other.id` 判断和写入 `face.targets`，显示 `other.name.trim()`。没有编号的其他卡片暂不显示。
- 条件占位改成 `如：被惹急了、作势要走`，`maxLength = 80`。
- 添加差分时，新卡片默认勾选当前所有已有编号：

```js
  const ids = editorFaces.map((face) => face.id).filter(Boolean)
  editorFaces.push({ id: '', name: `差分${editorFaces.length + 1}`, image: '', opening: false, targets: ids, condition: '', maxRounds: '不限' })
```

保存成功后调用 `openRole(editingRoleId)`，让服务端分配的新编号回到编辑页。已有卡片不会在保存时被服务端改成全选。

- 打开角色、快照和保存都读写 `autoSwitchCooldown`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/watchMarkup.test.js`

Working directory: `D:\workspace\project\p20261217\client`

Expected: PASS

---

### Task 5: 回归开播场景和全套测试

**Files:**
- Test: `server/test/liveHttp.test.js`
- Test: `server/test/guhwoo.test.js`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 1 到 Task 4 的保存、规则和切图
- Produces: 全套自动测试通过。Tools 行为不变。

- [ ] **Step 1: Confirm existing live scene tests still describe opening faces**

保留并运行现有断言：正式开播和角色测试的 `character.image` 来自开场差分，`images` 不含开场差分。

- [ ] **Step 2: Run the full automated suites**

Run:

```
node --test test/*.test.js
```

Working directory: `D:\workspace\project\p20261217\server`

Run:

```
node --test test/*.test.js
```

Working directory: `D:\workspace\project\p20261217\client`

Expected: PASS

- [ ] **Step 3: Check the role editor in the browser**

启动现有本地服务，打开管理页角色编辑：

- 一张差分时不显示换图规则。
- 加上第二张后，两张都显示可换目标、条件和停留轮数。
- 新建差分默认勾选其他画面。
- 冷却轮数可保存。
- Tools 页仍能保存和开播。

不连接真实 Guhwoo 做自动切图验收。若本地没有可用直播环境，以自动测试为准，并说明未做浏览器直播验证。
