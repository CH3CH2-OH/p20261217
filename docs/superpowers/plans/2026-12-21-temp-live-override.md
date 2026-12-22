# 临时开播、排期打断与 Tools 测试 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 正式开播只用角色卡；Tools 数字人只用于测试。两边插入临时场次时都要填开始/结束时间，盖住的排期只停这一次，并按冲突确认后打断当前直播。

**Architecture:** `configStore` 把 Tools 数字人配置存到 `data/toolsGuhwoo.json`，正式读取只合并账号密钥/收流和当前角色卡。`broadcastSchedule` 增加临时场次、停播标记和冲突计算。调度器在临时时段内开对应数字人，时段外走开未被停播的原排期。管理端直播间和 Tools 都走同一套临时开播接口。

**Tech Stack:** Node、`node:test`、现有 `createConfigStore`、`createBroadcastScheduler`、`admin.ts`。

## Global Constraints

- 临时开播必须同时设置开始时间和结束时间，不提供「一直播」。
- 开始时间和结束时间都包含日期和时刻，精确到分钟。开始时间可以是现在，也可以是之后。结束时间必须晚于开始时间。开始时间早于现在时，留在配置弹窗并提示。
- 时区使用直播间排期时区。临时场次可以跨过午夜。
- 临时时段与已启用排期重叠时，先提示排期冲突，并列出这次将停播的主播和原时段。确认后保存；取消则回到配置弹窗重新选时间。
- 已停用排期不参与冲突检查。
- 凡是被临时场次盖住的排期，这一次整档都不再按原排期时间播放，临时场次结束后也不恢复。盖住开始前，若该排期正在播，仍播到临时开始时间。
- 直播中也可以插入临时场次。若开始时间是现在，确认后立刻停掉当前主播并开临时主播。若开始时间在之后，当前排期继续播到该开始时间再切换。
- 同一时间只保留一场临时开播。再插入一场时，按同样规则打断当前这场。正式临时开播和 Tools 测试开播共用这一场临时名额。
- 手动停播只结束当前这场，不会让已被停播的那一档重新开播。临时时段内手动停播后，这场临时直播不再自动重开。
- 临时场次结束后，下一位没有被盖住的排期主播仍按原开始时间开播。
- 共用：API 密钥、收流主机、收流端口、推流密钥。
- Tools 单独保存数字人配置：主播名称、形象、外貌、声音、人设、大脑、画幅、时长、空闲动作、场景图、开场画面、额外推流等。
- 保存 Tools 不改任何角色卡。
- 正式开播、排期开播、直播间临时开播只使用所选或排期角色卡的数字人配置，加上共用密钥和收流。
- 非测试期间，观众页主播名来自当前正式角色，不来自 Tools。
- Tools 测试开播使用 Tools 数字人配置，加上共用密钥和收流。
- Tools 测试进行中，观众页主播名显示 Tools 里保存的主播名称；测试结束后回到正式角色名。
- 正式直播继续用角色卡差分做场景图；Tools 测试用 Tools 场景图和开场画面。
- 自动测试不连接真实 Guhwoo，也不开启真实付费直播。
- 用户没有要求时不要提交 git。

---

## File structure

- `server/src/configStore.js`：拆分 Tools 配置；正式/测试两套读取；保存临时场次和停播标记。
- `server/src/broadcastSchedule.js`：临时场次是否在播、冲突列表、跳过被标记排期、下次开播。
- `server/src/http.js`：预览冲突、保存临时开播、Tools 配置接口、观众页主播名。
- `server/src/index.js`：调度开播时按临时来源选择角色卡或 Tools 配置和场景。
- `server/test/configStore.test.js`：Tools 保存不改角色卡。
- `server/test/broadcastSchedule.test.js`：打断、跳过、下周仍开播、未来开始。
- `server/test/httpConfig.test.js`：Tools 配置接口与正式公开配置分离。
- `server/test/liveHttp.test.js`：临时开播接口。
- `client/src/api.js`：临时开播和 Tools 配置请求。
- `client/src/admin.ts`、`client/admin.html`：两步弹窗、冲突确认、直播中可开播。
- `client/test/watchMarkup.test.js`：页面包含配置直播字段。

