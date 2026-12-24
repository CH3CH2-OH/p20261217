# 回放库导出与本地烧录页 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 回放库每条视频都能直接导出烧录文件；本地打开烧录页后导入并按队列逐条烧录；烧好的 MP4 下载后到正式服角色页上传并标成已烧录。

**Architecture:** `RECORD_BURN=0` 继续强制关闭正式服烧录。本地用基础页 `recordBurn` 控制烧录页和烧录接口。导出改为管理端按文件下载。本地烧录队列同一时间只跑一条，分段编码以便暂停后续烧。临时文件写到项目 `data/burn-tmp`，编码优先 `h264_nvenc`。

**Tech Stack:** 现有 Node 直播服务、`ffmpeg-static`、`@napi-rs/canvas`、`node:test`、管理后台 TypeScript 页面。

## Global Constraints

- 正式服用 `RECORD_BURN=0` 强制关闭烧录。基础页的「开启烧录」在正式服不生效，正式服后台也不显示「烧录」页签。
- 本地烧录环境读取基础页的「开启烧录」。打开后显示「烧录」页签；关闭后隐藏页签，烧录接口拒绝。
- 回放库每条视频都有「导出」。导出按文件直接下载：视频、同名 `.overlay.json` 时间线，以及时间线用到的头像。
- 没有时间线的旧录像、未分类残留，以及时间线已经不在的文件，仍然下载视频，并提示缺烧录元数据。
- 时间线在、但某个头像文件不在时，提示缺的是哪一张；已经能下载的文件照常下载。
- 导出覆盖角色目录、未分类和已删除角色下的全部回放，包括已经烧录的 MP4。
- 角色编辑页的关播回放不加导出按钮。现有本地导出命令保持原样。
- 烧录画面继续沿用现有范围：左上角「AI生成」、主播回复、公屏和 SC 弹幕。顶部房间栏、输入框、礼物按钮、充值、登录框、举报和礼物飘屏不烧。
- 有时间线的回放烧入上述直播叠层；没有时间线的只烧「AI生成」。
- 烧录页列出本地全部回放，显示烧录状态、进度，以及将要烧进去的内容清单。
- 烧录按队列进行，同一时间只烧一条。点开始后，按当前列表顺序入队。
- 暂停立刻停住当前这条，已完成的片段保留；恢复后从停下的进度继续。后面的条目继续排队。
- 删除去掉这条回放本身，视频、时间线和烧录任务一起清除。
- 烧录页可以导出该条的视频、时间线和头像，规则与回放库导出相同。
- 烧录页提供导入：选中下载下来的视频、时间线和头像，写入本地 `data/recordings` 和 `data/avatars` 后再烧。未分类文件进入本地未分类目录。
- 本地烧录临时文件写到项目所在的 D 盘工作目录。编码优先使用本机 RTX 3050 的 NVIDIA 硬件编码；硬件编码不可用时退回现有 CPU 编码。
- 本地烧好后，在烧录页下载 MP4。正式服角色页上传 MP4 后一律标成已烧录。原来的 FLV 在回放库手工删除。未点「显示」前，观众仍看不到。
- 导入缺视频时停下并指出缺的文件。烧录失败保留原文件和已完成片段。正式服上传失败不改原文件。
- 用户未要求时不提交 git。
- 用户未授权时不部署、不改线上服务器。

## File Structure

