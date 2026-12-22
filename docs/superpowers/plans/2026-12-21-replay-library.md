# 回放库、角色关播回放与排期录制 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 管理后台按角色保存、分类、重命名和删除直播回放；角色关播回放列出该角色全部视频；每条排期可单独开关录制。

**Architecture:** 媒体服务仍先把正式流写到 `data/recordings/live/<streamKey>/`。录制结束后，`recordingCatalog` 把完整文件移到 `data/recordings/roles/<roleId>/`，清单写在该目录的 `index.json`。旧文件留在原路径，回放库显示为「未分类」。排期开播看 `plan.recordReplay`；立即开播和临时开播仍看全局 `saveVideo`。观众关播页只播放当前正式角色且已显示的回放。

**Tech Stack:** Node、`node:test`、现有 `createRecordingCatalog`、`createConfigStore`、`node-media-server`、`admin.ts`、Vite。

## Global Constraints

- 正式直播仍由现有媒体服务落盘。媒体服务按推流路径写文件，所以先写到临时目录 `data/recordings/live/<streamKey>/`。
- 一场录制结束且文件完整后，服务把文件移到该角色目录：`data/recordings/roles/<roleId>/<timestamp>.flv`。
- 手动上传直接写入同一个角色目录。上传文件保留原扩展名，文件名使用上传时间戳，避免覆盖。
- 每个角色目录旁保存清单 `data/recordings/roles/<roleId>/index.json`，记录每条回放的标题、来源（`record` 或 `upload`）、是否显示、开始时间、时长。
- 旧录像没有角色信息，继续留在原来的 `live/<streamKey>/`。回放库把它们归到「未分类」。未分类的标题和显示状态继续使用现有 `data/recordingChoices.json`。
- 角色直播测试走测试推流，不进入回放库。
- Tools 临时开播没有角色，录下来的文件进入「未分类」。
- 删除角色时不删除该角色回放目录。回放库把这些文件显示为「已删除角色」。
- 删除单条回放会去掉对应文件和清单记录。
- 管理后台新增「回放库」页签。「基础」页去掉「已录制视频」列表。全局「开启保存视频」保留，只用于立即开播和临时开播。
- 新录制和新上传默认不显示。标题最多 32 字。留空时界面显示录制或上传时间。
- 角色编辑里的「关播回放」列出该角色目录中的全部视频，包括录制和手动上传。角色页的改动直接改该角色目录和清单，不再把回放标题和时长写进角色卡。
- 角色卡上原有的 `replays` 字段不再作为关播回放来源。已有角色卡里的旧 `replays` 条目没有对应视频文件，不迁入回放库。
- 观众关播页只列出当前正式角色、且已设为显示的视频。当前正式角色就是观众页正在展示的那位主播。未分类、其他角色、未点显示的视频都不出现。
- 新增或编辑排期时增加「开启录制回放」，默认关闭。已有排期没有这个字段时，按关闭处理。
- 排期开播只看这条排期的「开启录制回放」。立即开播、角色临时开播、Tools 临时开播仍看基础页的全局「开启保存视频」。
- 立即开播和角色临时开播录完后，文件进入当时开播角色的目录。Tools 临时开播录完后，文件进入「未分类」。角色直播测试不录制。
- 排期开播过程中修改该排期的录制开关，保存后立即生效：打开则开始录当前这场，关闭则停止当前录制。全局开关不再决定排期场次是否录制。
- 上传只接受 `mp4`、`webm`、`flv`、`mov`。格式不对或文件过大时拒绝，并提示原因。单条上传上限 200MB。
- 录制结束后移动失败时，文件留在临时目录，回放库把它列在「未分类」，并保留原文件。
- 回放路径必须落在回放目录内，不能跳出到其他文件夹。
- 自动测试不连接真实 Guhwoo，也不开启真实付费直播。
- 用户没有要求时不要提交 git。

---

## File structure