### Task 1: Tools 数字人配置与角色卡拆开

**Files:**
- Modify: `server/src/configStore.js`
- Modify: `server/test/configStore.test.js`
- Modify: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: 现有 `saveGuhwoo(input)`、`loadGuhwoo()`、`saveRole()`、`activateRole()`
- Produces:
  - `store.loadToolsGuhwoo()`：账号密钥/收流 + Tools 数字人
  - `store.loadOfficialGuhwoo()`：账号密钥/收流 + 当前激活角色卡数字人；无激活角色时数字人为空
  - `store.loadGuhwoo()` 改为 `loadOfficialGuhwoo()` 的别名，避免正式开播继续读到 Tools 形象
  - `store.saveGuhwoo(input)` 只写账号共用字段和 `toolsGuhwoo.json`，不改 `roles.json`
  - `store.adminGuhwoo()` / `store.publicGuhwoo()` 继续表示正式公开配置
  - `store.adminToolsGuhwoo()` 返回 Tools 管理配置

- [ ] **Step 1: Write the failing test**

在 `server/test/configStore.test.js` 末尾追加：

```js
test('saving tools guhwoo does not change the active role or official live config', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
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
    published: true,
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
  assert.equal(store.loadToolsGuhwoo().hostName, 'ToolsHost2')
  assert.equal(store.loadToolsGuhwoo().image, 'https://example.com/tools2.png')
  assert.equal(store.loadToolsGuhwoo().apiKey, 'gw_live_secret')
  assert.equal(store.publicGuhwoo().hostName, '豆包')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/configStore.test.js`
Expected: FAIL，`loadOfficialGuhwoo` 或 `loadToolsGuhwoo` 不是函数，或保存 Tools 后角色名被改掉。

- [ ] **Step 3: Write minimal implementation**

在 `createConfigStore` 中：

1. 增加 `toolsFile = path.join(dataDir, 'toolsGuhwoo.json')`。
2. `loadAccount()` 仍读 `guhwoo.json`，但正式角色字段不再依赖它。
3. 若 `toolsGuhwoo.json` 不存在，把旧 `guhwoo.json` 里的数字人字段迁过去，避免已有 Tools 配置丢失。
4. `loadToolsGuhwoo()` 返回 `{ ...accountBasics, ...characterOf(tools) }`。
5. `loadOfficialGuhwoo()` 返回 `{ ...accountBasics, ...characterOf(activeRole || {}) }`。
6. `loadGuhwoo()` 改为调用 `loadOfficialGuhwoo()`。
7. `saveGuhwoo()` 校验规则保持不变，写入 `toolsGuhwoo.json` 和账号共用字段，删除“写回当前角色卡”的那段。
8. `saveRole()` 更新账号密钥/收流后，不要再把角色字段同步进 Tools 文件。
9. `adminGuhwoo()` 改为基于 `loadToolsGuhwoo()`，因为 Tools 页还走 `/api/admin/config`。
10. `publicGuhwoo()` 基于 `loadOfficialGuhwoo()`。
11. 现有测试里“`saveGuhwoo` 后 `loadGuhwoo().image` 变成 Tools 图”的断言，改成断言 `loadToolsGuhwoo()`；正式 `loadGuhwoo()` 只在激活角色后等于角色配置。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/configStore.test.js server/test/httpConfig.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 2: 临时场次冲突和停播标记

**Files:**
- Modify: `server/src/broadcastSchedule.js`
- Modify: `server/test/broadcastSchedule.test.js`

**Interfaces:**
- Consumes: `normalizePlans`、`zonedParts`、`coverRanges`、`currentPlan`
- Produces:
  - `parseDateTime(value)`：接受 `YYYY-MM-DDTHH:mm`，返回 `{ date, minutes }`，非法则 `null`
  - `overrideConflicts(plans, startAt, endAt, timezone, names)`：返回将被停播的 `{ planId, roleId, name, date, startTime, endTime, label }[]`
  - `occurrenceSkipped(skipMarks, planId, date)` 
  - `currentPlan(schedule, now)`：跳过 `schedule.skipMarks` 中对应当天的排期
  - `activeOverride(schedule, now)`：当前时间落在临时场次内则返回该场次，否则 `null`
  - `nextBroadcastStart(schedule, now)`：考虑未开始的临时场次和未停播排期

