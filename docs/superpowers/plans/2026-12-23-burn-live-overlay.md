# 回放 MP4 烧入公屏、主播回复和弹幕 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 正式直播关播转 MP4 时，把当时的主播回复区、公屏和直播页同款 SC 弹幕烧进画面，并继续烧左上角「AI生成」。

**Architecture:** 正式直播且本场会保存录像时，在 FLV 旁边写同名 `.overlay.json` 时间线。关播归档时把时间线和录像一起挪走。转码时用 `@napi-rs/canvas` 按时间线画出透明叠层，再用 ffmpeg 叠到画面上。没有时间线的旧回放和上传视频只烧「AI生成」。清单分别记录 `aiMark` 和 `liveOverlay`。

**Tech Stack:** 现有 Node 直播服务、`ffmpeg-static`、随仓库发布的 `NotoSansSC-Regular.ttf`、`@napi-rs/canvas`、`node:test`。

## Global Constraints

- 直播过程仍先写 FLV。关播转 MP4 时一次烧入「AI生成」、主播回复、公屏和弹幕。
- 正式直播一开始，就在这份录像旁边写下时间线。时间线记下公屏、主播回复、礼物和弹幕各自出现、变化和消失的时间。
- 公屏和直播页一致：观众发言、主播发言、礼物「某某 送出了礼物」都烧进去。普通发言是白字加阴影；选档发言用对应底色。公屏可见区域和直播页一样，大约显示最近 6 条，更早的条从画面上离开。
- 主播回复区和直播页一致：深色圆角卡片。有回复对象时，先显示「正在回复 · 昵称: 原文」，下面是「主播名: 回复内容」。主播说完并收起后，这块从画面上消失。
- 弹幕和直播页一致：选档发言先出现在公屏，再飞到画面底部的 SC 头像条，并按档位停留和倒计时。头像用当时已经保存的头像；没有头像时用昵称首字。
- 输入框、顶部房间栏、礼物飘屏动画不烧。
- 画面按直播页的位置、颜色和字体来画，并按这份录像的实际宽高缩放。
- 已经保存、没有时间线的旧回放，以及上传视频，只烧「AI生成」，不编造公屏、回复或弹幕。举报记录不能当成完整时间线。
- 没有时间线时，转换仍按现在的规则只烧「AI生成」。
- 画图层或转码失败时保留原文件，不删 FLV。
- 清单分别记下已经烧过「AI生成」、以及已经烧过直播叠层，避免重复烧。已经只烧过「AI生成」、后来又补上时间线的文件，要再烧一次叠层。
- 直播间继续用页面上的回复、公屏和弹幕。回放封面和全屏播放只显示文件里已经烧进去的画面。
- 时间线文件和录像放在一起，文件名与录像对应。
- 每条记录带相对录像起点的毫秒时间。
- 公屏记录包含编号、昵称、正文、来源、档位；删除发言时再记一条移除。
- 主播回复记录包含开始、结束、主播名、回复正文，以及被回复的昵称和原文。
- 礼物记录包含昵称和礼物名。
- 弹幕记录包含编号、昵称、头像、正文、档位、价格、停留秒数和发送时间；退回或到期时再记一条结束。
- 角色目录和未分类目录里的录像，转换时都按同名时间线查找。
- 启动扫描时，没有时间线的已有 MP4 和 FLV 不补烧公屏、回复和弹幕。
- 这些文件如果还没烧「AI生成」，仍按现有规则补烧「AI生成」。
- Tools 测试直播不写时间线。角色测试房间不写时间线。
- 本场不保存录像时不写时间线。
- 用户未要求时不提交 git。
- 用户未授权时不部署、不改线上服务器。

## File Structure

- Create: `server/src/liveOverlayLog.js` — 时间线路径、读写、开播时找到当前 FLV 并追加事件。
- Create: `server/src/liveOverlayCapture.js` — 把房间事件、礼物、删除/退回转成时间线记录。
- Create: `server/src/overlayState.js` — 把时间线还原成某一毫秒的公屏、回复和弹幕状态。
- Create: `server/src/overlayPaint.js` — 按直播页样式把该状态画成透明 PNG。
- Create: `server/src/overlayMovie.js` — 按录像尺寸和时长生成叠层视频。
- Modify: `server/src/recordingCatalog.js` — 归档/删除时间线；`hasLiveOverlay` / `setLiveOverlay`。
- Modify: `server/src/recordMp4.js` — 有时间线时烧叠层；失败保留原文件；已烧叠层则跳过。
- Modify: `server/src/hub.js` — `attachHub` 增加 `onPublish`，把 `chat.removed` / `danmaku.removed` 交给时间线。
- Modify: `server/src/index.js` — 正式直播开停时开关时间线，并把事件写入。
- Modify: `server/package.json` — 增加 `@napi-rs/canvas`。
- Test: `server/test/liveOverlayLog.test.js`
- Test: `server/test/liveOverlayCapture.test.js`
- Test: `server/test/overlayState.test.js`
- Test: `server/test/overlayPaint.test.js`
- Test: `server/test/recordingCatalog.test.js`
- Test: `server/test/recordMp4.test.js`

时间线文件名：录像 `1700000000000.flv` 或 `1700000000000.mp4` 对应同目录 `1700000000000.overlay.json`。

时间线 JSON：

```json
{
  "startedAt": 1700000000000,
  "events": []
}
```

事件字段：

- `{ "at": 1200, "type": "chat", "id": "m1", "nickname": "小明", "text": "你好", "from": "viewer", "tier": "", "avatarUrl": "" }`
- `{ "at": 1800, "type": "chat.remove", "id": "m1" }`
- `{ "at": 2000, "type": "speech.start", "hostName": "主播", "say": "你好呀", "replyTo": { "nickname": "小明", "text": "你好" } }`
- `{ "at": 4500, "type": "speech.end" }`
- `{ "at": 5000, "type": "gift", "nickname": "小明", "name": "玫瑰" }`
- `{ "at": 1300, "type": "danmaku.start", "id": "m2", "nickname": "小明", "avatarUrl": "/media/avatars/ab.jpg", "text": "加油", "tier": "blue", "price": 10, "seconds": 60, "sentAt": 1700000001300 }`
- `{ "at": 8000, "type": "danmaku.end", "id": "m2" }`

`from` 只能是 `viewer` 或 `character`。`tier` 只能是 `blue`、`green`、`yellow`、`red` 或空字符串。礼物公屏正文固定为 `送出了${name}`。

叠层按录像宽度缩放，基准宽度 390：`scale = width / 390`。直播页数值乘 `scale` 后画到录像画面上：

- 回复卡片：`top 78`、`left/right 16`、`padding 14 16`、圆角 `18`、背景 `rgba(36,34,48,0.86)`、字号 `15`、字重 700、白色。
- 公屏：高度 `6*22+5*4`，底边距 `16`，左右 `12`，行高 `22`，行距 `4`，普通行白字加 `0 1px 2px rgba(0,0,0,0.8)` 阴影。
- 选档底色：蓝 `#2563eb`、绿 `#059669`、黄 `#d97706`、红 `#db2777`。
- SC 条：高 `61`，在公屏上方 `10`，背景 `#252637`，圆角 `12`，头像圆 `40`，倒计时环宽 `3`。
- 飞入：`420ms`，从对应公屏行飞到 SC 圆点。
- 「AI生成」仍用现有 ffmpeg `drawtext`，位置 `x=12:y=12:fontsize=28`。叠层画面本身不画「AI生成」。
- 不画输入框、房间栏、礼物飘屏、SC 展开按钮。

---

### Task 1: 时间线文件

**Files:**
- Create: `server/src/liveOverlayLog.js`
- Test: `server/test/liveOverlayLog.test.js`

**Interfaces:**
- Consumes: Node `fs` / `path`
- Produces:
  - `overlayPathFor(videoPath)` returns the sibling `.overlay.json` path.
  - `readOverlayTimeline(videoPath)` returns `{ startedAt, events }` or `null` when the sidecar is missing or invalid.
  - `createLiveOverlayLog({ recordDir, now, schedule, cancel })` returns `{ start({ streamKey, startedAt }), note(event), stop(), currentFile() }`.
  - `start` looks in `recordDir/live/<streamKey>/` for the newest `.flv` whose numeric basename is `>= startedAt - 5000`. If none exists yet, it buffers notes and retries every 200ms.
  - `note` ignores calls when the log is not started. `at` is `max(0, now() - origin)`, where `origin` is the FLV numeric basename when that number is `> 0`, otherwise `startedAt`.
  - `stop` writes any buffered events if the FLV appeared, then clears state. If no FLV appeared, it writes nothing.

- [ ] **Step 1: Write the failing test**