- `server/src/recordingCatalog.js`：扫描角色目录和未分类文件；清单读写；归档、上传、重命名、显示、删除；按当前角色给出公开回放。
- `server/src/recording.js`：继续判断是否对当前正式流开录。
- `server/src/broadcastSchedule.js`：排期增加 `recordReplay`。
- `server/src/configStore.js`：读写 `recordReplay`；提供当前正式角色 id。
- `server/src/http.js`：回放库分组接口、角色上传、管理预览、观众只看当前角色已显示回放。
- `server/src/index.js`：按排期或全局开关决定录制；关播后归档到角色目录。
- `server/src/relay.js`：`sync()` 继续按 `shouldRecord()` 开关当前正式流录制。
- `server/test/recordingCatalog.test.js`：目录、归档、上传、公开过滤。
- `server/test/broadcastSchedule.test.js`：`recordReplay` 默认关闭。
- `server/test/recording.test.js`：排期开关与全局开关分工。
- `client/src/api.js`：回放库、上传、角色回放请求。
- `client/admin.html`、`client/src/admin.ts`、`client/src/styles.css`：回放库页签、角色关播回放、排期录制开关。
- `client/src/watch.ts`：上传的 `mp4`/`webm`/`mov` 用普通 video 播放，`flv` 继续走现有播放器。
- `client/test/watchMarkup.test.js`、`client/test/api.test.js`：页面结构和请求。

### Task 1: 回放目录、清单和未分类

**Files:**
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: 现有 `createRecordingCatalog({ recordDir, choicesFile })`、`readJson`、`writeJsonAtomic`
- Produces:
  - `catalog.list()`：全部回放，每条含 `id`、`roleId`、`group`（`role` | `uncategorized` | `deleted`）、`source`（`record` | `upload`）、`startedAt`、`size`、`seconds`、`title`、`shown`
  - `catalog.library(roles)`：`{ groups: [{ id, name, kind, recordings }] }`。`roles` 为 `[{ id, name }]`。没有文件的「未分类」「已删除角色」不出现
  - `catalog.listRole(roleId)`：该角色目录中的回放
  - `catalog.setShown(id, shown)`、`catalog.setTitle(id, title)`、`catalog.remove(id)`：角色文件写 `index.json`，未分类继续写 `recordingChoices.json`
  - `catalog.fileForPublic(id, roleId)`：仅当文件属于该 `roleId` 且 `shown === true`
  - `catalog.fileForAdmin(id)`：管理员可读取未显示文件
  - `catalog.publicReplays(roleId)`：该角色已显示回放，含 `url`、`startedAt`、`title`、`seconds`、`kind`（`flv` 或 `file`）

- [ ] **Step 1: Write the failing test**

在 `server/test/recordingCatalog.test.js` 末尾追加：

```js
test('role folders list separately from leftover live files, and public playback needs the current role', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const leftover = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  const roleFile = path.join(recordDir, 'roles', 'roleA', '1700000001000.flv')
  fs.mkdirSync(path.dirname(leftover), { recursive: true })
  fs.mkdirSync(path.dirname(roleFile), { recursive: true })
  fs.writeFileSync(leftover, 'flv')
  fs.writeFileSync(roleFile, 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const library = catalog.library([{ id: 'roleA', name: '豆包' }])
  assert.equal(library.groups[0].name, '豆包')
  assert.equal(library.groups[0].recordings[0].id, 'roles/roleA/1700000001000.flv')
  assert.equal(library.groups[0].recordings[0].shown, false)
  assert.equal(library.groups[1].name, '未分类')
  assert.equal(library.groups[1].recordings[0].id, 'live/room/1700000000000.flv')
  catalog.setShown('roles/roleA/1700000001000.flv', true)
  catalog.setTitle('roles/roleA/1700000001000.flv', '开场')
  assert.equal(catalog.publicReplays('roleA')[0].title, '开场')
  assert.equal(catalog.publicReplays('roleB').length, 0)
  assert.equal(catalog.fileForPublic('roles/roleA/1700000001000.flv', 'roleB'), null)
  assert.equal(catalog.fileForAdmin('roles/roleA/1700000001000.flv'), path.resolve(roleFile))
  const deleted = catalog.library([])
  assert.equal(deleted.groups.some((group) => group.name === '已删除角色'), true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: FAIL with `catalog.library is not a function`

- [ ] **Step 3: Write minimal implementation**

把 `server/src/recordingCatalog.js` 换成能扫描 `roles/<roleId>/` 和旧 `live/` 文件的实现。保留现有 `resolveSafe`、`flvSeconds`、路径穿越拒绝。角色清单读写示例：

```js
function roleIndexPath(roleId) {
  return path.join(root, 'roles', roleId, 'index.json')
}