- [ ] **Step 1: Write the failing test**

在 `server/test/broadcastSchedule.test.js` 追加：

```js
test('a temporary slot lists overlapped plans and skips only that date', () => {
  const plans = normalizePlans([
    { id: 'hosta', kind: 'weekly', roleId: 'rolea', weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true },
    { id: 'hostb', kind: 'weekly', roleId: 'roleb', weekdays: [1], startTime: '10:00', endTime: '12:00', enabled: true },
  ])
  const names = { rolea: '主播A', roleb: '主播B' }
  const conflicts = overrideConflicts(plans, '2026-12-21T09:00', '2026-12-21T10:00', 'Asia/Shanghai', names)
  assert.deepEqual(conflicts.map((item) => item.planId), ['hosta'])
  const later = overrideConflicts(plans, '2026-12-21T09:00', '2026-12-21T11:00', 'Asia/Shanghai', names)
  assert.deepEqual(later.map((item) => item.planId), ['hosta', 'hostb'])
  const schedule = {
    plans,
    timezone: 'Asia/Shanghai',
    skipMarks: [{ planId: 'hosta', date: '2026-12-21' }],
  }
  assert.equal(currentPlan(schedule, new Date('2026-12-21T01:30:00Z')), null)
  assert.equal(currentPlan(schedule, new Date('2026-12-28T01:30:00Z'))?.id, 'hosta')
})
```