- Modify: `server/src/recordBurn.js` — `RECORD_BURN=0` 仍强制关闭；增加 `recordBurnAllowed({ env, schedule })`。
- Modify: `server/src/configStore.js` — 日程保存 `recordBurn`，缺省 `false`。
- Modify: `server/src/index.js` — 启动和关播不再自动烧完整库；把烧录开关和队列交给 HTTP。
- Modify: `server/src/http.js` — 导出清单、时间线和头像下载、烧录队列、导入、MP4 上传标已烧录、上传上限 512MB。
- Modify: `server/src/recordPack.js` — 按任意回放编号收集导出文件，不再只看待烧录列表。
- Create: `server/src/recordExport.js` — 生成单条导出清单。
- Create: `server/src/recordBurnQueue.js` — 队列、暂停、恢复、分段进度落盘。
- Modify: `server/src/recordMp4.js` — D 盘临时目录、NVENC、可中断分段编码。
- Modify: `server/src/overlayMovie.js` — 临时帧目录可指定，支持按时间段出帧。
- Modify: `server/src/recordingCatalog.js` — 上传上限 512MB；导入写入指定编号。
- Modify: `client/admin.html` — 基础页开关、烧录页签和烧录面板、回放库导出按钮。
- Modify: `client/src/admin.ts` — 导出下载、烧录页操作。
- Modify: `client/src/api.js` — 导出、烧录、导入接口。
- Modify: `client/src/styles.css` — 烧录页布局。
- Test: `server/test/recordBurn.test.js`
- Test: `server/test/recordPack.test.js`
- Test: `server/test/recordExport.test.js`
- Test: `server/test/recordBurnQueue.test.js`
- Test: `server/test/recordMp4.test.js`
- Test: `server/test/liveHttp.test.js`
- Test: `server/test/configStore.test.js`
- Test: `client/test/watchMarkup.test.js`

`recordBurnAllowed`：`RECORD_BURN=0` 时返回 `false`；否则返回 `schedule.recordBurn === true`。

---

### Task 1: 烧录开关同时看环境和基础页

**Files:**
- Modify: `server/src/recordBurn.js`
- Modify: `server/src/configStore.js`
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/test/recordBurn.test.js`
- Modify: `server/test/configStore.test.js`
- Modify: `server/test/liveOverlayCapture.test.js`

**Interfaces:**
- Consumes: `process.env.RECORD_BURN`、`store.loadSchedule().recordBurn`
- Produces: `recordBurnAllowed({ env, schedule })`；`GET /api/admin/schedule` 增加 `recordBurn`、`recordBurnAllowed`、`recordBurnLocked`

- [ ] **Step 1: Write the failing test**

在 `server/test/recordBurn.test.js` 追加：

```javascript
import { recordBurnAllowed } from '../src/recordBurn.js'

test('production RECORD_BURN=0 ignores the basic-page switch', () => {
  assert.equal(recordBurnAllowed({ env: { RECORD_BURN: '0' }, schedule: { recordBurn: true } }), false)
})

