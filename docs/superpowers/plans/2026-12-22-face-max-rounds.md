# 差分停留轮数改为可填写数字 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 「自动切换后最多停留几轮」改成可填写的正整数，默认留空表示不限，不设上限。

**Architecture:** `configStore` 把空值和「不限」存成「不限」，把正整数存成数字字符串。`faceSwitch` 在空值或「不限」时不计数，在正整数时按该数字停留。管理页用数字输入框代替原来的下拉。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore`、`createFaceDirector`、管理页 TypeScript。

## Global Constraints

- 去掉停留轮数下拉框。
- 用数字输入框填写停留轮数。默认留空。占位文字为「不限」。
- 已保存的「不限」显示为空。已保存的 `1`、`2`、`3` 显示原来的数字。
- 空字符串或「不限」都表示不限，保存后写成「不限」。
- 正整数保存为十进制数字字符串，例如 `"5"`、`"20"`。
- `0`、负数、小数、非数字拒绝，错误为 `faces`。
- 不设上限。超出 JavaScript 安全整数范围的值拒绝。
- 自动切换到 `maxRounds` 为「不限」或空的差分时，停留不计数。
- 自动切换到正整数轮数的差分时，按该数字停留。
- 手动点名切到某张差分时，仍不开始停留计数。
- 自动测试不连接真实 Guhwoo，也不开启真实直播。
- 未经用户明确要求，不创建 git commit。

---

## File structure

- `server/src/configStore.js`：校验并规范化 `maxRounds`。
- `server/src/faceSwitch.js`：空值和「不限」都不开始停留计数。
- `client/src/admin.ts`：停留轮数改成数字输入框。
- `server/test/configStore.test.js`：保存空值、正整数和非法值。
- `server/test/faceSwitch.test.js`：按 5 轮停留。
- `client/test/watchMarkup.test.js`：编辑页不再使用停留轮数下拉。

### Task 1: 保存任意正整数停留轮数

**Files:**
- Modify: `server/src/configStore.js`
- Test: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 现有 `normalizeFaces`、`saveRole`、`roleDetail`。
- Produces: `normalizeMaxRounds(value) -> string`。空值和「不限」返回 `'不限'`。正整数返回对应数字字符串。非法值抛出 `faces`。

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 末尾追加：

```javascript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`
Expected: FAIL，保存 `'5'` 或空值被现有 `['不限', '1', '2', '3']` 校验拒绝。

- [ ] **Step 3: Write minimal implementation**

在 `server/src/configStore.js` 增加：

```javascript
function normalizeMaxRounds(value) {
  const raw = text(value)
  if (!raw || raw === '不限') return '不限'
  if (!/^[1-9]\d*$/.test(raw)) throw new Error('faces')
  const number = Number(raw)
  if (!Number.isSafeInteger(number) || number < 1) throw new Error('faces')
  return String(number)
}
```

把 `normalizeFaces` 里的停留轮数校验换成：

```javascript
const maxRounds = normalizeMaxRounds(item?.maxRounds)
if (!name || codePoints(name) > 16 || codePoints(condition) > 80) throw new Error('faces')
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/configStore.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 2: 自动切换按填写的轮数停留

**Files:**
- Modify: `server/src/faceSwitch.js`
- Test: `server/test/faceSwitch.test.js`

**Interfaces:**
- Consumes: Task 1 保存后的 `maxRounds` 字符串。
- Produces: `createFaceDirector` 在 `maxRounds` 为空或「不限」时 `stayLeft` 为 `null`；为正整数时按该数字停留。

- [ ] **Step 1: Write the failing test**

在 `server/test/faceSwitch.test.js` 追加：

