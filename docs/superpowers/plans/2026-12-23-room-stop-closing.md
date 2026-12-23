# 直播间立即停播先进入关播中 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 确认立即停播后，按钮先变成「关播中」，观众立刻回到关播页；Guhwoo 关闭成功后，按钮才变成「立即开播」。

**Architecture:** `createLiveRoom.stop()` 先把房间标成 `closing` 并通知观众，再关闭 Guhwoo。关闭失败时保持 `closing`，按 1 秒、2 秒、4 秒重试，之后每 4 秒再试，成功后才回到 `idle`。主动停播期间忽略 `session.closed`，避免提前变成未开播。开播快照在 `closing` 时删除，`/api/admin/live` 返回真实的 `closing`。直播间设置按钮在停播请求返回前就显示「关播中」。

**Tech Stack:** 现有 Node 直播服务、管理页 TypeScript、观众页 TypeScript、`node:test`。

## Global Constraints

- 正式直播包括直播间设置里的立即开播、排期自动开播和临时开播。
- 确认立即停播后，按钮马上变成「关播中」，并且不可点击。
- 同一时刻观众页立刻回到关播页，不再播放直播画面。
- 关播中不能再开播。排期和临时开播都要等这场关播完成。
- 后台关闭 Guhwoo 会话。关闭失败时保持「关播中」，并自动重试，直到关闭成功。失败后按 1 秒、2 秒、4 秒间隔重试，之后每 4 秒再试一次。
- Guhwoo 关闭成功后，房间回到未开播，按钮变成「立即开播」。
- 刷新页面或换一个后台打开时，只要还在关 Guhwoo，仍显示「关播中」。
- 关播过程中，直播间设置顶部标题显示「● 正在结束」。
- 这次改正式直播的停播展示和关播完成条件。角色测试房间使用同一套「等 Guhwoo 关闭成功才算停完」的条件，Tools 测试页的按钮文案不改。
- 用户未要求时不提交 git。

---

### Task 1: 房间停播保持 closing 并重试关闭 Guhwoo

**Files:**
- Modify: `server/src/liveRoom.js`
- Modify: `server/test/liveRoom.test.js`

**Interfaces:**
- Consumes: 现有 `createLiveRoom({ openSession, schedule, onSessionReleased })`
- Produces: `createLiveRoom({ ..., wait })`；`stop()` 在 Guhwoo 关闭成功前保持 `status: 'closing'`，成功后返回 `{ status: 'idle' }`；`closing` 期间 `start()` 仍返回 409「已有一场直播」

- [ ] **Step 1: Write the failing tests**

在 `server/test/liveRoom.test.js` 末尾追加：

```javascript
test('stop marks closing before Guhwoo close finishes', async () => {
  const gate = deferred()
  const events = []
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_close',
      ready: async () => {},
      subscribe: () => () => {},
      close: () => gate.promise,
    }),
  })
  room.subscribe((event) => events.push(event))
  await room.start(config)
  const stopping = room.stop()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  assert.equal(events.some((event) => event.type === 'live.state' && event.status === 'closing'), true)
  await assert.rejects(room.start(config), (error) => error.status === 409)
  gate.resolve()
  await stopping
  assert.equal(room.getState().status, 'idle')
})

test('failed Guhwoo close stays closing and retries until success', async () => {
  let closes = 0
  const waits = []
  const released = []
  let releaseRetry
  const room = createLiveRoom({
    wait: (ms) => {
      waits.push(ms)
      return new Promise((resolve) => { releaseRetry = resolve })
    },
    onSessionReleased: (id) => released.push(id),
    openSession: async () => ({
      sessionId: 'sess_retry',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {
        closes += 1
        if (closes < 3) throw new Error('close failed')
      },
    }),
  })
  await room.start(config)
  const stopping = room.stop()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  assert.deepEqual(released, [])
  releaseRetry()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  releaseRetry()
  await stopping
  assert.equal(closes, 3)
  assert.deepEqual(waits, [1000, 2000])
  assert.deepEqual(released, ['sess_retry'])
  assert.equal(room.getState().status, 'idle')
})

test('session.closed during stop does not return to idle before Guhwoo close finishes', async () => {
  const gate = deferred()
  let listener = () => {}
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_event',
      ready: async () => {},
      subscribe: (fn) => { listener = fn; return () => {} },
      close: async () => {
        listener({ type: 'session.closed', reason: 'closed' })
        await gate.promise
      },
    }),
  })
  await room.start(config)
  const stopping = room.stop()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(room.getState().status, 'closing')
  gate.resolve()
  await stopping
  assert.equal(room.getState().status, 'idle')
})

test('a second stop waits for the closing already in progress', async () => {
  const gate = deferred()
  let closes = 0
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_twice',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {
        closes += 1
        await gate.promise
      },
    }),
  })
  await room.start(config)
  const first = room.stop()
  await Promise.resolve()
  const second = room.stop()
  gate.resolve()
  await Promise.all([first, second])
  assert.equal(closes, 1)
  assert.equal(room.getState().status, 'idle')
})
```