创建 `server/test/liveOverlayLog.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveOverlayLog, overlayPathFor, readOverlayTimeline } from '../src/liveOverlayLog.js'

test('overlay sidecar sits next to the recording with the same stem', () => {
  assert.equal(
    overlayPathFor(path.join('roles', 'roleA', '1700000000000.flv')),
    path.join('roles', 'roleA', '1700000000000.overlay.json'),
  )
  assert.equal(
    overlayPathFor(path.join('live', 'room', '1700000000000.mp4')),
    path.join('live', 'room', '1700000000000.overlay.json'),
  )
})

test('live notes land on the current recording with times relative to the file stamp', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(flv), { recursive: true })
  fs.writeFileSync(flv, 'flv')
  let now = 1700000001500
  const log = createLiveOverlayLog({ recordDir, now: () => now })
  log.start({ streamKey: 'room', startedAt: 1700000001400 })
  log.note({ type: 'chat', id: 'm1', nickname: '小明', text: '你好', from: 'viewer', tier: '', avatarUrl: '' })
  now = 1700000002800
  log.note({ type: 'gift', nickname: '小明', name: '玫瑰' })
  log.stop()
  const timeline = readOverlayTimeline(flv)
  assert.equal(timeline.startedAt, 1700000000000)
  assert.deepEqual(timeline.events, [
    { at: 1500, type: 'chat', id: 'm1', nickname: '小明', text: '你好', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 2800, type: 'gift', nickname: '小明', name: '玫瑰' },
  ])
})

test('notes wait until the live flv appears', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const dir = path.join(recordDir, 'live', 'room')
  fs.mkdirSync(dir, { recursive: true })
  let now = 1700000001200
  const timers = []
  const log = createLiveOverlayLog({
    recordDir,
    now: () => now,
    schedule: (fn, ms) => {
      const id = { fn, ms }
      timers.push(id)
      return id
    },
    cancel: (id) => {
      const index = timers.indexOf(id)
      if (index >= 0) timers.splice(index, 1)
    },
  })
  log.start({ streamKey: 'room', startedAt: 1700000001000 })
  log.note({ type: 'speech.start', hostName: '主播', say: '欢迎', replyTo: null })
  assert.equal(fs.existsSync(path.join(dir, '1700000000000.overlay.json')), false)
  const flv = path.join(dir, '1700000000000.flv')
  fs.writeFileSync(flv, 'flv')
  now = 1700000001400
  timers.shift().fn()
  log.stop()
  const timeline = readOverlayTimeline(flv)
  assert.equal(timeline.events[0].type, 'speech.start')
  assert.equal(timeline.events[0].at, 1200)
  assert.equal(timeline.events[0].say, '欢迎')
})

test('a missing or broken sidecar is not treated as a timeline', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-'))
  const flv = path.join(root, '1700000000000.flv')
  fs.writeFileSync(flv, 'flv')
  assert.equal(readOverlayTimeline(flv), null)
  fs.writeFileSync(overlayPathFor(flv), '{')
  assert.equal(readOverlayTimeline(flv), null)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/liveOverlayLog.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL with `Cannot find module` for `liveOverlayLog.js`.

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/liveOverlayLog.js`：

```javascript
import fs from 'node:fs'
import path from 'node:path'

export function overlayPathFor(videoPath) {
  return String(videoPath || '').replace(/\.[^.]+$/, '.overlay.json')
}

export function readOverlayTimeline(videoPath) {
  try {
    const value = JSON.parse(fs.readFileSync(overlayPathFor(videoPath), 'utf8'))
    if (!value || typeof value !== 'object' || !Array.isArray(value.events)) return null
    const startedAt = Number(value.startedAt)
    return {
      startedAt: Number.isFinite(startedAt) ? startedAt : 0,
      events: value.events.filter((item) => item && typeof item === 'object' && typeof item.type === 'string'),
    }
  } catch {
    return null
  }
}

function writeTimeline(file, startedAt, events) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({ startedAt, events }, null, 2) + '\n')
}

function newestLiveFlv(recordDir, streamKey, startedAt) {
  const dir = path.join(recordDir, 'live', String(streamKey || ''))
  if (!streamKey || !fs.existsSync(dir)) return ''
  const floor = Number(startedAt) > 0 ? Number(startedAt) - 5000 : 0
  let best = ''
  let bestStamp = -1
  for (const name of fs.readdirSync(dir)) {
    if (!name.toLowerCase().endsWith('.flv')) continue
    const stamp = Number(path.basename(name, path.extname(name)))
    if (!Number.isFinite(stamp) || stamp < floor) continue
    if (stamp >= bestStamp) {
      bestStamp = stamp
      best = path.join(dir, name)
    }
  }
  return best
}

export function createLiveOverlayLog({
  recordDir,
  now = () => Date.now(),
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
} = {}) {
  let active = false
  let streamKey = ''
  let startedAt = 0
  let origin = 0
  let file = ''
  let events = []
  let pending = []
  let timer = null

  function clearTimer() {
    if (timer == null) return
    cancel(timer)
    timer = null
  }

  function attach(flv) {
    file = flv
    const stamp = Number(path.basename(flv, path.extname(flv)))
    origin = Number.isFinite(stamp) && stamp > 0 ? stamp : startedAt
    const saved = readOverlayTimeline(flv)
    events = saved?.events ? [...saved.events] : []
    for (const item of pending) events.push({ ...item.event, at: Math.max(0, item.notedAt - origin) })
    pending = []
    writeTimeline(overlayPathFor(file), origin, events)
  }

  function watch() {
    clearTimer()
    if (!active || file) return
    const flv = newestLiveFlv(recordDir, streamKey, startedAt)
    if (flv) {
      attach(flv)
      return
    }
    timer = schedule(() => {
      timer = null
      watch()
    }, 200)
    if (timer && typeof timer.unref === 'function') timer.unref()
  }

  function stampEvent(event) {
    const at = Math.max(0, now() - origin)
    return { ...event, at }
  }

  return {
    start(input) {
      this.stop()
      active = true
      streamKey = String(input?.streamKey || '')
      startedAt = Number(input?.startedAt) || now()
      origin = startedAt
      file = ''
      events = []
      pending = []
      watch()
    },
    note(event) {
      if (!active || !event || typeof event.type !== 'string') return
      if (!file) watch()
      if (!file) {
        pending.push({ event: { ...event }, notedAt: now() })
        return
      }
      events.push(stampEvent(event))
      writeTimeline(overlayPathFor(file), origin, events)
    },
    stop() {
      if (active && !file) {
        const flv = newestLiveFlv(recordDir, streamKey, startedAt)
        if (flv) attach(flv)
      }
      clearTimer()
      active = false
      streamKey = ''
      startedAt = 0
      origin = 0
      file = ''
      events = []
      pending = []
    },
    currentFile() {
      return file
    },
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/liveOverlayLog.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS.

---

### Task 2: 清单记下叠层，归档和删除带走时间线

**Files:**
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: `overlayPathFor(videoPath)` from Task 1
- Produces:
  - `catalog.hasLiveOverlay(id)` returns `true` only after `setLiveOverlay(id)`.
  - `catalog.setLiveOverlay(id)` writes `liveOverlay: true` on the role index item, or adds `id` to `choices.overlays`.
  - `archiveFinished` moves `stem.overlay.json` with `stem.flv`. If the FLV move fails, the sidecar stays next to the FLV.
  - `remove(id)` deletes the sidecar when it exists.
  - `replaceId(fromId, toId)` keeps shown/title/marked and also moves `overlays` membership from `fromId` to `toId`. Role index copy already keeps extra fields such as `liveOverlay`.
  - `setShown` / `setTitle` / `setAiMark` keep the `overlays` array when rewriting `recordingChoices.json`.

- [ ] **Step 1: Write the failing test**

在 `server/test/recordingCatalog.test.js` 末尾追加：

```javascript
test('archive and delete carry the overlay sidecar, and overlay marks stay separate from AI marks', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const source = path.join(recordDir, 'live', 'room', '1700000002000.flv')
  const sidecar = path.join(recordDir, 'live', 'room', '1700000002000.overlay.json')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'flv-bytes')
  fs.writeFileSync(sidecar, '{"startedAt":1700000002000,"events":[]}\n')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleA' })
  assert.equal(fs.existsSync(sidecar), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.overlay.json')), true)
  const id = 'roles/roleA/1700000002000.flv'
  assert.equal(catalog.hasAiMark(id), false)
  assert.equal(catalog.hasLiveOverlay(id), false)
  catalog.setAiMark(id)
  catalog.setLiveOverlay(id)
  assert.equal(catalog.hasAiMark(id), true)
  assert.equal(catalog.hasLiveOverlay(id), true)
  fs.writeFileSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.mp4'), 'mp4')
  catalog.replaceId(id, 'roles/roleA/1700000002000.mp4')
  fs.rmSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.flv'))
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000002000.mp4'), true)
  catalog.remove('roles/roleA/1700000002000.mp4')
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.overlay.json')), false)
})