`2026-12-21` 是周一。`01:30Z` 是上海 `09:30`。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/broadcastSchedule.test.js`
Expected: FAIL，`overrideConflicts` 未导出。

- [ ] **Step 3: Write minimal implementation**

在 `broadcastSchedule.js` 导出上述函数。冲突规则：

- 只检查 `enabled !== false` 的排期。
- 把临时起止按排期时区展开到覆盖到的每个日期。
- 某排期在该日的 `coverRanges` 与临时区间有交集，就记一条冲突，日期用该排期当天发生日。
- `currentPlan` 在 `planCovers` 之外再排除 `skipMarks`。
- 跨午夜临时场次按绝对时间比较，不要只比当天时钟。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/broadcastSchedule.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 3: 保存临时场次并让调度器执行

**Files:**
- Modify: `server/src/configStore.js`
- Modify: `server/src/broadcastSchedule.js`
- Modify: `server/src/index.js`
- Modify: `server/test/broadcastSchedule.test.js`
- Modify: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: Task 1 的 `loadOfficialGuhwoo` / `loadToolsGuhwoo`，Task 2 的冲突与 `activeOverride`
- Produces:
  - `store.saveTempLive({ source, roleId, startAt, endAt, confirmConflicts })`
  - `source` 为 `'role'` 或 `'tools'`
  - 有冲突且 `confirmConflicts !== true` 时抛错，`error.status = 409`，`error.conflicts = [...]`，`error.message = '排期冲突'`
  - 保存成功后 `loadSchedule()` 含 `tempLive` 与 `skipMarks`
  - `scheduleAction`：临时进行中且房间空闲、且这场临时未被手动停播 → `start`；临时结束且不在未停播排期内 → `stop`；临时未开始时仍按原排期
  - `index.js` 的 scheduler `start`：若 `activeOverride` 存在，按 `source` 选择配置；`role` 时 `activateRole(roleId)`；`tools` 时不改 `activeId`

- [ ] **Step 1: Write the failing tests**

`configStore.test.js`：

```js
test('saving a temporary live marks overlapped plans for that date only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T01:00:00Z'),
  })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleA = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleA, { hostName: '主播A', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', published: true, active: true })
  const roleC = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleC, { hostName: '主播C', image: 'https://example.com/c.png', description: '外貌', voice: '声音', persona: '人设', published: true })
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
})
```

`broadcastSchedule.test.js`：

```js
test('scheduler starts a due override and does not restart a skipped plan', () => {
  const override = { source: 'role', roleId: 'rolec', startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }
  const schedule = {
    plans: normalizePlans([{ id: 'hosta', kind: 'weekly', roleId: 'rolea', weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true }]),
    timezone: 'Asia/Shanghai',
    tempLive: override,
    skipMarks: [{ planId: 'hosta', date: '2026-12-21' }],
  }
  const during = new Date('2026-12-21T01:30:00Z')
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: during }), 'start')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: during }), 'none')
  const after = new Date('2026-12-21T02:00:00Z')
  assert.equal(scheduleAction({ ...schedule, status: 'live', now: after }), 'stop')
  assert.equal(scheduleAction({ ...schedule, status: 'idle', now: after }), 'none')
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/configStore.test.js server/test/broadcastSchedule.test.js`
Expected: FAIL，`saveTempLive` 不存在，或 `scheduleAction` 仍按旧排期启动。

- [ ] **Step 3: Write minimal implementation**

`saveTempLive`：

- 校验 `startAt`/`endAt` 格式、结束晚于开始、开始不早于当前分钟。
- `source === 'role'` 时角色必须已发布。
- `source === 'tools'` 时 Tools 配置必须能开播。
- 计算冲突；未确认则 409。
- 写入 `tempLive`，并把冲突项追加进 `skipMarks`。新临时场次替换旧临时场次。
- 开始时间早于现在：`'开始时间不能早于现在'`。
- 结束不晚于开始：`'结束时间须晚于开始'`。

`scheduleAction` 在现有 plans 分支最前处理临时场次：

- `activeOverride` 且 idle 且 `tempLive.stopped !== true` → `start`
- `activeOverride` 且 live → `none`
- 临时已结束或未开始：回到跳过标记后的原排期逻辑
- 手动停播时把 `tempLive.stopped = true`

`index.js` scheduler `start`：

```js
const schedule = store.loadSchedule()
const override = activeOverride(schedule, new Date())
if (override?.source === 'tools') return room.start(store.loadToolsGuhwoo())
if (override?.source === 'role' && !store.activateRole(override.roleId)) throw new Error('请选择已发布角色')
const plan = currentPlan(schedule, new Date())
if (!override && plan?.roleId && !store.activateRole(plan.roleId)) throw new Error('请选择已发布角色')
return room.start(store.loadOfficialGuhwoo())
```

`openSession`：

- Tools 测试：使用 `store.loadToolsGuhwoo()` 的 `scenes` 和 `startImage`，不要调用 `prepareLiveScenes()`。
- 正式：继续 `prepareLiveScenes()`。
- 用 `store.liveSource()` 判断当前是 tools 还是 official。`liveSource()` 在临时进行中返回 `tempLive.source`，否则 `'role'`。

`hostName`：`liveSource() === 'tools' ? store.loadToolsGuhwoo().hostName : store.publicGuhwoo().hostName`

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/configStore.test.js server/test/broadcastSchedule.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 4: 临时开播 HTTP 接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/test/liveHttp.test.js`
- Modify: `client/src/api.js`

**Interfaces:**
- Consumes: `store.saveTempLive`、`overrideConflicts`、`activeOverride`
- Produces:
  - `POST /api/admin/temp-live/preview` body `{ source, roleId, startAt, endAt }` → `{ conflicts }`
  - `POST /api/admin/temp-live` body `{ source, roleId, startAt, endAt, confirmConflicts }`
  - 保存成功后：若开始时间已到且房间在播，先 `room.stop()` 再按来源 `room.start(...)`；若开始时间已到且空闲，立即 start；若开始在未来，只保存
  - `GET /api/live` 的 `hostName` / `nextStart` 使用临时场次或正式角色
  - `client.previewTempLive` / `client.saveTempLive`

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 追加。沿用现有 `start()`，但 store 需能 `saveTempLive`。若现有 `start()` 的 room 是假会话，这个测试可以自己建 store/app：