同时把现有测试 `stopping releases the session id and a failed close keeps it` 改成：第一次关闭失败时会话编号仍保留，重试成功后才释放。把该测试整段替换为：

```javascript
test('stopping releases the session id and a failed close keeps it', async () => {
  const released = []
  let closes = 0
  const kept = createLiveRoom({
    wait: async () => {},
    onSessionReleased: (id) => released.push(id),
    openSession: async () => ({
      sessionId: 'sess_keep',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {
        closes += 1
        if (closes === 1) throw new Error('close failed')
      },
    }),
  })
  await kept.start(config)
  const stopping = kept.stop()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(kept.getState().status, 'closing')
  assert.deepEqual(released, [])
  await stopping
  assert.deepEqual(released, ['sess_keep'])

  const freed = createLiveRoom({
    onSessionReleased: (id) => released.push(id),
    openSession: async () => ({
      sessionId: 'sess_done',
      ready: async () => {},
      subscribe: () => () => {},
      close: async () => {},
    }),
  })
  await freed.start(config)
  await freed.stop()
  assert.deepEqual(released, ['sess_keep', 'sess_done'])
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/liveRoom.test.js`
Expected: FAIL，`stop marks closing before Guhwoo close finishes` 在 close 未完成时等不到 `closing`，或失败关闭仍把房间标成 `idle` 并抛出「关闭失败」。

- [ ] **Step 3: Write minimal implementation**

修改 `server/src/liveRoom.js`：

1. `createLiveRoom` 参数增加 `wait = (ms) => new Promise((resolve) => schedule(resolve, ms))`。
2. 增加 `let stopping = null` 和：

```javascript
const closeRetryDelays = [1000, 2000, 4000]
async function closeUntilReleased() {
  let attempt = 0
  while (true) {
    try {
      await handle.close()
      return
    } catch {
      const delay = closeRetryDelays[Math.min(attempt, closeRetryDelays.length - 1)]
      attempt += 1
      await wait(delay)
    }
  }
}
```

3. `session.closed` 处理改成：

```javascript
} else if (event.type === 'session.closed') {
  const reason = event.reason
  if (status !== 'closing') reset(true)
  emit({ type: 'session.closed', reason })
}
```

4. `stop()` 替换为：

```javascript
async stop() {
  if (starting) await starting.catch(() => {})
  if (stopping) return stopping
  if (status === 'idle') throw httpError(409, '当前没有直播')
  status = 'closing'
  emitState()
  stopping = (async () => {
    await closeUntilReleased()
    reset(true)
    return { status: 'idle' }
  })().finally(() => {
    stopping = null
  })
  return stopping
},
```