test('uncategorized overlay marks survive title changes', () => {
  const { catalog, file } = catalogWithFile()
  const id = 'live/room/1700000000000.flv'
  catalog.setLiveOverlay(id)
  catalog.setTitle(id, '开场')
  catalog.setShown(id, true)
  catalog.setAiMark(id)
  assert.equal(catalog.hasLiveOverlay(id), true)
  fs.writeFileSync(file.replace(/\.flv$/, '.mp4'), 'mp4')
  catalog.replaceId(id, 'live/room/1700000000000.mp4')
  assert.equal(catalog.hasLiveOverlay('live/room/1700000000000.mp4'), true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/recordingCatalog.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL because `hasLiveOverlay` is not a function, and the sidecar stays in `live/room`.

- [ ] **Step 3: Write minimal implementation**

在 `server/src/recordingCatalog.js` 顶部增加：

```javascript
import { overlayPathFor } from './liveOverlayLog.js'
```

把 `choices()` 改成同时读出 `overlays`：

```javascript
  function choices() {
    const value = readJson(choicesFile, { shown: [], titles: {}, marked: [], overlays: [] })
    const shown = new Set(Array.isArray(value.shown) ? value.shown.filter((item) => typeof item === 'string') : [])
    const titles = value.titles && typeof value.titles === 'object' ? value.titles : {}
    const marked = new Set(Array.isArray(value.marked) ? value.marked.filter((item) => typeof item === 'string') : [])
    const overlays = new Set(Array.isArray(value.overlays) ? value.overlays.filter((item) => typeof item === 'string') : [])
    return { shown, titles, marked, overlays }
  }
```

把 `saveChoices` 改成始终写回 `overlays`：

```javascript
  function saveChoices(shown, titles, marked = choices().marked, overlays = choices().overlays) {
    const clean = {}
    for (const [id, title] of Object.entries(titles || {})) {
      if (typeof title === 'string' && title) clean[id] = title
    }
    writeJsonAtomic(choicesFile, { shown: [...shown], titles: clean, marked: [...marked], overlays: [...overlays] })
  }
```

所有现有 `saveChoices(saved.shown, saved.titles, saved.marked)` 调用改成：

```javascript
saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
```

`remove` 在删录像后删 sidecar，并清掉未分类叠层标记：

```javascript
      try {
        fs.rmSync(full)
      } catch {
        throw httpError(409, '录像正在使用，暂时不能删除')
      }
      try { fs.rmSync(overlayPathFor(full), { force: true }) } catch { /* 时间线删不掉不影响录像删除结果 */ }
```

未分类 `remove` 分支增加：

```javascript
      saved.marked.delete(id)
      saved.overlays.delete(id)
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
```

`replaceId` 未分类分支增加：

```javascript
      if (saved.marked.has(fromId)) {
        saved.marked.delete(fromId)
        saved.marked.add(toId)
      }
      if (saved.overlays.has(fromId)) {
        saved.overlays.delete(fromId)
        saved.overlays.add(toId)
      }
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
```

在 `setAiMark` 后面增加：

```javascript
    hasLiveOverlay(id) {
      const parts = roleParts(id)
      if (parts) return readRoleIndex(parts.roleId)[parts.name]?.liveOverlay === true
      return choices().overlays.has(id)
    },
    setLiveOverlay(id) {
      const parts = roleParts(id)
      if (parts) {
        const items = readRoleIndex(parts.roleId)
        items[parts.name] = { ...(items[parts.name] || {}), liveOverlay: true, source: items[parts.name]?.source === 'upload' ? 'upload' : 'record' }
        writeRoleIndex(parts.roleId, items)
        return
      }
      const saved = choices()
      saved.overlays.add(id)
      saveChoices(saved.shown, saved.titles, saved.marked, saved.overlays)
    },
```

`archiveFinished` 在 FLV `renameSync` 成功后移动 sidecar：

```javascript
          fs.renameSync(from, dest)
          const overlayFrom = overlayPathFor(from)
          const overlayDest = overlayPathFor(dest)
          if (fs.existsSync(overlayFrom) && !fs.existsSync(overlayDest)) {
            try { fs.renameSync(overlayFrom, overlayDest) } catch { /* 时间线留在临时目录时，转换按录像旁边的文件查找 */ }
          }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/recordingCatalog.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS.

---

### Task 3: 正式直播事件写入时间线

**Files:**
- Create: `server/src/liveOverlayCapture.js`
- Modify: `server/src/hub.js`
- Test: `server/test/liveOverlayCapture.test.js`

**Interfaces:**
- Consumes: `createLiveOverlayLog` from Task 1
- Produces:
  - `createLiveOverlayCapture({ log })` returns `{ start, stop, onRoomEvent, onGift, onPublish }`.
  - `onRoomEvent` records `chat` and `speech`. Host `chat` uses `from: 'character'`. Viewer `chat` with tier also writes `danmaku.start`.
  - `speech` with empty `say` writes `speech.end`. Non-empty `say` writes `speech.start` with `hostName`, `say`, and `replyTo`.
  - `onGift` writes `{ type: 'gift', nickname, name }`.
  - `onPublish` writes `chat.remove` for `chat.removed`, and `danmaku.end` for `danmaku.removed`.
  - After `danmaku.start` with `seconds > 0`, capture schedules `danmaku.end` for that id when the stay time elapses, unless `stop` already ran.
  - `attachHub(..., { onPublish })` calls `onPublish(event)` inside `publish` and inside the room `chat.removed` path. Default `onPublish` is `() => {}`.

- [ ] **Step 1: Write the failing test**

创建 `server/test/liveOverlayCapture.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveOverlayLog, readOverlayTimeline } from '../src/liveOverlayLog.js'
import { createLiveOverlayCapture } from '../src/liveOverlayCapture.js'

test('official live chat, speech, gift, paid danmaku and removal are written to the timeline', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-cap-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(flv), { recursive: true })
  fs.writeFileSync(flv, 'flv')
  let now = 1700000001000
  const log = createLiveOverlayLog({ recordDir, now: () => now })
  const capture = createLiveOverlayCapture({ log })
  capture.start({ streamKey: 'room', startedAt: 1700000000000 })
  capture.onRoomEvent({
    type: 'chat', id: 'm1', from: 'viewer', nickname: '小明', avatarUrl: '/media/avatars/face.jpg',
    text: '你好', tier: '', 
  })
  now = 1700000001300
  capture.onRoomEvent({
    type: 'chat', id: 'm2', from: 'viewer', nickname: '小明', avatarUrl: '/media/avatars/face.jpg',
    text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001300,
  })
  now = 1700000001800
  capture.onRoomEvent({
    type: 'speech', say: '收到', hostName: '主播', replyTo: { nickname: '小明', text: '你好' },
  })
  now = 1700000002000
  capture.onRoomEvent({ type: 'chat', id: 'h1', from: 'character', nickname: '主播', avatarUrl: '', text: '收到' })
  now = 1700000002400
  capture.onGift({ type: 'gift', nickname: '小红', name: '玫瑰', emoji: '🌹' })
  now = 1700000003000
  capture.onRoomEvent({ type: 'speech', say: '', hostName: '主播', replyTo: null })
  now = 1700000003200
  capture.onPublish({ type: 'chat.removed', id: 'm2' })
  capture.onPublish({ type: 'danmaku.removed', id: 'm2' })
  capture.stop()
  const types = readOverlayTimeline(flv).events.map((item) => item.type)
  assert.deepEqual(types, [
    'chat',
    'chat',
    'danmaku.start',
    'speech.start',
    'chat',
    'gift',
    'speech.end',
    'chat.remove',
    'danmaku.end',
  ])
  const paid = readOverlayTimeline(flv).events.find((item) => item.type === 'danmaku.start')
  assert.equal(paid.id, 'm2')
  assert.equal(paid.tier, 'blue')
  assert.equal(paid.seconds, 60)
  assert.equal(paid.avatarUrl, '/media/avatars/face.jpg')
  const gift = readOverlayTimeline(flv).events.find((item) => item.type === 'gift')
  assert.equal(gift.nickname, '小红')
  assert.equal(gift.name, '玫瑰')
  const speech = readOverlayTimeline(flv).events.find((item) => item.type === 'speech.start')
  assert.equal(speech.replyTo.nickname, '小明')
  assert.equal(speech.replyTo.text, '你好')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/liveOverlayCapture.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL with `Cannot find module` for `liveOverlayCapture.js`.

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/liveOverlayCapture.js`：

```javascript
const TIERS = new Set(['blue', 'green', 'yellow', 'red'])

export function createLiveOverlayCapture({
  log,
  schedule = (fn, ms) => setTimeout(fn, ms),
  cancel = (id) => clearTimeout(id),
} = {}) {
  const timers = new Map()
  function clearTimers() {
    for (const id of timers.values()) cancel(id)
    timers.clear()
  }
  return {
    start(input) {
      clearTimers()
      log.start(input)
    },
    stop() {
      clearTimers()
      log.stop()
    },
    onRoomEvent(event) {
      if (!event || typeof event !== 'object') return
      if (event.type === 'chat') {
        const tier = TIERS.has(event.tier) ? event.tier : ''
        log.note({
          type: 'chat',
          id: typeof event.id === 'string' ? event.id : '',
          nickname: String(event.nickname || ''),
          text: String(event.text || ''),
          from: event.from === 'character' ? 'character' : 'viewer',
          tier,
          avatarUrl: String(event.avatarUrl || ''),
        })
        if (event.from !== 'character' && tier) {
          log.note({
            type: 'danmaku.start',
            id: typeof event.id === 'string' ? event.id : '',
            nickname: String(event.nickname || ''),
            avatarUrl: String(event.avatarUrl || ''),
            text: String(event.text || ''),
            tier,
            price: event.price,
            seconds: Number.isInteger(event.seconds) ? event.seconds : 0,
            sentAt: Number.isFinite(event.sentAt) ? event.sentAt : Date.now(),
          })
          const stay = Number.isInteger(event.seconds) ? event.seconds : 0
          const id = typeof event.id === 'string' ? event.id : ''
          if (id && stay > 0) {
            if (timers.has(id)) cancel(timers.get(id))
            const timer = schedule(() => {
              timers.delete(id)
              log.note({ type: 'danmaku.end', id })
            }, stay * 1000)
            if (timer && typeof timer.unref === 'function') timer.unref()
            timers.set(id, timer)
          }
        }
        return
      }
      if (event.type === 'speech') {
        const say = String(event.say || '')
        if (!say) {
          log.note({ type: 'speech.end' })
          return
        }
        const reply = event.replyTo?.text
          ? { nickname: String(event.replyTo.nickname || '观众'), text: String(event.replyTo.text) }
          : null
        log.note({
          type: 'speech.start',
          hostName: String(event.hostName || '主播'),
          say,
          replyTo: reply,
        })
      }
    },
    onGift(event) {
      if (!event || event.type !== 'gift') return
      log.note({
        type: 'gift',
        nickname: String(event.nickname || ''),
        name: String(event.name || ''),
      })
    },
    onPublish(event) {
      if (!event || typeof event.id !== 'string' || !event.id) return
      if (event.type === 'chat.removed') log.note({ type: 'chat.remove', id: event.id })
      if (event.type === 'danmaku.removed') {
        if (timers.has(event.id)) {
          cancel(timers.get(event.id))
          timers.delete(event.id)
        }
        log.note({ type: 'danmaku.end', id: event.id })
      }
    },
  }
}
```

修改 `server/src/hub.js` 的 `attachHub` 签名和 `publish`：

```javascript
export function attachHub(server, { room, allowedOrigins, viewer = () => null, virtualOnline = () => 0, chargeDanmaku = null, quoteDanmaku = null, collectDanmaku = null, releaseDanmaku = null, moderateChat = null, chatMute = null, now = () => Date.now(), onPublish = () => {} } = {}) {
```

```javascript
  function publish(event) {
    onPublish(event)
    for (const socket of sockets) send(socket, event)
  }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/liveOverlayCapture.test.js test/liveHttp.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS. Existing hub tests still pass because `onPublish` defaults to a no-op.

---

### Task 4: 按时刻还原公屏、回复和弹幕

**Files:**
- Create: `server/src/overlayState.js`
- Test: `server/test/overlayState.test.js`

**Interfaces:**
- Consumes: timeline `{ startedAt, events }` from Task 1
- Produces: `overlayStateAt(timeline, atMs)` returns `{ screen, caption, danmaku, fly }`
  - `screen` is the last 6 visible lines: `{ id, nickname, text, from, tier, kind }` where `kind` is `chat` or `gift`. Gift `text` is `送出了${name}`.
  - `caption` is `null` or `{ hostName, say, replyTo }`.
  - `danmaku` is active chips `{ id, nickname, avatarUrl, text, tier, price, seconds, sentAt, remain }` in start order, price descending when prices differ. Keep at most 20.
  - `fly` is `null` or `{ id, tier, text, progress }` while `0 <= atMs - startAt < 420`.
  - Removed chat ids disappear from `screen`. `danmaku.end` or `seconds` elapsed removes the chip. Missing timeline returns empty state.

- [ ] **Step 1: Write the failing test**

创建 `server/test/overlayState.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import { overlayStateAt } from '../src/overlayState.js'

const timeline = {
  startedAt: 1700000000000,
  events: [
    { at: 100, type: 'chat', id: 'a', nickname: '甲', text: '1', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 200, type: 'chat', id: 'b', nickname: '乙', text: '2', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 300, type: 'chat', id: 'c', nickname: '丙', text: '3', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 400, type: 'chat', id: 'd', nickname: '丁', text: '4', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 500, type: 'chat', id: 'e', nickname: '戊', text: '5', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 600, type: 'chat', id: 'f', nickname: '己', text: '6', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 700, type: 'chat', id: 'g', nickname: '庚', text: '7', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 800, type: 'gift', nickname: '小红', name: '玫瑰' },
    { at: 900, type: 'chat', id: 'p', nickname: '小明', text: '加油', from: 'viewer', tier: 'blue', avatarUrl: '' },
    { at: 900, type: 'danmaku.start', id: 'p', nickname: '小明', avatarUrl: '', text: '加油', tier: 'blue', price: 10, seconds: 2, sentAt: 1700000000900 },
    { at: 1000, type: 'speech.start', hostName: '主播', say: '收到', replyTo: { nickname: '小明', text: '加油' } },
    { at: 1600, type: 'speech.end' },
    { at: 1700, type: 'chat.remove', id: 'g' },
    { at: 1800, type: 'danmaku.end', id: 'p' },
  ],
}

test('overlay state keeps six public lines, caption, fly and danmaku countdown', () => {
  const early = overlayStateAt(timeline, 750)
  assert.deepEqual(early.screen.map((line) => line.id), ['b', 'c', 'd', 'e', 'f', 'g'])
  const gifted = overlayStateAt(timeline, 850)
  assert.equal(gifted.screen.at(-1).kind, 'gift')
  assert.equal(gifted.screen.at(-1).text, '送出了玫瑰')
  const flying = overlayStateAt(timeline, 1000)
  assert.equal(flying.caption.say, '收到')
  assert.equal(flying.caption.replyTo.text, '加油')
  assert.equal(flying.fly.id, 'p')
  assert.equal(flying.fly.progress > 0 && flying.fly.progress < 1, true)
  assert.equal(flying.danmaku[0].id, 'p')
  const later = overlayStateAt(timeline, 1400)
  assert.equal(later.fly, null)
  assert.equal(later.caption.say, '收到')
  const hidden = overlayStateAt(timeline, 1650)
  assert.equal(hidden.caption, null)
  const removed = overlayStateAt(timeline, 1750)
  assert.equal(removed.screen.some((line) => line.id === 'g'), false)
  const ended = overlayStateAt(timeline, 1850)
  assert.equal(ended.danmaku.length, 0)
})

test('paid danmaku expires from the chip bar when its seconds run out', () => {
  const state = overlayStateAt(timeline, 3000)
  assert.equal(state.danmaku.length, 0)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/overlayState.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL with `Cannot find module` for `overlayState.js`.

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/overlayState.js`：

```javascript
const TIERS = new Set(['blue', 'green', 'yellow', 'red'])

function giftText(name) {
  return `送出了${name || ''}`
}

export function overlayStateAt(timeline, atMs) {
  const empty = { screen: [], caption: null, danmaku: [], fly: null }
  if (!timeline || !Array.isArray(timeline.events)) return empty
  const at = Number(atMs) || 0
  const removed = new Set()
  const ended = new Set()
  const lines = []
  const chips = []
  let caption = null
  let fly = null
  for (const event of timeline.events) {
    if (!event || event.at > at) break
    if (event.type === 'chat.remove' && event.id) removed.add(event.id)
    if (event.type === 'danmaku.end' && event.id) ended.add(event.id)
    if (event.type === 'chat') {
      lines.push({
        id: event.id || '',
        nickname: event.nickname || '玩家',
        text: event.text || '',
        from: event.from === 'character' ? 'character' : 'viewer',
        tier: TIERS.has(event.tier) ? event.tier : '',
        kind: 'chat',
      })
    }
    if (event.type === 'gift') {
      lines.push({
        id: '',
        nickname: event.nickname || '玩家',
        text: giftText(event.name),
        from: 'viewer',
        tier: '',
        kind: 'gift',
      })
    }
    if (event.type === 'speech.start') {
      caption = {
        hostName: event.hostName || '主播',
        say: event.say || '',
        replyTo: event.replyTo?.text ? event.replyTo : null,
      }
    }
    if (event.type === 'speech.end') caption = null
    if (event.type === 'danmaku.start' && TIERS.has(event.tier)) {
      chips.push({
        id: event.id || '',
        nickname: event.nickname || '观众',
        avatarUrl: event.avatarUrl || '',
        text: event.text || '',
        tier: event.tier,
        price: Number(event.price) || 0,
        seconds: Number.isInteger(event.seconds) ? event.seconds : 0,
        sentAt: Number.isFinite(event.sentAt) ? event.sentAt : (timeline.startedAt + event.at),
        startAt: event.at,
      })
    }
  }
  const screen = lines.filter((line) => !line.id || !removed.has(line.id)).slice(-6)
  const danmaku = chips
    .filter((chip) => !ended.has(chip.id) && (!chip.id || !removed.has(chip.id)))
    .filter((chip) => chip.seconds <= 0 || at < chip.startAt + chip.seconds * 1000)
    .sort((left, right) => right.price - left.price || left.startAt - right.startAt)
    .slice(0, 20)
    .map((chip) => ({
      ...chip,
      remain: chip.seconds > 0 ? Math.max(0, chip.startAt + chip.seconds * 1000 - at) : null,
    }))
  const flying = chips.find((chip) => chip.id && at >= chip.startAt && at < chip.startAt + 420 && danmaku.some((item) => item.id === chip.id))
  if (flying) {
    fly = {
      id: flying.id,
      tier: flying.tier,
      text: `${flying.nickname} ${flying.text}`.trim(),
      progress: (at - flying.startAt) / 420,
    }
  }
  return { screen, caption, danmaku, fly }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/overlayState.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS.

---

### Task 5: 按直播页画出叠层帧

**Files:**
- Modify: `server/package.json`
- Create: `server/src/overlayPaint.js`
- Test: `server/test/overlayPaint.test.js`

**Interfaces:**
- Consumes: `overlayStateAt` from Task 4; bundled font `server/fonts/NotoSansSC-Regular.ttf`; avatar files from `avatarDir` via `/media/avatars/<name>`
- Produces:
  - `paintOverlayFrame({ width, height, state, avatarDir })` returns a PNG `Buffer` with transparent background.
  - Caption, public lines, SC chips and fly chip are drawn. Composer, room bar and gift float are not drawn.
  - Missing avatar draws the nickname first character.

- [ ] **Step 1: Install the canvas dependency**

Run: `npm install @napi-rs/canvas`

Working directory: `D:\workspace\project\p20261217\server`

Expected: `server/package.json` lists `@napi-rs/canvas`, and `node -e "import('@napi-rs/canvas').then(() => console.log('ok'))"` prints `ok`.

- [ ] **Step 2: Write the failing test**

创建 `server/test/overlayPaint.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { paintOverlayFrame } from '../src/overlayPaint.js'

async function pixels(png) {
  const image = await loadImage(png)
  const canvas = createCanvas(image.width, image.height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  return ctx.getImageData(0, 0, image.width, image.height)
}

function darkCount(data, width, x0, y0, x1, y1) {
  let count = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4
      if (data[i + 3] > 80 && data[i] < 80 && data[i + 1] < 80 && data[i + 2] < 90) count += 1
    }
  }
  return count
}

function brightCount(data, width, x0, y0, x1, y1) {
  let count = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 4
      if (data[i + 3] > 80 && data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200) count += 1
    }
  }
  return count
}