```js
test('temporary live preview reports conflicts and start can interrupt', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const store = createConfigStore({
    dataDir: path.join(root, 'data'),
    projectRoot: root,
    now: () => new Date('2026-12-21T01:00:00Z'),
  })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleA = store.listRoles().roles[0].id
  store.saveRole(roleA, { hostName: '主播A', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', published: true, active: true })
  store.saveSchedule({
    enabled: false, startTime: '09:00', endTime: '22:00', timezone: 'Asia/Shanghai',
    plans: [{ id: 'hosta', kind: 'weekly', roleId: roleA, weekdays: [1], startTime: '08:00', endTime: '10:00', enabled: true }],
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({ store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [] })
  const base = await listen(server)
  const preview = await fetch(base + '/api/admin/temp-live/preview', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ source: 'tools', startAt: '2026-12-21T09:00', endAt: '2026-12-21T10:00' }),
  })
  assert.equal(preview.status, 200)
  assert.equal((await preview.json()).conflicts[0].planId, 'hosta')
})
```

`createConfigStore` 增加可选 `now = () => new Date()`。`2026-12-21T01:00:00Z` 是上海周一 09:00。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveHttp.test.js`
Expected: FAIL，404。

- [ ] **Step 3: Write minimal implementation**

- `http.js` 增加上述两个 POST。
- 409 时返回 `{ error: '排期冲突', conflicts }`。
- `presentLive`：若 Tools 测试进行中，`hostName` 用 Tools 名；`nextStart` 用更新后的 `nextBroadcastStart`。
- `index.js` 把 `now` 传给 store，或让 HTTP 层调用 `saveTempLive` 后根据房间状态停/开。
- 直播中插入且开始时间是现在：允许，不再走“已有直播时不能更换开播角色”。
- `api.js` 增加 `previewTempLive`、`saveTempLive`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveHttp.test.js server/test/httpConfig.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 5: 管理端两步开播和 Tools 测试开播

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `previewTempLive`、`saveTempLive`
- Produces: 直播间立即开播两步弹窗；Tools 开播同样填起止时间；冲突确认框

- [ ] **Step 1: Write the failing markup test**

```js
test('room and tools start ask for a temporary live window', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(admin, /配置直播/)
  assert.match(script, /previewTempLive/)
  assert.match(script, /saveTempLive/)
  assert.match(script, /startAt/)
  assert.match(script, /endAt/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`
Expected: FAIL

- [ ] **Step 3: Write minimal implementation**

`openStartDialog()`：

1. 第一步仍选角色。直播中不再禁用「立即开播」。
2. 选完后把 `roomDialogMode` 设为 `configure`，标题「配置直播」，字段 `startAt`、`endAt`，`datetime-local`。
3. 提交时先 `previewTempLive({ source: 'role', roleId, startAt, endAt })`。
4. 无冲突则 `saveTempLive({ ..., confirmConflicts: true })`。
5. 有冲突则展示主播名和原时段，确认后再保存；取消回到配置步。

Tools `#start`：

- 不再直接 `startLive()`。
- 打开同样的配置直播弹窗，`source: 'tools'`。
- 保存 Tools 表单仍调用现有 `saveGuhwoo`，成功后角色卡列表不变。

`paintRoomLive()`：直播中显示临时主播名；`roomStart.disabled` 仅在 `starting/closing` 时为 true。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

- [ ] **Step 5: Commit**

跳过，除非用户明确要求提交。

### Task 6: 全量回归

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

- [ ] **Step 1: Run the full suite**

Run: `node --test server/test/*.test.js client/test/*.test.js`
Expected: 全部 PASS

- [ ] **Step 2: Browser check without starting a paid Guhwoo live**

- 打开 `http://localhost:5173/admin.html`
- Tools 保存一份不同的主播名，确认角色卡名称不变
- 直播间点立即开播，确认先选角色再出现开始/结束时间
- 不真正开付费直播；若当前未配置完整密钥，保存冲突预览即可

- [ ] **Step 3: Commit**

跳过，除非用户明确要求提交。