`closeUntilReleased` 必须放在 `handle` 仍可用的位置。失败时不要调用 `reset(false)`，也不要抛出「直播已在本地结束，但 Guhwoo 会话关闭失败」。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveRoom.test.js`
Expected: PASS

---

### Task 2: 关播中删除开播快照并返回真实 closing

**Files:**
- Modify: `server/src/index.js:150-163`
- Modify: `server/src/http.js:493-507`
- Modify: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: Task 1 的 `closing` 状态；现有 `createLiveStatus().clear()`、`/api/admin/live`
- Produces: 房间 `closing` 时 `data/liveStatus.json` 被删除；`GET /api/admin/live` 返回 `status: 'closing'`

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 的 `official live writes a status snapshot that another admin read can see, then deletes it` 之后追加：

```javascript
test('closing official live clears the snapshot and admin live reports closing', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'))
  const dataDir = path.join(root, 'data')
  const store = createConfigStore({
    dataDir,
    projectRoot: root,
    now: () => new Date('2026-12-21T05:43:00Z'),
  })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles[0].id
  store.saveRole(roleId, { hostName: '正式主播', image: 'https://example.com/role.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true })
  const liveStatus = createLiveStatus({ dataDir })
  let finishClose
  const room = createLiveRoom({
    openSession: async (config) => {
      config.onProgress?.('正在创建会话')
      config.onEvent?.({ type: 'session.ready' })
      return {
        sessionId: 'sess',
        ready: async () => {},
        userText: async () => {},
        subscribe: () => () => {},
        close: () => new Promise((resolve) => { finishClose = resolve }),
      }
    },
  })
  room.subscribe((event) => {
    if (event.type !== 'live.state' || store.liveSource() === 'tools') return
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({
        status: event.status,
        hostName: '正式主播',
        stage: event.stage || '',
        stages: event.stages || [],
      })
      return
    }
    if (event.status === 'closing' || event.status === 'idle') liveStatus.clear()
  })
  const server = createApp({
    store, adminToken: '', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [], liveStatus, adminUsers: adminUsersFor(root),
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  try {
    const started = await fetch(base + '/api/admin/temp-live', {
      method: 'POST',
      headers,
      body: JSON.stringify({ source: 'role', roleId, startAt: '2026-12-21T13:43', endAt: '2026-12-21T14:43' }),
    })
    assert.equal(started.status, 200)
    const stopping = fetch(base + '/api/live', { method: 'DELETE', headers })
    await Promise.resolve()
    await Promise.resolve()
    const closing = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
    assert.equal(closing.status, 'closing')
    assert.equal(fs.existsSync(path.join(dataDir, 'liveStatus.json')), false)
    const watch = await fetch(base + '/api/live').then((response) => response.json())
    assert.equal(watch.status, 'closing')
    finishClose()
    assert.equal((await stopping).status, 200)
    const idle = await fetch(base + '/api/admin/live', { headers }).then((response) => response.json())
    assert.equal(idle.status, 'idle')
  } finally {
    server.close()
  }
})
```

同时把该文件里已有快照测试的：

```javascript
    if (event.status === 'idle') liveStatus.clear()
```

改成：

```javascript
    if (event.status === 'closing' || event.status === 'idle') liveStatus.clear()
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveHttp.test.js`
Expected: FAIL，关播过程中 `/api/admin/live` 仍返回快照里的 `live`，或 `liveStatus.json` 还在。

- [ ] **Step 3: Write minimal implementation**

`server/src/index.js` 里正式房间订阅改成：

```javascript
    if (event.status === 'starting' || event.status === 'live') {
      liveStatus.save({
        status: event.status,
        hostName: store.publicGuhwoo().hostName || '',
        stage: event.stage || '',
        stages: event.stages || [],
      })
    } else if (event.status === 'closing' || event.status === 'idle') {
      liveStatus.clear()
    }
```

`server/src/http.js` 的 `/api/admin/live` 改成：快照只在房间仍是 `starting` 或 `live` 时覆盖状态。

```javascript
        const snapshot = source === 'role' ? liveStatus?.read?.() : null
        if (snapshot && (state.status === 'starting' || state.status === 'live')) {
          return send(res, 200, {
            ...state,
            status: snapshot.status,
            hostName: snapshot.hostName,
            stage: snapshot.stage,
            stages: snapshot.stages,
            source,
          })
        }
        return send(res, 200, { ...state, source })
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveHttp.test.js server/test/liveStatus.test.js`
Expected: PASS

---

### Task 3: 直播间设置按钮显示关播中

**Files:**
- Modify: `client/src/admin.ts:1916-1934`
- Modify: `client/src/admin.ts:2354-2356`
- Modify: `client/src/admin.ts:2430-2450`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 2 返回的 `status: 'closing'`
- Produces: `#room-start` 在确认停播后立即显示「关播中」；`closing` 期间按钮不可用；成功后显示「立即开播」

- [ ] **Step 1: Write the failing test**

把 `client/test/watchMarkup.test.js` 里的 `room live uses one button that toggles between start and stop` 扩展为：

```javascript
test('room live uses one button that toggles between start and stop', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const room = admin.slice(admin.indexOf('id="panel-room"'), admin.indexOf('id="panel-basic"'))
  const paint = script.slice(script.indexOf('function paintRoomLive'), script.indexOf('function renderRoomPlans'))
  const stop = script.slice(script.indexOf("if (roomDialogMode === 'stop')"), script.indexOf("if (roomDialogMode === 'stop')") + 900)
  assert.match(room, /id="room-start"/)
  assert.equal(room.includes('id="room-stop"'), false)
  assert.match(room, />立即开播</)
  assert.equal(room.includes('立即停播'), false)
  assert.match(paint, /立即停播/)
  assert.match(paint, /立即开播/)
  assert.match(paint, /关播中/)
  assert.match(paint, /正在结束/)
  assert.match(script, /roomStart\.textContent/)
  assert.match(script, /openStopDialog\(\)/)
  assert.match(script, /openStartDialog\(\)/)
  assert.match(stop, /关播中|roomActionPending = 'stop'/)
  assert.match(stop, /paintRoomLive\(\)/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`
Expected: FAIL，`paintRoomLive` 还没有「关播中」。

- [ ] **Step 3: Write minimal implementation**

`paintRoomLive` 改成：

```javascript
function paintRoomLive() {
  const schedule = roomSchedule
  const plan = schedule?.currentPlan
  const active = roomRoles.find((role) => role.active)
  const temp = schedule?.tempLive
  const tempName = temp?.source === 'role' && temp.roleId ? roleName(temp.roleId) : ''
  const name = officialLive() ? (liveHostName || tempName || (plan ? roleName(plan.roleId) : (active?.name || ''))) : (plan ? roleName(plan.roleId) : (active?.name || ''))
  const onAir = officialLive()
  const officialClosing = (roomLiveStatus === 'closing' && roomLiveSource !== 'tools') || roomActionPending === 'stop'
  const showStop = onAir || roomActionPending === 'start'
  roomLive.classList.toggle('is-live', onAir)
  roomStart.textContent = officialClosing ? '关播中' : (showStop ? '立即停播' : '立即开播')
  roomStart.disabled = officialClosing || (roomLiveStatus === 'starting' && roomLiveSource === 'tools')
  if (roomActionPending === 'start') roomLiveTitle.textContent = '● 正在开播'
  else if (officialClosing) roomLiveTitle.textContent = '● 正在结束'
  else if (onAir && roomLiveStatus === 'live') roomLiveTitle.textContent = `● 直播中${name ? ` · ${name}` : ''}`
  else if (onAir) roomLiveTitle.textContent = `● 正在开播${name ? ` · ${name}` : ''}`
  else roomLiveTitle.textContent = '● 未开播'
```

按钮点击改成关播中直接返回：

```javascript
roomStart.addEventListener('click', () => {
  if (roomLiveStatus === 'closing' || roomActionPending === 'stop') return
  if (officialLive() || roomActionPending === 'start') openStopDialog()
  else openStartDialog()
})
```

确认停播后先改按钮，再请求停播：

```javascript
    if (roomDialogMode === 'stop') {
      if (!officialLive() && roomActionPending !== 'start') throw new Error('当前没有正式直播')
      roomDialogConfirm.disabled = true
      roomDialogConfirm.textContent = '正在停播'
      roomActionPending = 'stop'
      closeRoomDialog()
      paintRoomLive()
      showNote('正在停播')
      try {
        await saveRoom({ pauseCurrent: true, manualHold: false })
        await client().stopLive()
        stopRoomLiveStagePoll()
        hideRoomLiveProgress()
        roomLiveStages = []
        roomLiveStage = ''
        await refreshLive()
        showNote('已停播，本时段暂停自动开播')
      } finally {
        roomActionPending = ''
        paintRoomLive()
      }
    }
```

`refreshLive` 继续每 3 秒执行。停播请求尚未返回时，`roomActionPending === 'stop'` 保持「关播中」。请求返回后如果房间仍是 `closing`，继续显示「关播中」。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

---

### Task 4: 观众页在 closing 时回到关播页

**Files:**
- Modify: `client/src/watch.ts:1209`、`client/src/watch.ts:1432-1453`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `/api/live` 和 websocket `live.state` 里的 `status: 'closing'`
- Produces: 观众页把 `closing` 视为未在播，显示关播页

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('watch page returns to the lobby as soon as the room is closing', () => {
  const script = fs.readFileSync(new URL('../src/watch.ts', import.meta.url), 'utf8')
  const lobby = script.slice(script.indexOf('function showLobby'), script.indexOf('let lobbyRequest'))
  const liveState = script.slice(script.indexOf("if (event.type === 'live.state')"), script.indexOf("if (event.type === 'live.state')") + 900)
  assert.match(lobby, /body\.status === 'live' \|\| body\.status === 'starting'/)
  assert.equal(lobby.includes("body.status === 'closing'"), false)
  assert.match(liveState, /event\.status === 'live' \|\| event\.status === 'starting'/)
  assert.match(liveState, /refreshLobby/)
})
```

当前实现已经把非 `live`/`starting` 当成关播页。这条测试用于锁住该行为，避免以后把 `closing` 重新算作在播。如果 Step 2 已经通过，直接进入 Step 4，不必改观众页。

- [ ] **Step 2: Run test to verify current behavior**

Run: `node --test client/test/watchMarkup.test.js`
Expected: 如果观众页已经把 `closing` 当成关播页，PASS。如果有人把 `closing` 算进在播，FAIL。

- [ ] **Step 3: Write minimal implementation only if the test failed**

`showLobby` 保持：

```javascript
  const onAir = body.status === 'live' || body.status === 'starting'
```

`live.state` 处理保持：

```javascript
    const onAir = event.status === 'live' || event.status === 'starting'
    const wasOnAir = roomStatus === 'live' || roomStatus === 'starting'
```

并继续调用 `refreshLobby()`。不要把 `closing` 加进 `onAir`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/watchMarkup.test.js`
Expected: PASS

---

### Task 5: 全量验证

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

**Interfaces:**
- Consumes: Task 1 到 Task 4 的停播、快照、按钮和观众页行为
- Produces: 全量测试通过，并完成一次后台停播核对

- [ ] **Step 1: Run server tests**

Run: `node --test server/test/*.test.js`
Expected: PASS

- [ ] **Step 2: Run client tests**

Run: `node --test client/test/*.test.js`
Expected: PASS

- [ ] **Step 3: Verify in the browser**

重启直播服务和管理页。打开观众页和管理后台「直播间设置」。先开一场正式直播，再确认立即停播。核对：

- 按钮马上变成「关播中」，标题为「● 正在结束」
- 观众页马上回到关播页
- Guhwoo 关闭成功后，按钮变成「立即开播」
- 关播完成后 `data/liveStatus.json` 不存在