function readRoleIndex(roleId) {
  const value = readJson(roleIndexPath(roleId), { items: {} })
  return value.items && typeof value.items === 'object' ? value.items : {}
}

function writeRoleIndex(roleId, items) {
  fs.mkdirSync(path.join(root, 'roles', roleId), { recursive: true })
  writeJsonAtomic(roleIndexPath(roleId), { items })
}
```

`walk` 继续收集 `.flv`，并同时收集角色目录中的 `.mp4`、`.webm`、`.mov`。`id` 使用相对 `recordDir` 的 posix 路径。`roles/<roleId>/index.json` 不当成视频。`library(roles)` 按传入角色顺序建组，剩余仍有文件的角色目录归入「已删除角色」，`live/` 下文件归入「未分类」。`setTitle` 超过 32 字继续抛 `标题不能超过 32 个字`。`publicReplays(roleId)` 只返回该角色 `shown` 为 true 的条目；扩展名是 `.flv` 时 `kind` 为 `flv`，否则为 `file`。`fileForPublic(id)` 的旧单参数调用改为必须传入当前角色 id。`remove(id)` 遇到仍在写入、大小为 0 的 `live/` 文件时抛 `录像正在使用，暂时不能删除`。`resolveSafe` 继续拒绝 `..`、绝对路径和反斜杠。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: 新测试 PASS。旧测试若仍调用 `publicReplays()` 或 `fileForPublic(id)`，先改成传入角色或未分类 id，使未分类文件默认不进入公开列表。旧测试「a recording stays out of the replay area until it is shown」里，未分类文件即使 `shown` 为 true，`publicReplays('roleA')` 也必须是空数组。

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 2: 录制结束后归档到角色目录

**Files:**
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: Task 1 的 `catalog.list()`、角色目录和 `index.json`
- Produces:
  - `catalog.archiveFinished({ streamKey, roleId })`：把 `live/<streamKey>/` 下已完成的 `.flv` 移到角色目录；`roleId` 为空时留在未分类
  - 移动失败时文件留在原路径，返回后 `list()` 仍能看到该未分类文件
  - 归档后的新文件 `shown` 为 false，`source` 为 `record`

- [ ] **Step 1: Write the failing test**

```js
test('finished live files move into the role folder and stay uncategorized when the move fails', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const source = path.join(recordDir, 'live', 'room', '1700000002000.flv')
  fs.mkdirSync(path.dirname(source), { recursive: true })
  fs.writeFileSync(source, 'flv-bytes')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleA' })
  assert.equal(fs.existsSync(source), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000002000.flv')), true)
  assert.equal(catalog.listRole('roleA')[0].shown, false)
  assert.equal(catalog.listRole('roleA')[0].source, 'record')

  const stuck = path.join(recordDir, 'live', 'room', '1700000003000.flv')
  fs.writeFileSync(stuck, 'flv-bytes')
  fs.mkdirSync(path.join(recordDir, 'roles', 'roleB'), { recursive: true })
  fs.writeFileSync(path.join(recordDir, 'roles', 'roleB', '1700000003000.flv'), 'taken')
  catalog.archiveFinished({ streamKey: 'room', roleId: 'roleB' })
  assert.equal(fs.existsSync(stuck), true)
  assert.equal(catalog.library([]).groups.find((group) => group.kind === 'uncategorized').recordings.some((item) => item.id === 'live/room/1700000003000.flv'), true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: FAIL with `catalog.archiveFinished is not a function`

- [ ] **Step 3: Write minimal implementation**

```js
archiveFinished({ streamKey, roleId }) {
  const dir = path.join(root, 'live', String(streamKey || ''))
  if (!streamKey || !fs.existsSync(dir)) return this.list()
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.flv')) continue
    const from = path.join(dir, name)
    if (!roleId) continue
    const destDir = path.join(root, 'roles', roleId)
    const dest = path.join(destDir, name)
    try {
      fs.mkdirSync(destDir, { recursive: true })
      if (fs.existsSync(dest)) throw new Error('exists')
      fs.renameSync(from, dest)
      const items = readRoleIndex(roleId)
      items[name] = { title: '', shown: false, source: 'record', startedAt: new Date(Number(path.basename(name, '.flv')) || Date.now()).toISOString() }
      writeRoleIndex(roleId, items)
    } catch {
      /* 留在临时目录，回放库列为未分类 */
    }
  }
  return this.list()
}
```

只移动大小已经稳定的完整文件：若 `stat.size` 为 0，跳过。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 3: 角色目录手动上传

**Files:**
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: Task 1 的角色目录和 `index.json`
- Produces:
  - `catalog.upload(roleId, { filename, bytes })`：写入 `roles/<roleId>/<timestamp>.<ext>`，`source` 为 `upload`，`shown` 为 false
  - 扩展名不是 `mp4`、`webm`、`flv`、`mov` 时抛 `只接受 mp4、webm、flv、mov`
  - `bytes.length` 大于 `200 * 1024 * 1024` 时抛 `视频需小于 200MB`
  - 缺少 `roleId` 或角色目录无法创建时抛错

- [ ] **Step 1: Write the failing test**

```js
test('manual upload lands in the role folder and stays hidden', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const saved = catalog.upload('roleA', { filename: '开场.mp4', bytes: Buffer.from('mp4-bytes') })
  assert.equal(saved.source, 'upload')
  assert.equal(saved.shown, false)
  assert.match(saved.id, /^roles\/roleA\/\d+\.mp4$/)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  assert.throws(() => catalog.upload('roleA', { filename: 'note.txt', bytes: Buffer.from('x') }), /mp4/)
  assert.throws(() => catalog.upload('roleA', { filename: 'big.mp4', bytes: Buffer.alloc(200 * 1024 * 1024 + 1) }), /200MB/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: FAIL with `catalog.upload is not a function`

- [ ] **Step 3: Write minimal implementation**

```js
upload(roleId, { filename, bytes }) {
  const ext = path.extname(String(filename || '')).slice(1).toLowerCase()
  if (!['mp4', 'webm', 'flv', 'mov'].includes(ext)) throw httpError(400, '只接受 mp4、webm、flv、mov')
  if (!Buffer.isBuffer(bytes) || bytes.length > 200 * 1024 * 1024) throw httpError(400, '视频需小于 200MB')
  if (!roleId || roleId.includes('..') || roleId.includes('/') || roleId.includes('\\')) throw httpError(400, '角色不正确')
  const name = `${Date.now()}.${ext}`
  const dir = path.join(root, 'roles', roleId)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, name), bytes)
  const items = readRoleIndex(roleId)
  items[name] = { title: '', shown: false, source: 'upload', startedAt: new Date().toISOString() }
  writeRoleIndex(roleId, items)
  return this.listRole(roleId).find((item) => item.id === `roles/${roleId}/${name}`)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 4: 排期保存 recordReplay

**Files:**
- Modify: `server/src/broadcastSchedule.js`
- Modify: `server/test/broadcastSchedule.test.js`
- Modify: `server/test/configStore.test.js`

**Interfaces:**
- Consumes: 现有 `normalizePlans(input, options)`
- Produces: 每条排期多一个 `recordReplay` 布尔值。缺省或非 `true` 时为 `false`

- [ ] **Step 1: Write the failing test**

在 `server/test/broadcastSchedule.test.js` 追加：

```js
test('plans record replay only when the flag is true', () => {
  const [closed, opened] = normalizePlans([
    { id: 'plana', kind: 'once', roleId: 'roleA', date: '2026-12-22', startTime: '19:00', endTime: '21:00', enabled: true },
    { id: 'planb', kind: 'weekly', roleId: 'roleA', weekdays: [1], startTime: '19:00', endTime: '21:00', enabled: true, recordReplay: true },
  ])
  assert.equal(closed.recordReplay, false)
  assert.equal(opened.recordReplay, true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/broadcastSchedule.test.js`

Expected: FAIL with `undefined !== false`

- [ ] **Step 3: Write minimal implementation**

在 `normalizePlans` 返回对象中加入：

```js
const recordReplay = item?.recordReplay === true
return { id, kind, roleId, date, weekdays, startTime, endTime, endsNextDay, enabled, recordReplay }
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/broadcastSchedule.test.js server/test/configStore.test.js`

Expected: PASS。若已有断言用 `deepEqual` 比较整条 plan，把 `recordReplay: false` 补进期望值。

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 5: 按排期或全局开关决定是否录制

**Files:**
- Create: `server/src/recordPolicy.js`
- Modify: `server/src/index.js`
- Modify: `server/test/recording.test.js`

**Interfaces:**
- Consumes: `store.loadSchedule()`、`store.liveSource()`、`activeOverride`、`currentPlan`
- Produces:
  - `shouldSaveLive({ schedule, liveSource, now })`：Tools 或临时开播看 `schedule.saveVideo`；否则若存在当前排期，看 `plan.recordReplay === true`；否则看 `schedule.saveVideo`
  - `index.js` 里 `shouldRecord` 改为调用该函数
  - `relay.sync()` 仍在保存排期后按新规则开关当前正式流录制

- [ ] **Step 1: Write the failing test**

在 `server/test/recording.test.js` 追加：

```js
import { shouldSaveLive } from '../src/recordPolicy.js'

test('scheduled lives follow the plan flag, and manual lives follow the global switch', () => {
  const now = new Date('2026-12-21T12:00:00+08:00')
  const plan = { id: 'plana', kind: 'once', roleId: 'roleA', date: '2026-12-21', startTime: '00:00', endTime: '23:59', enabled: true, recordReplay: false }
  const schedule = { saveVideo: true, timezone: 'Asia/Shanghai', plans: [plan], tempLive: null, skipMarks: [] }
  assert.equal(shouldSaveLive({ schedule, liveSource: 'role', now }), false)
  assert.equal(shouldSaveLive({ schedule: { ...schedule, plans: [{ ...plan, recordReplay: true }] }, liveSource: 'role', now }), true)
  assert.equal(shouldSaveLive({
    schedule: { ...schedule, saveVideo: true, tempLive: { source: 'role', roleId: 'roleA', startAt: '2026-12-21T11:00', endAt: '2026-12-21T13:00', stopped: false } },
    liveSource: 'role',
    now,
  }), true)
  assert.equal(shouldSaveLive({
    schedule: { ...schedule, saveVideo: false, tempLive: { source: 'tools', roleId: '', startAt: '2026-12-21T11:00', endAt: '2026-12-21T13:00', stopped: false } },
    liveSource: 'tools',
    now,
  }), false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recording.test.js`

Expected: FAIL with `Cannot find module '../src/recordPolicy.js'`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/recordPolicy.js`：

```js
import { activeOverride, currentPlan } from './broadcastSchedule.js'

export function shouldSaveLive({ schedule, liveSource, now }) {
  if (liveSource === 'tools' || activeOverride(schedule, now)) return schedule?.saveVideo === true
  const plan = currentPlan(schedule, now)
  if (plan) return plan.recordReplay === true
  return schedule?.saveVideo === true
}
```

修改 `server/src/index.js`：

```js
import { shouldSaveLive } from './recordPolicy.js'
```

```js
shouldRecord: () => shouldSaveLive({
  schedule: store.loadSchedule(),
  liveSource: store.liveSource(),
  now: new Date(),
}),
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recording.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 6: 关播后归档，并接上回放 HTTP 接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/src/configStore.js`
- Modify: `server/test/recordingCatalog.test.js`
- Modify: `server/test/httpConfig.test.js`

**Interfaces:**
- Consumes: Task 1–3 的 catalog 方法；`store.listRoles()`；当前激活角色
- Produces:
  - `store.activeRoleId()`：当前正式角色 id，没有则 `''`
  - `GET /api/admin/recordings` 返回 `catalog.library(store.listRoles().roles.map(...))`
  - `GET /api/admin/roles/:id/recordings` 返回 `{ recordings: catalog.listRole(id) }`
  - `POST /api/admin/roles/:id/recordings` 读取原始视频字节并 `catalog.upload`
  - `PUT/DELETE /api/admin/recordings/:id` 继续改标题、显示、删除，返回最新 `library`
  - `GET /api/admin/recordings/file/:id` 用 `fileForAdmin` 输出视频，未显示也可看
  - `GET /media/recordings/:id` 改用 `fileForPublic(id, store.activeRoleId())`
  - `presentLive` 的 `replays` 改为 `catalog.publicReplays(store.activeRoleId())`
  - 正式直播从非 idle 回到 idle 时调用 `catalog.archiveFinished({ streamKey, roleId })`。Tools 场 `roleId` 传 `''`

- [ ] **Step 1: Write the failing test**

更新 `server/test/recordingCatalog.test.js` 里 `recording routes open without a token and the public file follows the replay switch`：未分类文件即使设为显示，`/api/live` 的 `replays` 也必须是空数组。再追加：

```js
test('admin library groups role files and viewers only see the active role shown clips', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const role = store.createRole().roles[0]
  store.saveRole(role.id, {
    hostName: '豆包',
    image: 'https://example.com/a.png',
    description: '外貌',
    voice: '声音',
    persona: '人设',
    published: true,
  })
  store.activateRole(role.id)
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.upload(role.id, { filename: '开场.mp4', bytes: Buffer.from('mp4-bytes') })
  const id = catalog.listRole(role.id)[0].id
  const base = await listen(createApp({
    store,
    catalog,
    adminToken: 'secret',
    allowedOrigins: ['http://localhost:5173'],
    room: { getState: () => ({ status: 'idle', sessionId: null, playbackUrl: null }) },
    voices: async () => [],
  }))
  const library = await (await fetch(base + '/api/admin/recordings')).json()
  assert.equal(library.groups[0].recordings[0].id, id)
  assert.equal((await (await fetch(base + '/api/live')).json()).replays.length, 0)
  await fetch(base + `/api/admin/recordings/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { authorization: 'Bearer secret', 'content-type': 'application/json' },
    body: JSON.stringify({ shown: true }),
  })
  const live = await (await fetch(base + '/api/live')).json()
  assert.equal(live.replays[0].kind, 'file')
  const adminFile = await fetch(base + `/api/admin/recordings/file/${encodeURIComponent(id)}`)
  assert.equal(adminFile.status, 200)
  const uploaded = await fetch(base + `/api/admin/roles/${encodeURIComponent(role.id)}/recordings`, {
    method: 'POST',
    headers: { authorization: 'Bearer secret', 'content-type': 'video/mp4', 'x-filename': '第二段.mp4' },
    body: Buffer.from('more-bytes'),
  })
  assert.equal(uploaded.status, 200)
  assert.equal((await uploaded.json()).recordings.length, 2)
})
```

若 `saveRole` 必填字段与上面不一致，按 `server/test/configStore.test.js` 里现有发布角色写法补齐。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: FAIL，因为 `/api/admin/recordings` 仍返回 `{ recordings: [...] }`，或 `/api/live` 仍列出未分类回放。

- [ ] **Step 3: Write minimal implementation**

`configStore.js` 增加：

```js
activeRoleId() {
  return readCatalog().activeId || ''
},
```

`http.js` 的 `presentLive`：

```js
replays: catalog?.publicReplays?.(store.activeRoleId?.() || '') || [],
```

公开文件：

```js
const file = catalog?.fileForPublic(id, store.activeRoleId?.() || '')
```

管理列表：

```js
if (req.method === 'GET' && url.pathname === '/api/admin/recordings') {
  const roles = (store.listRoles().roles || []).map((role) => ({ id: role.id, name: role.name || role.hostName || '未命名' }))
  return send(res, 200, catalog?.library(roles) || { groups: [] })
}
```

上传读取原始 body，限制 200MB，文件名取 `x-filename`。`sendRecording` 按扩展名设置 `content-type`：`.flv` 仍为 `video/x-flv`，`.mp4` 为 `video/mp4`，`.webm` 为 `video/webm`，`.mov` 为 `video/quicktime`。

`index.js` 在现有 `room.subscribe` 里，正式场从直播回到 idle 时：

```js
const streamKey = store.loadGuhwoo().streamKey
const roleId = store.liveSource() === 'tools' ? '' : store.activeRoleId()
catalog.archiveFinished({ streamKey, roleId })
```

角色测试房的 idle 不调用归档。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordingCatalog.test.js server/test/httpConfig.test.js server/test/liveHttp.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 7: 管理后台回放库页签

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `client/src/styles.css`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `client/test/api.test.js`

**Interfaces:**
- Consumes: `GET /api/admin/recordings` 的 `{ groups }`；现有 `setRecordingTitle`、`showRecording`、`deleteRecording`
- Produces:
  - 页签 `#tab-library`、面板 `#panel-library`
  - `client().recordings()` 改为读取分组结果
  - 基础页不再渲染 `#saved-videos`

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```js
test('admin has a replay library tab and the basic page no longer lists recordings', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(admin, /id="tab-library"/)
  assert.match(admin, /回放库/)
  assert.match(admin, /id="panel-library"/)
  assert.equal(admin.includes('id="saved-videos"'), false)
  assert.match(script, /renderLibrary/)
  assert.match(script, /未分类/)
})
```

在 `client/test/api.test.js` 追加：

```js
test('recording library reads grouped admin recordings', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url) => {
    calls.push(url)
    return { ok: true, json: async () => ({ groups: [] }) }
  })
  await client.recordings()
  assert.equal(calls[0], 'http://localhost:3000/api/admin/recordings')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js client/test/api.test.js`

Expected: FAIL，`tab-library` 还不存在。

- [ ] **Step 3: Write minimal implementation**

`admin.html` 在「基础」后增加：

```html
<button type="button" id="tab-library" role="tab" aria-selected="false" aria-controls="panel-library">回放库</button>
```

```html
<div id="panel-library" role="tabpanel" hidden>
  <section class="replay-library">
    <h2>回放库</h2>
    <p class="mask" id="library-empty">还没有回放</p>
    <div id="library-groups"></div>
  </section>
</div>
```

删除基础页 `#saved-videos` 整块。`admin.ts` 增加 `tabLibrary`、`showConfig('library')`，`renderLibrary(groups)` 按组渲染角色名和每条回放的标题、时间、时长、大小、来源，以及保存标题、显示、删除。删除前调用 `window.confirm('删除这个录像？')`。空库显示「还没有回放」。来源文案：`record` 显示「录制」，`upload` 显示「上传」。预览地址用 `/api/admin/recordings/file/${encodeURIComponent(id)}`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js client/test/api.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 8: 角色关播回放改为读取角色目录

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `client/test/api.test.js`

**Interfaces:**
- Consumes: `GET/POST /api/admin/roles/:id/recordings`，以及 Task 7 的标题、显示、删除接口
- Produces:
  - `client().roleRecordings(roleId)`
  - `client().uploadRoleRecording(roleId, file)`
  - 打开角色时 `renderReplays()` 列出该角色全部回放
  - 上传、重命名、删除、显示立即请求服务器，不再写入角色卡 `replays`

- [ ] **Step 1: Write the failing test**

```js
test('role editor replay list loads recorded videos for that role', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const api = fs.readFileSync(new URL('../src/api.js', import.meta.url), 'utf8')
  assert.match(admin, /id="role-add-replay"/)
  assert.match(script, /roleRecordings/)
  assert.match(script, /uploadRoleRecording/)
  assert.equal(script.includes('replays: editorReplays'), false)
  assert.match(api, /\/api\/admin\/roles\/\$\{encodeURIComponent\(roleId\)\}\/recordings/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，脚本仍保存 `replays: editorReplays`

- [ ] **Step 3: Write minimal implementation**

`api.js` 增加：

```js
roleRecordings: (roleId) => request(`/api/admin/roles/${encodeURIComponent(roleId)}/recordings`),
uploadRoleRecording: (roleId, file) => request(`/api/admin/roles/${encodeURIComponent(roleId)}/recordings`, {
  method: 'POST',
  headers: { 'content-type': file.type || 'application/octet-stream', 'x-filename': file.name },
  body: file,
}),
```

`request()` 在 `body` 为 `Blob` 或 `File` 时不要强制 `content-type: application/json`，也不要 `JSON.stringify`。

`openRole` 改为：

```js
const body = await client().roleRecordings(id)
editorReplays = body.recordings || []
renderReplays()
```

`renderReplays` 显示标题、时长、来源，以及显示、重命名、删除。删除前调用 `window.confirm('删除这个录像？')`。上传走 `uploadRoleRecording`。`saveRoleCard` 不再提交 `replays`。`#role-replay-file` 的 `accept` 改为 `video/mp4,video/webm,video/x-flv,video/quicktime,.mp4,.webm,.flv,.mov`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js client/test/api.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 9: 排期弹窗和列表显示录制开关

**Files:**
- Modify: `client/src/admin.ts`
- Modify: `client/admin.html`
- Modify: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 4 的 `plan.recordReplay`
- Produces: 新增/编辑排期保存 `recordReplay`；列表显示「录制」或「不录制」；默认不勾选

- [ ] **Step 1: Write the failing test**

```js
test('new schedules can turn replay recording on or off', () => {
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  assert.match(script, /recordReplay/)
  assert.match(script, /开启录制回放/)
  assert.match(admin, /<span>类型<\/span><span>日期\/重复<\/span><span>起止时间<\/span><span>角色卡<\/span><span>状态<\/span>/)
  assert.match(script, /plan.recordReplay \? '录制' : '不录制'/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，脚本里还没有 `开启录制回放`

- [ ] **Step 3: Write minimal implementation**

`RoomPlan` 增加 `recordReplay: boolean`。`openPlanEditor` 增加：

```js
const recordLabel = document.createElement('label')
recordLabel.className = 'role-check'
const recordInput = document.createElement('input')
recordInput.type = 'checkbox'
recordInput.dataset.field = 'record'
recordInput.checked = plan?.recordReplay === true
recordLabel.append(recordInput, document.createTextNode(' 开启录制回放'))
```

保存时：

```js
recordReplay: (roomDialogBody.querySelector('[data-field="record"]') as HTMLInputElement).checked,
```

排期表头在「状态」后增加「回放」。`renderRoomPlans` 增加一列：`plan.recordReplay ? '录制' : '不录制'`。同步改 `admin.html` 表头。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

### Task 10: 观众页播放已显示的角色回放

**Files:**
- Modify: `client/src/watch.ts`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: `/api/live` 的 `replays[].kind`
- Produces: `kind === 'file'` 时用原生 `video` 播放；`kind === 'flv'` 继续现有 FLV 播放

- [ ] **Step 1: Write the failing test**

```js
test('off-air replays play uploaded files with the native video element', () => {
  const script = fs.readFileSync(new URL('../src/watch.ts', import.meta.url), 'utf8')
  assert.match(script, /item.kind \|\| 'flv'/)
  assert.match(script, /clip.kind === 'file'/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，当前脚本把服务端回放一律标成 `kind: 'flv'`

- [ ] **Step 3: Write minimal implementation**

`showLobby` 映射改为：

```js
...((body.replays || []).map((item) => ({
  url: item.url,
  startedAt: item.startedAt || '',
  title: item.title || '',
  seconds: item.seconds || 0,
  kind: item.kind === 'file' ? 'file' as const : 'flv' as const,
}))),
```

播放分支保持：`clip.kind === 'flv'` 走 FLV 播放器，否则 `video.src = clip.url` 后 `video.play()`。

- [ ] **Step 4: Run the full test suite**

Run: `node --test server/test/*.test.js client/test/*.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

用户没有要求时跳过。

## Self-review

- 存储、未分类、已删除角色、归档失败：Task 1–2、Task 6
- 手动上传、默认不显示、格式和大小限制：Task 3、Task 6、Task 8
- 回放库页签、基础页去掉旧列表：Task 7
- 角色关播回放：Task 8
- 排期 `recordReplay`、全局开关分工、保存后立即生效：Task 4–5、Task 9
- 观众只看当前角色已显示回放，上传文件可播：Task 6、Task 10
- 角色测试不录、Tools 进未分类：Task 5–6
