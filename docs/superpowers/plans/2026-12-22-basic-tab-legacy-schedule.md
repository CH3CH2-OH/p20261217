# 基础页去掉旧自动开关播 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台基础页去掉旧自动开关播和开播时间安排表，保留 key 配置，并清空旧排期数据。

**Architecture:** 基础页只保留回放、返回、人数、录制和 Guhwoo key。`createConfigStore` 启动时把旧 `enabled`/`slots` 清掉。基础保存和直播间保存都写入空 `slots`。旧调度函数留给现有测试，页面不再提供入口。

**Tech Stack:** 现有管理页 HTML/TypeScript、`createConfigStore`、`node:test`。

## Global Constraints

- 去掉基础页旧控件，同时清空旧的自动开关播和日期安排。
- 保留 key 配置。
- 自动开播只看直播间排期和临时开播。
- 不改直播间排期、立即开播、临时开播的操作方式。
- 不删除服务端旧排期字段和旧调度函数。

---

### Task 1: 基础页标记和保存脚本

**Files:**
- Modify: `client/test/watchMarkup.test.js`
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/styles.css`

**Interfaces:**
- Consumes: 现有 `#basic` 表单、`saveSchedule`、`saveAccountKeys`
- Produces: 基础页不再渲染旧排期控件；保存基础设置时提交 `enabled: false`、`slots: []`

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 的 `basic settings hold official and test guhwoo keys` 之后加入：

```javascript
test('basic settings drop legacy auto schedule and keep guhwoo keys', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const basic = admin.slice(admin.indexOf('id="panel-basic"'), admin.indexOf('id="panel-tools"'))
  assert.equal(basic.includes('自动开关播'), false)
  assert.equal(basic.includes('开播时间安排表'), false)
  assert.equal(basic.includes('name="enabled"'), false)
  assert.equal(basic.includes('name="startTime"'), false)
  assert.equal(basic.includes('name="endTime"'), false)
  assert.equal(basic.includes('id="schedule-rows"'), false)
  assert.equal(basic.includes('id="add-slot"'), false)
  assert.equal(basic.includes('id="schedule-state"'), false)
  assert.match(basic, /name="officialApiKey"/)
  assert.match(basic, /name="testApiKey"/)
  assert.match(basic, /name="replayUrl"/)
  assert.match(basic, /name="exitUrl"/)
  assert.match(script, /enabled:\s*false/)
  assert.match(script, /slots:\s*\[\]/)
  assert.equal(script.includes('collectSlots'), false)
  assert.equal(script.includes('renderScheduleRows'), false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`
Expected: FAIL，基础页仍包含自动开关播

- [ ] **Step 3: Write minimal implementation**

`client/admin.html` 的 `#basic` 表单删掉自动开关播、开播时间、关播时间、安排表和 `#schedule-state`。

`client/src/admin.ts`：
- 删除 `scheduleState`、`showSchedule`、安排表渲染和收集函数。
- `load()` 不再填写 `enabled`/`startTime`/`endTime`，也不再渲染 slots。
- 保存基础设置时提交当前排期的 `startTime`/`endTime`，并写 `enabled: false`、`slots: []`。
- `schedulePayload` 改为 `slots: []`。

`client/src/styles.css` 删除 `.schedule-plan`、`.schedule-table`、`#add-slot`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

### Task 2: 启动时清空旧排期

**Files:**
- Modify: `server/test/configStore.test.js`
- Modify: `server/src/configStore.js`

**Interfaces:**
- Consumes: `createConfigStore({ dataDir, projectRoot })`、`schedule.json`
- Produces: 启动后 `loadSchedule().enabled === false` 且 `slots` 为空，其他排期字段保留

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 末尾加入：

```javascript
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`
Expected: FAIL，`enabled` 仍为 true 或 `slots` 仍有旧日期

- [ ] **Step 3: Write minimal implementation**

在 `createConfigStore` 返回前，如果 `schedule.json` 存在且 `enabled === true` 或 `slots` 非空，写回 `enabled: false`、`slots: []`，其余字段原样保留。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/configStore.test.js server/test/broadcastSchedule.test.js client/test/watchMarkup.test.js`
Expected: PASS

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: PASS