```javascript
test('auto switch stays for the saved round count', () => {
  const director = createFaceDirector({
    ...rules,
    faces: [
      { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
      { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '被惹急了、作势要走', maxRounds: '5' },
    ],
  })
  assert.deepEqual(director.finishRound({ viewerText: '你太过分了', replyText: '我被惹急了' }), { image: 'face2' })
  director.noteImage('face2')
  for (let round = 0; round < 4; round += 1) {
    assert.equal(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), null)
  }
  assert.deepEqual(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), { image: 'character' })
})

test('blank stay rounds do not count down', () => {
  const director = createFaceDirector({
    ...rules,
    faces: [
      { id: 'face1', name: '坐下', opening: true, targets: ['face2'], condition: '', maxRounds: '不限' },
      { id: 'face2', name: '站起来', opening: false, targets: ['face1'], condition: '被惹急了、作势要走', maxRounds: '' },
    ],
  })
  assert.deepEqual(director.finishRound({ viewerText: '你太过分了', replyText: '我被惹急了' }), { image: 'face2' })
  director.noteImage('face2')
  assert.equal(director.finishRound({ viewerText: '然后呢', replyText: '我还在生气' }), null)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/faceSwitch.test.js`
Expected: FAIL，空 `maxRounds` 会被 `Number('')` 当成 `0`，下一轮就切回角色图。`5` 轮用例在现有 `Number('5')` 下可能已经通过；以空值用例作为失败证据。

- [ ] **Step 3: Write minimal implementation**

把 `server/src/faceSwitch.js` 里设置停留轮数的两行换成：

```javascript
const rounds = text(auto.maxRounds)
stayLeft = !rounds || rounds === '不限' ? null : Number(rounds)
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/faceSwitch.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 3: 编辑页用数字输入停留轮数

**Files:**
- Modify: `client/src/admin.ts`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 1 读回的 `faces[].maxRounds`。
- Produces: 编辑页数字输入框。空值保存为 `'不限'`。

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('role editor lets stay rounds be typed as a number', () => {
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const render = script.slice(script.indexOf('function renderFaces'), script.indexOf('function readVideoSeconds'))
  assert.match(render, /自动切换后最多停留几轮/)
  assert.match(render, /rounds\.type = 'number'|rounds\.type=\"number\"/)
  assert.match(render, /placeholder = '不限'|placeholder = \"不限\"/)
  assert.equal(render.includes("['不限', '1', '2', '3']"), false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`
Expected: FAIL，`renderFaces` 仍创建停留轮数下拉。

- [ ] **Step 3: Write minimal implementation**

把 `client/src/admin.ts` 的停留轮数控件换成：

```javascript
const roundsLabel = document.createElement('label')
roundsLabel.textContent = '自动切换后最多停留几轮'
const rounds = document.createElement('input')
rounds.type = 'number'
rounds.min = '1'
rounds.step = '1'
rounds.placeholder = '不限'
rounds.value = face.maxRounds && face.maxRounds !== '不限' ? face.maxRounds : ''
rounds.addEventListener('input', () => { editorFaces[index].maxRounds = rounds.value.trim() || '不限' })
roundsLabel.append(rounds)
```

保存时继续提交 `editorFaces` 里的 `maxRounds`。空输入在输入事件里写成 `'不限'`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 4: 回归保存、切换和编辑页

**Files:**
- Modify: `server/test/configStore.test.js`
- Modify: `server/test/faceSwitch.test.js`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 1 到 Task 3 的保存、停留和输入框。
- Produces: 全套自动测试通过。

- [ ] **Step 1: Write the failing test**

先跑全套。若仍有只允许 `'不限' | '1' | '2' | '3'` 的断言，改成接受正整数。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: 若还有旧下拉或旧校验断言，测试失败。

- [ ] **Step 3: Write minimal implementation**

只改测试数据和断言，使它们符合已确认规格。不改自动切换条件、冷却和开场规则。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: PASS

再打开管理页角色编辑：确认停留轮数是数字输入框，默认空且占位为「不限」；填 `5` 后能保存；Tools 页不受影响。

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

## Spec coverage

- 去掉下拉、改成数字输入：Task 3
- 默认留空表示不限：Task 1、Task 3
- 正整数可保存且不设上限：Task 1
- 非法值拒绝：Task 1
- 自动切换按填写轮数停留：Task 2
- 空值不计数：Task 2