test('local burn follows the basic-page switch', () => {
  assert.equal(recordBurnAllowed({ env: {}, schedule: { recordBurn: true } }), true)
  assert.equal(recordBurnAllowed({ env: {}, schedule: { recordBurn: false } }), false)
  assert.equal(recordBurnAllowed({ env: {}, schedule: {} }), false)
})
```

在 `server/test/configStore.test.js` 追加：

```javascript
test('schedule stores the local record burn switch', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-cfg-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  assert.equal(store.loadSchedule().recordBurn, false)
  store.saveSchedule({ ...store.loadSchedule(), recordBurn: true })
  assert.equal(store.loadSchedule().recordBurn, true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordBurn.test.js server/test/configStore.test.js`

Expected: FAIL with `recordBurnAllowed` 未导出，或 `recordBurn` 读不到。

- [ ] **Step 3: Write minimal implementation**

`server/src/recordBurn.js`：

```javascript
export function recordBurnEnabled(env = process.env) {
  return String(env.RECORD_BURN ?? '1') !== '0'
}

export function recordBurnAllowed({ env = process.env, schedule = {} } = {}) {
  return recordBurnEnabled(env) && schedule?.recordBurn === true
}
```

`emptySchedule` 和 `loadSchedule` 返回值增加 `recordBurn: value.recordBurn === true`。`saveSchedule` 写入：

```javascript
recordBurn: input?.recordBurn === undefined ? existing.recordBurn === true : input.recordBurn === true,
```

`presentSchedule` 增加：

```javascript
recordBurn: saved.recordBurn === true,
recordBurnAllowed: recordBurnAllowed({ schedule: saved }),
recordBurnLocked: !recordBurnEnabled(),
```

`index.js` 去掉启动和关播时的 `convertFinishedFlvs` / `markFinishedRecordings` 自动调用。`createApp` 继续传入当前 `recordBurnEnabled()` 仅用于正式服锁定；烧录是否可跑改由 `recordBurnAllowed` 判断。

同步改 `server/test/liveOverlayCapture.test.js` 和 `recordBurn.test.js` 里对启动扫描的断言：启动源码不再调用 `convertFinishedFlvs`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordBurn.test.js server/test/configStore.test.js server/test/liveOverlayCapture.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 2: 按条生成导出清单并下载时间线和头像

**Files:**
- Create: `server/src/recordExport.js`
- Modify: `server/src/recordPack.js`
- Modify: `server/src/http.js`
- Test: `server/test/recordExport.test.js`
- Test: `server/test/recordPack.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `catalog.fileForAdmin(id)`、`readOverlayTimeline()`、`avatarDir`
- Produces:
  - `describeRecordExport({ catalog, avatarDir, id })` → `{ id, overlay, files: [{ kind, name, url }], missing: string[] }`
  - `GET /api/admin/recordings/export/<id>`
  - `GET /api/admin/recordings/overlay/<id>`
  - `GET /api/admin/recordings/avatar/<name>`

- [ ] **Step 1: Write the failing test**

创建 `server/test/recordExport.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { describeRecordExport } from '../src/recordExport.js'

function setup({ overlay = true, avatar = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-export-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  if (overlay) {
    fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), JSON.stringify({
      startedAt: 1700000000000,
      events: [{ at: 1000, type: 'danmaku.start', id: 'm1', nickname: '小明', avatarUrl: '/media/avatars/a.jpg', text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001000 }],
    }))
  }
  if (avatar) fs.writeFileSync(path.join(avatarDir, 'a.jpg'), 'avatar')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  return { catalog, avatarDir }
}

test('export description lists video, timeline, and avatars for any library clip', () => {
  const { catalog, avatarDir } = setup()
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.overlay, true)
  assert.deepEqual(item.missing, [])
  assert.deepEqual(item.files.map((file) => file.name), [
    '1700000000000.flv',
    '1700000000000.overlay.json',
    'a.jpg',
  ])
})

test('export description still lists the video when the timeline is missing', () => {
  const { catalog, avatarDir } = setup({ overlay: false })
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.overlay, false)
  assert.deepEqual(item.files.map((file) => file.name), ['1700000000000.flv'])
  assert.deepEqual(item.missing, ['1700000000000.overlay.json'])
})

test('export description names a missing avatar and keeps the other files', () => {
  const { catalog, avatarDir } = setup({ avatar: false })
  const item = describeRecordExport({ catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.equal(item.files.some((file) => file.name === '1700000000000.flv'), true)
  assert.deepEqual(item.missing, ['a.jpg'])
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordExport.test.js`

Expected: FAIL with `Cannot find module '../src/recordExport.js'`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/recordExport.js`：按 `catalog.fileForAdmin(id)` 找视频；有时间线则加入 overlay 下载地址 `/api/admin/recordings/overlay/<id>`；时间线事件中的 `/media/avatars/<name>` 加入 `/api/admin/recordings/avatar/<name>`。视频地址用现有 `/api/admin/recordings/file/<id>`。缺时间线时 `missing` 放入 `<stem>.overlay.json`，仍返回视频。缺头像时 `missing` 放入头像文件名，其他文件仍返回。

`collectRecordPack` 改为可导出任意存在的回放编号，不再要求它在 `pendingBurns()` 里。现有命令行导出继续可用。

`http.js` 增加上述三个 GET。overlay 和 avatar 用 `fs.createReadStream` 输出，并设置 `content-disposition: attachment; filename="..."`。未登录 401，文件不存在 404。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordExport.test.js server/test/recordPack.test.js server/test/liveHttp.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 3: 回放库导出按钮

**Files:**
- Modify: `client/src/api.js`
- Modify: `client/src/admin.ts`
- Modify: `client/admin.html`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: `GET /api/admin/recordings/export/<id>` 和各文件下载地址
- Produces: 回放库每条「导出」按钮；缺元数据或缺头像时页面提示

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('replay library cards can export burn files', () => {
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const api = fs.readFileSync(new URL('../src/api.js', import.meta.url), 'utf8')
  assert.match(script, /dataset.action = 'export'/)
  assert.match(script, /导出/)
  assert.match(api, /\/api\/admin\/recordings\/export\//)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，脚本里还没有导出按钮。

- [ ] **Step 3: Write minimal implementation**

`api.js` 增加 `exportRecording: (id) => request('/api/admin/recordings/export/' + encodeURIComponent(id))`。

`admin.ts` 的 `renderLibrary` 在每条 `library-actions` 增加导出按钮。点击后先取清单，再按 `files` 顺序用带登录头的 `fetch` 拉 blob，触发浏览器下载，文件名用 `file.name`。若 `missing` 含 `.overlay.json`，提示「这条缺烧录元数据」。若缺头像，提示缺的文件名。角色编辑页不加该按钮。

下载辅助函数：

```javascript
async function downloadAdminFile(url: string, name: string) {
  const response = await fetch(url, { headers: { authorization: `Bearer ${sessionStorage.getItem('live.admin.session') || ''}` } })
  if (!response.ok) throw new Error('导出失败')
  const blob = await response.blob()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  URL.revokeObjectURL(link.href)
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 4: 正式服上传 MP4 标成已烧录

**Files:**
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/src/http.js`
- Test: `server/test/recordingCatalog.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: 角色页现有上传
- Produces: MP4 上传后 `hasAiMark(id) === true`；上传上限 512MB；未显示时公开回放仍为空

- [ ] **Step 1: Write the failing test**

在 `server/test/recordingCatalog.test.js` 追加：

```javascript
test('uploaded mp4 is treated as burned', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  fs.mkdirSync(path.join(recordDir, 'roles', 'roleA'), { recursive: true })
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const saved = catalog.upload('roleA', { filename: 'burned.mp4', bytes: Buffer.from('....ftypisom') })
  assert.equal(catalog.hasAiMark(saved.id), true)
  assert.equal(catalog.isBurned(saved.id), true)
  assert.equal(catalog.publicReplays('roleA').length, 0)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: FAIL，上传后 `hasAiMark` 为假。

- [ ] **Step 3: Write minimal implementation**

`catalog.upload` 上限改为 `512 * 1024 * 1024`，错误文案 `视频需小于 512MB`。写入 MP4 后调用 `setAiMark`。`http.js` 角色上传 `readRaw` 上限改为 `512 * 1024 * 1024`。`RECORD_BURN=0` 时不再调用 `burnAiMark`，只靠上传 MP4 标记。非 MP4 上传仍保持未烧录。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordingCatalog.test.js server/test/liveHttp.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 5: 分段烧录、D 盘临时目录和 NVIDIA 编码

**Files:**
- Modify: `server/src/recordMp4.js`
- Modify: `server/src/overlayMovie.js`
- Test: `server/test/recordMp4.test.js`

**Interfaces:**
- Consumes: 现有 `encodeMarkedMp4`、`buildOverlayMovie`
- Produces:
  - `burnTempDir(root)` → `<project>/data/burn-tmp`
  - `videoEncoder()` → 能跑通 `h264_nvenc` 时返回 `h264_nvenc`，否则 `libx264`
  - `encodeBurnSegment({ source, dest, start, duration, overlayFile, mark, tempDir })`
  - `concatBurnSegments({ parts, dest })`

- [ ] **Step 1: Write the failing test**

在 `server/test/recordMp4.test.js` 追加：

```javascript
import { burnTempDir, videoEncoder } from '../src/recordMp4.js'

test('burn temp files stay under the project data directory', () => {
  const dir = burnTempDir('D:/workspace/project/p20261217')
  assert.equal(dir.replace(/\\/g, '/').endsWith('/data/burn-tmp'), true)
})

test('video encoder prefers nvenc when ffmpeg lists it', () => {
  const encoder = videoEncoder()
  assert.equal(encoder === 'h264_nvenc' || encoder === 'libx264', true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordMp4.test.js`

Expected: FAIL with `burnTempDir` 未导出。

- [ ] **Step 3: Write minimal implementation**

`overlayMovie.js` 的 `mkdtempSync` 改为在传入的 `tempDir` 下创建，默认仍可用系统临时目录以兼容旧测试。增加 `start` / `duration`，只画该时间段的帧。

`recordMp4.js`：
- `burnTempDir(projectRoot)` 返回 `path.join(projectRoot, 'data', 'burn-tmp')`。
- `videoEncoder()` 用 `ffmpeg -hide_banner -encoders` 检查 `h264_nvenc`，再用一块 1 秒测试编码确认能跑；失败则 `libx264`。
- `encodeMarkedMp4` 的 `-c:v` 改为 `videoEncoder()`；NVENC 使用 `-preset p4 -cq 23`，CPU 仍用 `-preset veryfast -crf 23`。
- 增加分段函数：`-ss start -t duration` 编码到 `part-000.mp4` 这种片段。暂停时对当前 ffmpeg 进程 `kill`。
- `concatBurnSegments` 写 concat 列表后 `-c copy` 合成最终 MP4。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordMp4.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 6: 烧录队列、暂停恢复和导入

**Files:**
- Create: `server/src/recordBurnQueue.js`
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/src/recordingCatalog.js`
- Test: `server/test/recordBurnQueue.test.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `recordBurnAllowed()`、`catalog.list()`、`encodeBurnSegment()`、`concatBurnSegments()`
- Produces:
  - `createRecordBurnQueue({ file, catalog, recordDir, avatarDir, tempDir, allowed })`
  - `GET /api/admin/burn` → `{ allowed, paused, current, items: [{ id, status, progress, layers }] }`
  - `POST /api/admin/burn/start`
  - `POST /api/admin/burn/pause`
  - `POST /api/admin/burn/resume`
  - `POST /api/admin/burn/import` ，header `x-filename`、`x-recording-id`、`x-kind` 为 `video|overlay|avatar`

`layers`：有时间线时 `['AI生成','主播回复','公屏','SC弹幕']`，否则 `['AI生成']`。
`status`：`idle|queued|burning|paused|done|failed`。

- [ ] **Step 1: Write the failing test**

创建 `server/test/recordBurnQueue.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { createRecordBurnQueue } from '../src/recordBurnQueue.js'

test('burn queue runs one clip at a time and keeps later clips waiting', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1.flv'), 'flv')
  fs.writeFileSync(path.join(roleDir, '2.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const started = []
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (id, control) => {
      started.push(id)
      await control.waitIfPaused()
      return { ok: true }
    },
  })
  await queue.start()
  await queue.idle()
  assert.deepEqual(started, catalog.list().map((item) => item.id))
})

test('pause stops the current clip and resume continues it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-queue-'))
  const recordDir = path.join(root, 'recordings')
  fs.mkdirSync(recordDir, { recursive: true })
  fs.writeFileSync(path.join(recordDir, '1.flv'), 'flv')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  let pausedAt = 0
  const queue = createRecordBurnQueue({
    file: path.join(root, 'queue.json'),
    catalog,
    recordDir,
    avatarDir: path.join(root, 'avatars'),
    tempDir: path.join(root, 'burn-tmp'),
    allowed: () => true,
    burnClip: async (_id, control) => {
      control.progress(40)
      queue.pause()
      pausedAt = control.progressValue()
      await control.waitIfPaused()
      control.progress(100)
      return { ok: true }
    },
  })
  const running = queue.start()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(queue.snapshot().paused, true)
  assert.equal(pausedAt, 40)
  queue.resume()
  await running
  assert.equal(queue.snapshot().items[0].progress, 100)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordBurnQueue.test.js`

Expected: FAIL with `Cannot find module '../src/recordBurnQueue.js'`

- [ ] **Step 3: Write minimal implementation**

`createRecordBurnQueue` 把状态写到 `data/recordBurnQueue.json`。`start()` 在 `allowed()` 为假时抛出 `{ status: 403, message: '烧录未开启' }`。入队顺序等于当前 `catalog.list()` 中尚未烧录的条目。同时只调用一个 `burnClip`。`pause()` 立刻把当前条目标为 paused，并中断当前 ffmpeg。`resume()` 从已保存的 `segmentIndex` 继续。服务启动时若上次状态是 `burning`，改成 `paused`。

`catalog.importClip({ id, bytes })` 按编号写入 `data/recordings`，未分类编号形如 `live/<stream>/<name>` 或导入时传入的原编号。`catalog.importAvatar({ name, bytes })` 写入 `data/avatars`。缺视频的导入返回 400，错误里带文件名。

删除回放时调用现有 `catalog.remove(id)`，并让队列丢掉该条任务和临时片段。

`http.js` 在 `recordBurnAllowed` 为假时，烧录相关接口返回 403。`index.js` 创建队列并传入 `createApp`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordBurnQueue.test.js server/test/liveHttp.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 7: 基础页开关和烧录页

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/admin.ts`
- Modify: `client/src/api.js`
- Modify: `client/src/styles.css`
- Test: `client/test/watchMarkup.test.js`

**Interfaces:**
- Consumes: Task 1 的 schedule 字段、Task 6 的烧录接口、Task 2 的导出接口
- Produces: 基础页「开启烧录」；烧录页签；导入、开始、暂停、恢复、删除、导出、下载 MP4

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```javascript
test('admin can toggle local burn and open the burn tab', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(admin, /开启烧录/)
  assert.match(admin, /id="tab-burn"/)
  assert.match(admin, /id="panel-burn"/)
  assert.match(script, /recordBurnAllowed/)
  assert.match(script, /tabBurn.hidden/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，页面还没有烧录页签。

- [ ] **Step 3: Write minimal implementation**

`admin.html` 基础页在「开启保存视频」后增加：

```html
<label>开启烧录 <span class="hint" tabindex="0">?<span class="hint-text" role="tooltip">只在本地烧录环境生效。打开后显示烧录页。正式服始终关闭。</span></span>
  <input name="recordBurn" type="checkbox" />
</label>
```

页签增加 `<button type="button" id="tab-burn" ... hidden>烧录</button>`，面板 `id="panel-burn"` 含导入控件、开始、暂停、恢复，以及 `#burn-list`。

`admin.ts`：
- `panels` / `tabs` 增加 `burn`。
- 读取 schedule 后：`tabBurn.hidden = !schedule.recordBurnAllowed`；若当前正在烧录页且开关关闭，回到基础页。
- `recordBurnLocked` 为真时禁用基础页开关并保持未勾选。
- 保存基础设置时带上 `recordBurn`。
- 烧录页渲染每条：状态、进度、内容清单、导出、删除、下载 MP4。
- 导入：多选文件。`.flv`、`.mp4`、`.webm`、`.mov` 作为视频，`.overlay.json` 作为时间线，其余图片作为头像。视频和时间线用去掉扩展名后的主文件名配对；导入请求带上该主文件名作为 `x-recording-id`。缺视频时提示缺的文件名。
- 轮询 `GET /api/admin/burn` 刷新进度。

`api.js` 增加 `getBurn`、`startBurn`、`pauseBurn`、`resumeBurn`、`importBurnFile`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test client/test/watchMarkup.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

仅在用户要求提交时执行。

---

### Task 8: 回归

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

- [ ] **Step 1: Run server tests**

Run: `node --test server/test/*.test.js`

Expected: PASS

- [ ] **Step 2: Run client tests**

Run: `node --test client/test/*.test.js`

Expected: PASS

- [ ] **Step 3: Build the admin client**

Run: `npm run build`（在 `client` 目录）

Expected: 构建成功

- [ ] **Step 4: Commit**

仅在用户要求提交时执行。