test('overlay paint draws the reply card, public line and SC chip', async () => {
  const width = 390
  const height = 844
  const png = paintOverlayFrame({
    width,
    height,
    avatarDir: '',
    state: {
      caption: { hostName: '主播', say: '收到', replyTo: { nickname: '小明', text: '加油' } },
      screen: [{ id: 'p', nickname: '小明', text: '加油', from: 'viewer', tier: 'blue', kind: 'chat' }],
      danmaku: [{ id: 'p', nickname: '小明', avatarUrl: '', text: '加油', tier: 'blue', price: 10, seconds: 60, remain: 50000 }],
      fly: null,
    },
  })
  const image = await pixels(png)
  assert.equal(image.width, 390)
  assert.equal(image.height, 844)
  assert.equal(darkCount(image.data, width, 20, 80, 200, 150) > 40, true)
  assert.equal(brightCount(image.data, width, 12, 640, 200, 820) > 10, true)
  assert.equal(darkCount(image.data, width, 12, 560, 200, 630) > 20, true)
})

test('an empty overlay stays transparent', async () => {
  const png = paintOverlayFrame({
    width: 160,
    height: 120,
    avatarDir: '',
    state: { caption: null, screen: [], danmaku: [], fly: null },
  })
  const image = await pixels(png)
  assert.equal(image.data[3], 0)
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `node --test test/overlayPaint.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL with `Cannot find module` for `overlayPaint.js`.

- [ ] **Step 4: Write minimal implementation**

创建 `server/src/overlayPaint.js`：

```javascript
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas'

const FONT_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fonts', 'NotoSansSC-Regular.ttf')
const FONT_NAME = 'LiveOverlay'
if (fs.existsSync(FONT_FILE)) GlobalFonts.registerFromPath(FONT_FILE, FONT_NAME)

const TIER_FILL = { blue: '#2563eb', green: '#059669', yellow: '#d97706', red: '#db2777' }
const TIER_RING = { blue: '#60a5fa', green: '#34d399', yellow: '#fbbf24', red: '#f472b6' }
const FLY_BORDER = { blue: '#93c5fd', green: '#6ee7b7', yellow: '#fcd34d', red: '#f9a8d4' }

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function avatarFile(avatarDir, avatarUrl) {
  const name = String(avatarUrl || '').replace(/^\/media\/avatars\//, '')
  if (!avatarDir || !name || name.includes('..') || name.includes('/') || name.includes('\\')) return ''
  const file = path.join(avatarDir, name)
  return fs.existsSync(file) ? file : ''
}

function wrapText(ctx, text, maxWidth) {
  const chars = [...String(text || '')]
  const lines = []
  let current = ''
  for (const char of chars) {
    const next = current + char
    if (current && ctx.measureText(next).width > maxWidth) {
      lines.push(current)
      current = char
    } else current = next
  }
  if (current) lines.push(current)
  return lines.length ? lines : ['']
}

export function paintOverlayFrame({ width, height, state, avatarDir = '' }) {
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, width, height)
  const scale = width / 390
  const font = (size, weight = 700) => `${weight} ${Math.max(10, size * scale)}px "${FONT_NAME}"`
  ctx.textBaseline = 'top'

  if (state?.caption?.say) {
    const left = 16 * scale
    const top = 78 * scale
    const boxWidth = width - 32 * scale
    ctx.font = font(15)
    const context = state.caption.replyTo?.text
      ? `正在回复 · ${state.caption.replyTo.nickname || '观众'}: ${state.caption.replyTo.text}`
      : ''
    const body = `${state.caption.hostName || '主播'}: ${state.caption.say}`
    const contextLines = context ? wrapText(ctx, context, boxWidth - 32 * scale) : []
    const bodyLines = wrapText(ctx, body, boxWidth - 32 * scale)
    const lineH = 15 * scale * 1.45
    const boxHeight = 28 * scale + (contextLines.length + bodyLines.length) * lineH
    ctx.fillStyle = 'rgba(36, 34, 48, 0.86)'
    roundRect(ctx, left, top, boxWidth, boxHeight, 18 * scale)
    ctx.fill()
    ctx.fillStyle = '#ffffff'
    let y = top + 14 * scale
    for (const line of contextLines) {
      ctx.fillText(line, left + 16 * scale, y)
      y += lineH
    }
    if (contextLines.length) y += 4 * scale
    for (const line of bodyLines) {
      ctx.fillText(line, left + 16 * scale, y)
      y += lineH
    }
  }

  const screenH = (6 * 22 + 5 * 4) * scale
  const screenBottom = height - 16 * scale
  const screenTop = screenBottom - screenH
  const lines = Array.isArray(state?.screen) ? state.screen.slice(-6) : []
  ctx.font = font(16, 400)
  let lineY = screenBottom - lines.length * 26 * scale
  const lineBoxes = []
  for (const line of lines) {
    const label = `${line.nickname || '玩家'} ${line.text || ''}`.trim()
    const textWidth = Math.min(width - 24 * scale, ctx.measureText(label).width + (line.tier ? 12 * scale : 0))
    if (line.tier && TIER_FILL[line.tier]) {
      ctx.fillStyle = TIER_FILL[line.tier]
      roundRect(ctx, 12 * scale, lineY, textWidth, 22 * scale, 6 * scale)
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, 18 * scale, lineY)
    } else {
      ctx.fillStyle = 'rgba(0,0,0,0.8)'
      ctx.fillText(label, 13 * scale, lineY + 1 * scale)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, 12 * scale, lineY)
    }
    lineBoxes.push({ id: line.id, x: 12 * scale, y: lineY, w: textWidth, h: 22 * scale, tier: line.tier })
    lineY += 26 * scale
  }

  const chips = Array.isArray(state?.danmaku) ? state.danmaku : []
  const barH = 61 * scale
  const barTop = screenTop - 10 * scale - barH
  if (chips.length) {
    ctx.fillStyle = '#252637'
    roundRect(ctx, 12 * scale, barTop, width - 24 * scale, barH, 12 * scale)
    ctx.fill()
    chips.slice(0, 8).forEach((chip, index) => {
      const size = 40 * scale
      const x = 22 * scale + index * (size + 8 * scale)
      const y = barTop + (barH - size) / 2
      const progress = chip.seconds > 0 && chip.remain != null ? Math.max(0, Math.min(1, chip.remain / (chip.seconds * 1000))) : 1
      ctx.beginPath()
      ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      ctx.fill()
      ctx.beginPath()
      ctx.strokeStyle = TIER_RING[chip.tier] || '#94a3b8'
      ctx.lineWidth = 3 * scale
      ctx.arc(x + size / 2, y + size / 2, size / 2 - 1.5 * scale, -Math.PI / 2, -Math.PI / 2 + progress * Math.PI * 2)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(x + size / 2, y + size / 2, 15 * scale, 0, Math.PI * 2)
      ctx.fillStyle = '#3a3d4e'
      ctx.fill()
      ctx.fillStyle = '#ffffff'
      ctx.font = font(13)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText((chip.nickname || '观').slice(0, 1), x + size / 2, y + size / 2)
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
    })
  }

  if (state?.fly) {
    const source = lineBoxes.find((box) => box.id === state.fly.id) || lineBoxes.at(-1)
    const chipIndex = Math.max(0, chips.findIndex((chip) => chip.id === state.fly.id))
    const size = 40 * scale
    const destX = 22 * scale + chipIndex * (size + 8 * scale) + size / 2
    const destY = barTop + barH / 2
    const fromX = source ? source.x + source.w / 2 : width / 2
    const fromY = source ? source.y + source.h / 2 : screenTop
    const t = Math.max(0, Math.min(1, Number(state.fly.progress) || 0))
    const x = fromX + (destX - fromX) * t
    const y = fromY + (destY - fromY) * t
    const w = (source?.w || 80 * scale) * (1 - t) + 16 * scale * t
    const h = (source?.h || 22 * scale) * (1 - t) + 16 * scale * t
    ctx.fillStyle = TIER_FILL[state.fly.tier] || '#2563eb'
    roundRect(ctx, x - w / 2, y - h / 2, w, h, t > 0.6 ? h / 2 : 6 * scale)
    ctx.fill()
    if (t > 0.2) {
      ctx.strokeStyle = FLY_BORDER[state.fly.tier] || '#93c5fd'
      ctx.lineWidth = 2 * scale
      ctx.stroke()
    }
  }

  return canvas.toBuffer('image/png')
}

export async function paintOverlayFrameAsync(options) {
  const png = paintOverlayFrame(options)
  const chips = Array.isArray(options?.state?.danmaku) ? options.state.danmaku : []
  if (!chips.some((chip) => avatarFile(options.avatarDir, chip.avatarUrl))) return png
  const image = await loadImage(png)
  const canvas = createCanvas(options.width, options.height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(image, 0, 0)
  const scale = options.width / 390
  const screenH = (6 * 22 + 5 * 4) * scale
  const screenTop = options.height - 16 * scale - screenH
  const barH = 61 * scale
  const barTop = screenTop - 10 * scale - barH
  for (const [index, chip] of chips.slice(0, 8).entries()) {
    const file = avatarFile(options.avatarDir, chip.avatarUrl)
    if (!file) continue
    try {
      const face = await loadImage(file)
      const size = 40 * scale
      const x = 22 * scale + index * (size + 8 * scale)
      const y = barTop + (barH - size) / 2
      ctx.save()
      ctx.beginPath()
      ctx.arc(x + size / 2, y + size / 2, 15 * scale, 0, Math.PI * 2)
      ctx.clip()
      ctx.drawImage(face, x + 5 * scale, y + 5 * scale, 30 * scale, 30 * scale)
      ctx.restore()
    } catch {
      /* 头像读失败时保留昵称首字 */
    }
  }
  return canvas.toBuffer('image/png')
}
```

头像绘制走 `paintOverlayFrameAsync`。同步 `paintOverlayFrame` 先画首字，异步版本再盖上头像。Task 6 生成叠层视频时调用异步版本。

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test test/overlayPaint.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS. If the public-line bright-pixel window misses the drawn text, adjust only the test sample box to the actual 6-line region above the bottom 16px; do not move the live layout numbers.

---

### Task 6: 转 MP4 时烧入叠层

**Files:**
- Create: `server/src/overlayMovie.js`
- Modify: `server/src/recordMp4.js`
- Modify: `server/test/recordMp4.test.js`

**Interfaces:**
- Consumes: `readOverlayTimeline`, `overlayStateAt`, `paintOverlayFrameAsync`, catalog `hasLiveOverlay` / `setLiveOverlay`
- Produces:
  - `buildOverlayMovie({ videoPath, timeline, dest, avatarDir })` writes a QuickTime PNG overlay movie and returns `true`, or returns `false` on failure.
  - `convertFinishedFlvs` / `markFinishedRecordings` accept `avatarDir`.
  - If a sibling timeline exists and `hasLiveOverlay` is not already true, conversion burns AI mark plus overlay in one encode.
  - If the file already has `aiMark` and later gains a timeline, reburn overlay without drawing a second 「AI生成」.
  - If there is no timeline, keep the current AI-mark-only path.
  - Overlay or encode failure returns without deleting the source FLV or replacing a broken output.
  - After a successful overlay burn, set both `aiMark` and `liveOverlay`.
  - Files already marked `liveOverlay` are skipped.

- [ ] **Step 1: Write the failing test**

在 `server/test/recordMp4.test.js` 增加导入：

```javascript
import { overlayPathFor } from '../src/liveOverlayLog.js'
```

把现有 `convertFinishedFlvs` / `markFinishedRecordings` 调用保持不变，因为 `avatarDir` 可选。

在文件末尾追加：

```javascript
function writeTimeline(video, events) {
  fs.writeFileSync(overlayPathFor(video), JSON.stringify({ startedAt: 1700000000000, events }, null, 2) + '\n')
}

function frameStats(file, atSeconds) {
  const raw = `${file}.${String(atSeconds).replace('.', '_')}.rgb`
  const result = spawnSync(ffmpegPath(), [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-ss', String(atSeconds), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw,
  ], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr || 'ffmpeg failed to read overlay frame')
  const pixels = fs.readFileSync(raw)
  fs.rmSync(raw, { force: true })
  return pixels
}

function regionHasDark(pixels, width, x0, y0, x1, y1) {
  let dark = 0
  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const i = (y * width + x) * 3
      if (pixels[i] < 80 && pixels[i + 1] < 80 && pixels[i + 2] < 90) dark += 1
    }
  }
  return dark > 20
}

test('a recording with a timeline burns the reply card and public line into the mp4', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  writeTimeline(flv, [
    { at: 0, type: 'chat', id: 'm1', nickname: '小明', text: '你好', from: 'viewer', tier: '', avatarUrl: '' },
    { at: 0, type: 'speech.start', hostName: '主播', say: '收到', replyTo: { nickname: '小明', text: '你好' } },
  ])
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(convertFinishedFlvs({ recordDir, catalog }), 1)
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  assert.equal(fs.existsSync(mp4), true)
  assert.equal(fs.existsSync(flv), false)
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), true)
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000000000.mp4'), true)
  const pixels = frameStats(mp4, 0.2)
  assert.equal(topLeftHasWhite(mp4), true)
  assert.equal(regionHasDark(pixels, 160, 4, 20, 80, 50), true)
})

test('a recording without a timeline still burns only AI生成', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-plain-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(convertFinishedFlvs({ recordDir, catalog }), 1)
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  assert.equal(topLeftHasWhite(mp4), true)
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000000000.mp4'), false)
  const pixels = frameStats(mp4, 0.2)
  assert.equal(regionHasDark(pixels, 160, 4, 20, 80, 50), false)
})

test('overlay burn failure keeps the original flv', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-bad-overlay-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  fs.writeFileSync(overlayPathFor(flv), '{')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(convertFinishedFlvs({ recordDir, catalog }), 0)
  assert.equal(fs.existsSync(flv), true)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')), false)
})

test('an already overlaid mp4 is not burned again', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-once-'))
  const recordDir = path.join(root, 'recordings')
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  writeSolidMp4(mp4)
  writeTimeline(mp4, [
    { at: 0, type: 'speech.start', hostName: '主播', say: '收到', replyTo: null },
  ])
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setAiMark('roles/roleA/1700000000000.mp4')
  catalog.setLiveOverlay('roles/roleA/1700000000000.mp4')
  const before = fs.readFileSync(mp4)
  assert.equal(markFinishedRecordings({ recordDir, catalog }), 0)
  assert.deepEqual(fs.readFileSync(mp4), before)
})

test('an AI-marked mp4 that later gains a timeline is overlaid once', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-mp4-reburn-'))
  const recordDir = path.join(root, 'recordings')
  const mp4 = path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')
  writeSolidMp4(mp4)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(markFinishedRecordings({ recordDir, catalog }), 1)
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), true)
  writeTimeline(mp4, [
    { at: 0, type: 'speech.start', hostName: '主播', say: '收到', replyTo: null },
  ])
  assert.equal(markFinishedRecordings({ recordDir, catalog }), 1)
  assert.equal(catalog.hasLiveOverlay('roles/roleA/1700000000000.mp4'), true)
  const pixels = frameStats(mp4, 0.2)
  assert.equal(regionHasDark(pixels, 160, 4, 20, 80, 50), true)
  const burned = fs.readFileSync(mp4)
  assert.equal(markFinishedRecordings({ recordDir, catalog }), 0)
  assert.deepEqual(fs.readFileSync(mp4), burned)
})
```

`writeSampleFlv` 现在是 `160x120`。回复卡片按 `scale = 160/390` 画在顶部附近，所以 `regionHasDark` 取样 `y=20..50`。无时间线的蓝底/测试图在这一带不应出现大块深色卡片。`writeSolidMp4` 是纯蓝，补烧叠层后同一区域应变深。

`readOverlayTimeline` 对 `{` 返回 `null`。损坏时间线必须让转换失败并留下 FLV，不能当成“没有时间线”只烧「AI生成」。因此 `convertFinishedFlvs` 要区分：sidecar 不存在，和 sidecar 存在但读失败。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/recordMp4.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL because conversion ignores the timeline, `hasLiveOverlay` stays false, and a broken sidecar still remuxes.

- [ ] **Step 3: Write overlay movie builder**

创建 `server/src/overlayMovie.js`：

```javascript
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { overlayStateAt } from './overlayState.js'
import { paintOverlayFrameAsync } from './overlayPaint.js'

const require = createRequire(import.meta.url)

function ffmpegPath() {
  try {
    return require('ffmpeg-static') || ''
  } catch {
    return ''
  }
}

function probeVideo(file) {
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return null
  const result = spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8', windowsHide: true })
  const text = `${result.stderr || ''}\n${result.stdout || ''}`
  const size = /Video:.*?\s(\d{2,5})x(\d{2,5})/.exec(text)
  const duration = /Duration:\s(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(text)
  if (!size || !duration) return null
  const seconds = Number(duration[1]) * 3600 + Number(duration[2]) * 60 + Number(duration[3])
  if (!seconds) return null
  return { width: Number(size[1]), height: Number(size[2]), seconds }
}

export async function buildOverlayMovie({ videoPath, timeline, dest, avatarDir = '' }) {
  const ffmpeg = ffmpegPath()
  const info = probeVideo(videoPath)
  if (!ffmpeg || !info || !timeline) return false
  const fps = 10
  const frames = Math.max(1, Math.ceil(info.seconds * fps))
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'live-overlay-frames-'))
  try {
    for (let index = 0; index < frames; index += 1) {
      const at = Math.round((index * 1000) / fps)
      const state = overlayStateAt(timeline, at)
      const png = await paintOverlayFrameAsync({
        width: info.width,
        height: info.height,
        state,
        avatarDir,
      })
      fs.writeFileSync(path.join(dir, `frame${String(index).padStart(5, '0')}.png`), png)
    }
    const result = spawnSync(ffmpeg, [
      '-y', '-hide_banner', '-loglevel', 'error',
      '-framerate', String(fps),
      '-i', path.join(dir, 'frame%05d.png'),
      '-c:v', 'png',
      '-pix_fmt', 'rgba',
      dest,
    ], { encoding: 'utf8', windowsHide: true })
    return result.status === 0 && fs.existsSync(dest)
  } catch {
    return false
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}
```

- [ ] **Step 4: Burn the overlay inside recordMp4**

修改 `server/src/recordMp4.js`：

增加导入：

```javascript
import { overlayPathFor, readOverlayTimeline } from './liveOverlayLog.js'
import { buildOverlayMovie } from './overlayMovie.js'
```

把 `encodeMarkedMp4` 改成可叠透明视频，并可选择是否再画「AI生成」：

```javascript
function encodeMarkedMp4(source, dest, { overlayFile = '', mark = true } = {}) {
  const ffmpeg = ffmpegPath()
  const filter = mark ? drawFilter() : ''
  if (!ffmpeg || (mark && !filter) || !fs.existsSync(source)) return false
  if (overlayFile && !fs.existsSync(overlayFile)) return false
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const args = ['-y', '-hide_banner', '-loglevel', 'error', '-i', source]
  if (overlayFile) args.push('-i', overlayFile)
  args.push('-map', '0:v:0', '-map', '0:a:0?')
  if (overlayFile && filter) {
    args.push('-filter_complex', `[0:v][1:v]overlay=0:0:eof_action=repeat[base];[base]${filter}[v]`, '-map', '[v]')
  } else if (overlayFile) {
    args.push('-filter_complex', '[0:v][1:v]overlay=0:0:eof_action=repeat[v]', '-map', '[v]')
  } else {
    args.push('-vf', filter)
  }
  args.push(
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-movflags', '+faststart',
    '-f', 'mp4', temp,
  )
  const result = spawnSync(ffmpeg, args, { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return false
  }
  try {
    if (fs.existsSync(dest) && path.resolve(dest) !== path.resolve(source)) fs.rmSync(dest)
    if (path.resolve(dest) === path.resolve(source)) {
      const swap = `${dest}.swap.mp4`
      fs.renameSync(temp, swap)
      fs.rmSync(dest)
      fs.renameSync(swap, dest)
    } else {
      fs.renameSync(temp, dest)
    }
  } catch {
    try { fs.rmSync(temp, { force: true }) } catch { /* 改名失败时丢掉半成品 */ }
    return false
  }
  return true
}
```

当 `dest === source` 时，先写 `.tmp.mp4`，成功后再替换原文件。现有 `burnAiMark` 对 mp4 就是这种原地覆盖，保持这个行为。

增加：

```javascript
function sidecarState(videoPath) {
  const sidecar = overlayPathFor(videoPath)
  if (!fs.existsSync(sidecar)) return { kind: 'none' }
  const timeline = readOverlayTimeline(videoPath)
  if (!timeline) return { kind: 'bad' }
  return { kind: 'ok', timeline }
}

async function encodeWithOptionalOverlay(source, dest, { avatarDir = '', mark = true } = {}) {
  const sidecar = sidecarState(source)
  if (sidecar.kind === 'none') return encodeMarkedMp4(source, dest, { mark })
  if (sidecar.kind === 'bad') return false
  const overlayFile = `${dest}.overlay.mov`
  try {
    const built = await buildOverlayMovie({ videoPath: source, timeline: sidecar.timeline, dest: overlayFile, avatarDir })
    if (!built) return false
    return encodeMarkedMp4(source, dest, { overlayFile, mark })
  } finally {
    try { fs.rmSync(overlayFile, { force: true }) } catch { /* 临时叠层视频可以下次覆盖 */ }
  }
}
```

`convertFinishedFlvs` 和 `markFinishedRecordings` 改成 `async`，并接收 `avatarDir`。`index.js` 和测试里改为 `await`。

`convertFinishedFlvs` 循环改为：

```javascript
export async function convertFinishedFlvs({ recordDir, catalog, skipIds = [], avatarDir = '' }) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let converted = 0
  for (const id of files) {
    if (!id.toLowerCase().endsWith('.flv') || skip.has(id)) continue
    const flv = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(flv) || fs.statSync(flv).size === 0) continue
    } catch {
      continue
    }
    const mp4Id = id.slice(0, -4) + '.mp4'
    const mp4 = path.join(root, ...mp4Id.split('/'))
    const sidecar = sidecarState(flv)
    if (sidecar.kind === 'bad') continue
    if (looksLikeMp4(mp4)) {
      if (sidecar.kind === 'ok' && !catalog.hasLiveOverlay?.(mp4Id)) {
        const mark = !catalog.hasAiMark?.(mp4Id)
        if (!await encodeWithOptionalOverlay(mp4, mp4, { avatarDir, mark })) continue
      } else if (!catalog.hasAiMark?.(mp4Id) && !burnAiMark(mp4)) continue
    } else if (sidecar.kind === 'ok') {
      if (!await encodeWithOptionalOverlay(flv, mp4, { avatarDir, mark: true })) continue
    } else if (!remuxFlvToMp4(flv)) continue
    try {
      catalog.replaceId(id, mp4Id)
      catalog.setAiMark(mp4Id)
      if (sidecar.kind === 'ok') catalog.setLiveOverlay(mp4Id)
      const overlayFrom = overlayPathFor(flv)
      const overlayTo = overlayPathFor(mp4)
      if (fs.existsSync(overlayFrom) && overlayFrom !== overlayTo && !fs.existsSync(overlayTo)) {
        fs.renameSync(overlayFrom, overlayTo)
      }
      fs.rmSync(flv)
      converted += 1
    } catch {
      /* 清单没改成就留下 FLV，回放库继续列出原文件 */
    }
  }
  return converted
}
```

`markFinishedRecordings` 循环改为：

```javascript
export async function markFinishedRecordings({ recordDir, catalog, skipIds = [], avatarDir = '' }) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let marked = 0
  for (const id of files) {
    if (skip.has(id) || id.toLowerCase().endsWith('.flv')) continue
    const source = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(source) || fs.statSync(source).size === 0) continue
    } catch {
      continue
    }
    const sidecar = sidecarState(source)
    if (sidecar.kind === 'bad') continue
    const needsOverlay = sidecar.kind === 'ok' && !catalog.hasLiveOverlay?.(id)
    const needsMark = !catalog.hasAiMark?.(id)
    if (!needsOverlay && !needsMark) continue
    const mp4Id = id.toLowerCase().endsWith('.mp4') ? id : id.replace(/\.[^.]+$/, '.mp4')
    const dest = path.join(root, ...mp4Id.split('/'))
    const ok = needsOverlay
      ? await encodeWithOptionalOverlay(source, dest, { avatarDir, mark: needsMark })
      : encodeMarkedMp4(source, dest)
    if (!ok) continue
    try {
      if (mp4Id !== id) {
        catalog.replaceId(id, mp4Id)
        fs.rmSync(source, { force: true })
      }
      catalog.setAiMark(mp4Id)
      if (needsOverlay || catalog.hasLiveOverlay?.(id)) catalog.setLiveOverlay(mp4Id)
      marked += 1
    } catch {
      /* 清单没写上就下次再补 */
    }
  }
  return marked
}
```

`burnAiMark` 和 `remuxFlvToMp4` 继续只烧「AI生成」，给没有时间线的路径使用。

把 `recordMp4.test.js` 里所有 `convertFinishedFlvs` / `markFinishedRecordings` 调用改成 `await`，并把对应 `test(...)` 改成 `async`。`remuxFlvToMp4` 测试不用改。

- [ ] **Step 5: Run test to verify it passes**

Run: `node --test test/recordMp4.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS. Overlay conversion of the 1-second sample may take several seconds because it paints 10 frames.

If `regionHasDark` fails on the 160x120 sample, extract one frame and confirm the caption card is painted; then correct only the sample rectangle. Do not drop the overlay requirement.

---

### Task 7: 开播接线

**Files:**
- Modify: `server/src/index.js`
- Modify: `server/test/recordMp4.test.js` only if a startup scan assertion is needed; existing startup behavior is covered by Task 6.

**Interfaces:**
- Consumes: `createLiveOverlayLog`, `createLiveOverlayCapture`, `shouldSaveLive`, `attachHub({ onPublish })`, async `convertFinishedFlvs` / `markFinishedRecordings`
- Produces: official recorded lives write a timeline; idle archives then converts; tools lives and unsaved lives do not start the log; gifts and removals reach the timeline.

- [ ] **Step 1: Write the failing wiring check**

在 `server/src/index.js` 改完之前，用现有启动扫描不会写时间线。本任务的失败标准是：`index.js` 仍同步调用 `convertFinishedFlvs`，且没有 `createLiveOverlayCapture`。先改测试文件 `server/test/liveOverlayCapture.test.js`，追加一个只读源码的检查，避免为了接线去拉起整台 `index.js`：

```javascript
test('the live server starts overlay capture for official recorded broadcasts', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('createLiveOverlayCapture'), true)
  assert.equal(source.includes('overlayCapture.onRoomEvent'), true)
  assert.equal(source.includes('overlayCapture.onGift'), true)
  assert.equal(source.includes('onPublish:'), true)
  assert.equal(source.includes('await convertFinishedFlvs'), true)
  assert.equal(source.includes('await markFinishedRecordings'), true)
  assert.equal(source.includes("store.liveSource() !== 'tools'"), true)
})
```

这个检查在实现前失败，因为它查找的字符串还不存在。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/liveOverlayCapture.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: FAIL on the new source check.

- [ ] **Step 3: Wire index.js**

在 `server/src/index.js` 增加导入：

```javascript
import { createLiveOverlayLog } from './liveOverlayLog.js'
import { createLiveOverlayCapture } from './liveOverlayCapture.js'
```

把启动扫描改成：

```javascript
const avatarsDir = path.join(root, 'data', 'avatars')
await convertFinishedFlvs({ recordDir, catalog, avatarDir: avatarsDir })
await markFinishedRecordings({ recordDir, catalog, avatarDir: avatarsDir })
```

`index.js` 已是顶层 `await startRelay`，可以继续顶层 `await`。

在 `catalog` 创建之后、`room.subscribe` 之前加入：

```javascript
const overlayLog = createLiveOverlayLog({ recordDir })
const overlayCapture = createLiveOverlayCapture({ log: overlayLog })
function shouldCaptureOverlay() {
  return store.liveSource() !== 'tools' && shouldSaveLive({
    schedule: store.loadSchedule(),
    liveSource: store.liveSource(),
    now: new Date(),
  })
}
```

把头像目录变量放到 `createAvatarStore` 使用的同一路径。现在文件里是：

```javascript
const avatars = createAvatarStore({ dir: path.join(root, 'data', 'avatars') })
```

改成使用 `avatarsDir`。

把 `room.subscribe` 改成先记录叠层事件：

```javascript
room.subscribe((event) => {
  overlayCapture.onRoomEvent(event)
  if (event.type === 'session.closed') store.holdLiveAfterLimit(event.reason)
  if (event.type !== 'live.state') return
  ...
  if (event.status === 'live' && !broadcastOpen) {
    broadcastOpen = true
    broadcastStartedAt = Date.now()
    resetSessionStats()
    store.beginBroadcast(new Date())
    capturePeak()
    if (shouldCaptureOverlay()) {
      overlayCapture.start({ streamKey: store.loadGuhwoo().streamKey, startedAt: broadcastStartedAt })
    }
  }
  if (event.status === 'idle' && broadcastOpen) {
    overlayCapture.stop()
    broadcastOpen = false
    ...
    catalog.archiveFinished({ streamKey, roleId, since: broadcastStartedAt })
    void convertFinishedFlvs({ recordDir, catalog, avatarDir: avatarsDir }).then(() => (
      markFinishedRecordings({ recordDir, catalog, avatarDir: avatarsDir })
    ))
    broadcastStartedAt = 0
  }
})
```

关播转换保持不阻塞房间回到 idle。启动扫描用 `await`，避免服务刚起来时回放还是未烧叠层的 FLV。

`attachHub` 增加：

```javascript
  onPublish: (event) => overlayCapture.onPublish(event),
```

礼物广播：

```javascript
broadcastGift = (event) => {
  overlayCapture.onGift(event)
  hub.broadcast(event)
}
```

把原来的 `broadcastGift = hub.broadcast` 换成上面这段。`createFunloomShop` 已经拿到 `broadcast: (event) => broadcastGift(event)`，所以礼物会进入时间线。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test test/*.test.js`

Working directory: `D:\workspace\project\p20261217\server`

Expected: PASS, including the existing AI-mark tests and the new overlay tests.

- [ ] **Step 5: Confirm replay pages still have no live overlay chrome**

这是服务端烧录，观众页直播间继续用现有 `#caption`、`#screen`、`#danmaku-track`。回放播放器 `#replay-player` 本来就没有这些节点。不改 `client/src/watch.ts`。若本地观众页已在跑，打开回放确认画面里能看到烧进去的字，页面上没有第二层公屏。没有现成回放时，以 Task 6 的帧检查为准。

---

## Self-review notes

- Spec「正式直播写时间线」：Task 1、3、7。
- Spec「公屏/回复/礼物/弹幕字段」：Task 3、4。
- Spec「按直播页烧录」：Task 5、6。
- Spec「旧回放只烧 AI生成」：Task 6 无时间线用例。
- Spec「失败保留原文件」：Task 6 损坏时间线用例。
- Spec「aiMark 与 liveOverlay 分开，后补时间线要重烧」：Task 2、6。
- Spec「归档后按同名时间线查找」：Task 2 移动 sidecar，Task 6 按录像路径读取。
- 举报记录没有接入时间线。
- 客户端回放页不加第二层 UI。
