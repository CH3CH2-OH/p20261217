# 正式服停烧录，本地烧录后再回传 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 正式服不再转码或烧录回放；直播仍保存 FLV、时间线和头像；本地导出后烧录，再把 MP4 传回正式服。观众只能看到已烧录且后台设为显示的 MP4。

**Architecture:** 用 `RECORD_BURN` 开关控制服务器是否烧录，正式服设为 `0`。清单用 `aiMark` / `liveOverlay` 判断是否已烧录。公开回放只放行已烧录 MP4。管理接口导出待烧录包并接收烧好的 MP4 替换原文件。本地三条命令分别负责导出、烧录、回传。

**Tech Stack:** 现有 Node 直播服务、`ffmpeg-static`、`@napi-rs/canvas`、`node:test`、管理登录 Bearer token。

## Global Constraints

- 正式服用开关关闭全部转码和烧录。启动扫描、关播后处理和后台上传都不再转换 FLV、不烧叠层、不烧「AI生成」。
- 直播过程保持不变：媒体服务继续写 FLV；正式直播同时在录像旁边写同名 `.overlay.json` 时间线；头像继续保存到 `data/avatars`。
- 关播后仍把已结束的 FLV 和时间线归档到角色目录或留在未分类目录。
- 未烧录的 FLV 只留在正式服和管理后台。观众回放列表不出现这些文件，公开地址也不能播放。
- 本地烧好的 MP4 上传并替换成功后，正式服删除对应 FLV 和时间线，清单改挂到这份 MP4。标题和显示状态保持原样，默认仍是未显示。
- 只有已经烧录的 MP4，并且后台打开「显示回放」后，观众才能看到和播放。
- 后台上传的视频按原文件保存，不在正式服转码或烧录。需要烧录的同样走本地流程。未烧录的上传文件同样不能对观众显示或播放。
- 角色目录和未分类目录里的待烧录录像，都用同一套本地命令处理。
- 本地提供导出、烧录、回传三条命令。命令通过管理登录访问正式服，不靠手工对文件路径。
- 有时间线的录像在本地烧入「AI生成」、公屏、主播回复和弹幕。没有时间线的旧录像和后台上传视频，本地只烧「AI生成」。
- 导出时缺少视频、时间线或时间线引用的头像，命令停下并指出缺的是哪一份。
- 本地烧录失败时保留本地原文件，不上传半成品。
- 上传失败时，正式服保留原来的 FLV 和时间线。
- 本地开发默认仍可在本机烧录，便于测试。正式服部署时关闭烧录开关。
- 用户未要求时不提交 git。
- 用户未授权时不部署、不改线上服务器。当前正式服已临时关掉烧录调用，`live-web` 仍停止；正式开关部署前不要启动 `live-web`。

## File Structure

- Create: `server/src/recordBurn.js` — 读取 `RECORD_BURN`，默认开启，值为 `0` 时关闭。
- Create: `server/src/recordPack.js` — 判断待烧录、收集导出文件和头像、替换烧好的 MP4。
- Create: `scripts/record-export.js` — 登录正式服并下载待烧录包。
- Create: `scripts/record-burn.js` — 在本地烧录导出包。
- Create: `scripts/record-upload.js` — 把烧好的 MP4 回传到正式服。
- Modify: `server/src/index.js` — 关闭烧录时跳过启动和关播后的转换。
- Modify: `server/src/http.js` — 关闭烧录时上传不烧录；增加导出和替换接口；公开回放继续走清单过滤。
- Modify: `server/src/recordingCatalog.js` — 公开回放只返回已烧录 MP4；提供待烧录列表和替换。
- Test: `server/test/recordBurn.test.js`
- Test: `server/test/recordPack.test.js`
- Test: `server/test/recordCli.test.js`
- Test: `server/test/recordingCatalog.test.js`
- Test: `server/test/liveOverlayCapture.test.js`
- Test: `server/test/liveHttp.test.js`

已烧录判定：文件是 `.mp4`，`hasAiMark(id)` 为真；如果同名 `.overlay.json` 还在，还必须 `hasLiveOverlay(id)` 为真。FLV、未标记 MP4、仍留着时间线但未标叠层的文件都算未烧录。

---

### Task 1: 烧录开关

**Files:**
- Create: `server/src/recordBurn.js`
- Modify: `server/src/index.js`
- Modify: `server/src/http.js`
- Modify: `server/test/liveOverlayCapture.test.js`
- Test: `server/test/recordBurn.test.js`

**Interfaces:**
- Consumes: `process.env.RECORD_BURN`
- Produces: `recordBurnEnabled(env = process.env)`，`RECORD_BURN=0` 时返回 `false`，其余返回 `true`

- [ ] **Step 1: Write the failing test**

创建 `server/test/recordBurn.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { recordBurnEnabled } from '../src/recordBurn.js'

test('record burn stays on unless RECORD_BURN is 0', () => {
  assert.equal(recordBurnEnabled({}), true)
  assert.equal(recordBurnEnabled({ RECORD_BURN: '1' }), true)
  assert.equal(recordBurnEnabled({ RECORD_BURN: '0' }), false)
})

test('the live server skips burn work when RECORD_BURN is 0', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('recordBurnEnabled'), true)
  assert.equal(source.includes('if (recordBurnEnabled())'), true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordBurn.test.js`

Expected: FAIL with `Cannot find module '../src/recordBurn.js'`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/recordBurn.js`：

```javascript
export function recordBurnEnabled(env = process.env) {
  return String(env.RECORD_BURN ?? '1') !== '0'
}
```

修改 `server/src/index.js`：

```javascript
import { recordBurnEnabled } from './recordBurn.js'
```

把启动烧录改成：

```javascript
if (recordBurnEnabled()) {
  await convertFinishedFlvs({ recordDir, catalog, avatarDir: avatarsDir })
  await markFinishedRecordings({ recordDir, catalog, avatarDir: avatarsDir })
}
```

把关播后的烧录改成：

```javascript
    if (recordBurnEnabled()) {
      void convertFinishedFlvs({ recordDir, catalog, avatarDir: avatarsDir }).then(() => (
        markFinishedRecordings({ recordDir, catalog, avatarDir: avatarsDir })
      ))
    }
```

修改 `server/src/http.js` 的 `createApp` 参数，增加 `recordBurn = recordBurnEnabled()`，上传成功后仅在 `recordBurn` 为真时调用 `burnAiMark`。

修改 `server/src/index.js` 创建 `createApp` 时传入 `recordBurn: recordBurnEnabled()`。

修改 `server/test/liveOverlayCapture.test.js` 中启动扫描断言，改为检查 `if (recordBurnEnabled())` 包住 `await convertFinishedFlvs`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordBurn.test.js server/test/liveOverlayCapture.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/recordBurn.js server/src/index.js server/src/http.js server/test/recordBurn.test.js server/test/liveOverlayCapture.test.js
git commit -m "feat: allow disabling server-side recording burn"
```

仅在用户要求提交时执行。

---

### Task 2: 公开回放只放行已烧录 MP4

**Files:**
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/test/recordingCatalog.test.js`

**Interfaces:**
- Consumes: `hasAiMark(id)`、`hasLiveOverlay(id)`、同名 `.overlay.json`
- Produces: `catalog.isBurned(id)`；`publicReplays()` 和 `fileForPublic()` 只接受已烧录且 `shown` 的 MP4；`catalog.pendingBurns()` 返回未烧录录像

- [ ] **Step 1: Write the failing test**

在 `server/test/recordingCatalog.test.js` 末尾追加：

```javascript
test('public replay hides unburned files even after they are shown', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv')
  fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), '{"startedAt":1700000000000,"events":[]}\n')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const id = 'roles/roleA/1700000000000.flv'
  catalog.setShown(id, true)
  assert.equal(catalog.isBurned(id), false)
  assert.equal(catalog.fileForPublic(id, 'roleA'), null)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  assert.deepEqual(catalog.pendingBurns().map((item) => item.id), [id])
})

test('public replay shows a burned mp4 only after it is displayed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-rec-'))
  const recordDir = path.join(root, 'recordings')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.mp4'), 'mp4')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const id = 'roles/roleA/1700000000000.mp4'
  catalog.setAiMark(id)
  catalog.setLiveOverlay(id)
  assert.equal(catalog.isBurned(id), true)
  assert.equal(catalog.publicReplays('roleA').length, 0)
  catalog.setShown(id, true)
  assert.equal(catalog.publicReplays('roleA')[0].id, id)
  assert.equal(catalog.fileForPublic(id, 'roleA'), path.join(roleDir, '1700000000000.mp4'))
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: FAIL with `catalog.isBurned is not a function`

- [ ] **Step 3: Write minimal implementation**

在 `server/src/recordingCatalog.js` 增加：

```javascript
    isBurned(id) {
      const full = resolveSafe(id)
      if (!full || !fs.existsSync(full) || !id.toLowerCase().endsWith('.mp4')) return false
      if (!this.hasAiMark(id)) return false
      if (fs.existsSync(overlayPathFor(full)) && !this.hasLiveOverlay(id)) return false
      return true
    },
    pendingBurns() {
      return listed().filter((item) => !this.isBurned(item.id))
    },
```

`publicReplays` 改为：

```javascript
      return items.filter((item) => item.shown && this.isBurned(item.id)).map((item) => ({
```

`fileForPublic` 在现有 `shown` 检查后增加：

```javascript
      if (!this.isBurned(id)) return null
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordingCatalog.test.js`

Expected: PASS。若旧测试假定已显示 FLV 可公开播放，改成先换成已烧录 MP4 再断言公开可见。

- [ ] **Step 5: Commit**

```bash
git add server/src/recordingCatalog.js server/test/recordingCatalog.test.js
git commit -m "feat: hide unburned recordings from public replay"
```

仅在用户要求提交时执行。

---

### Task 3: 导出包和替换烧好的 MP4

**Files:**
- Create: `server/src/recordPack.js`
- Modify: `server/src/recordingCatalog.js`
- Test: `server/test/recordPack.test.js`

**Interfaces:**
- Consumes: `catalog.pendingBurns()`、`readOverlayTimeline()`、`avatarsDir`
- Produces:
  - `collectRecordPack({ recordDir, catalog, avatarDir, id })` 返回 `{ id, files: [{ name, path }], missing: string[] }`
  - `replaceBurnedMp4({ recordDir, catalog, id, bytes })` 成功后返回新 MP4 id，失败抛错且保留原文件

- [ ] **Step 1: Write the failing test**

创建 `server/test/recordPack.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRecordingCatalog } from '../src/recordingCatalog.js'
import { collectRecordPack, replaceBurnedMp4 } from '../src/recordPack.js'

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), JSON.stringify({
    startedAt: 1700000000000,
    events: [{ at: 1000, type: 'danmaku.start', id: 'm1', nickname: '小明', avatarUrl: '/media/avatars/a.jpg', text: '加油', tier: 'blue', price: 10, seconds: 60, sentAt: 1700000001000 }],
  }))
  fs.writeFileSync(path.join(avatarDir, 'a.jpg'), 'avatar')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  return { recordDir, avatarDir, catalog, roleDir }
}

test('export pack includes video, timeline, and referenced avatars', () => {
  const { recordDir, avatarDir, catalog } = setup()
  const pack = collectRecordPack({ recordDir, catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.deepEqual(pack.missing, [])
  assert.deepEqual(pack.files.map((item) => item.name).sort(), [
    'avatars/a.jpg',
    'roles/roleA/1700000000000.flv',
    'roles/roleA/1700000000000.overlay.json',
  ])
})

test('export pack reports the missing avatar by name', () => {
  const { recordDir, avatarDir, catalog } = setup()
  fs.rmSync(path.join(avatarDir, 'a.jpg'))
  const pack = collectRecordPack({ recordDir, catalog, avatarDir, id: 'roles/roleA/1700000000000.flv' })
  assert.deepEqual(pack.missing, ['avatars/a.jpg'])
})

test('replacing a burned mp4 removes the flv and timeline', () => {
  const { recordDir, catalog, roleDir } = setup()
  const next = replaceBurnedMp4({
    recordDir,
    catalog,
    id: 'roles/roleA/1700000000000.flv',
    bytes: Buffer.from('....ftypisom'),
  })
  assert.equal(next, 'roles/roleA/1700000000000.mp4')
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.flv')), false)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.overlay.json')), false)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.mp4')), true)
  assert.equal(catalog.isBurned(next), true)
  assert.equal(catalog.list().find((item) => item.id === next).shown, false)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordPack.test.js`

Expected: FAIL with `Cannot find module '../src/recordPack.js'`

- [ ] **Step 3: Write minimal implementation**

创建 `server/src/recordPack.js`，实现：

- 只导出 `catalog.pendingBurns()` 中的指定 `id`，或 `id` 为空时导出全部待烧录项。
- 视频文件必须存在，否则 `missing` 加入该录像编号。
- 若存在 `.overlay.json`，把它加入导出；解析失败则 `missing` 加入该时间线路径。
- 时间线事件里的 `avatarUrl` 若匹配 `/media/avatars/<name>`，检查 `avatarDir/<name>`；存在则导出为 `avatars/<name>`，否则 `missing` 加入 `avatars/<name>`。
- `replaceBurnedMp4` 要求 `bytes` 为 MP4（偏移 4 处是 `ftyp`），先写到目标 `.mp4`，再 `catalog.replaceId`，按原文件是否有时间线调用 `setAiMark` 和 `setLiveOverlay`，最后删除原视频和 `.overlay.json`。任一步失败则删掉新 MP4，保留原文件。

`looksLikeMp4` 可从 `recordMp4.js` 抽出共用，或在 `recordPack.js` 内写同样的文件头检查。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/recordPack.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/recordPack.js server/src/recordingCatalog.js server/test/recordPack.test.js
git commit -m "feat: pack pending recordings and replace them with burned mp4"
```

仅在用户要求提交时执行。

---

### Task 4: 管理导出和回传接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Test: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `collectRecordPack()`、`replaceBurnedMp4()`、现有管理登录
- Produces:
  - `GET /api/admin/recordings/pending` → `{ recordings: [{ id, overlay, avatars }] }`
  - `GET /api/admin/recordings/pack/<id>` → `{ id, files: [{ name, data }] }`，`data` 为 base64；缺文件时 409 `{ error, missing }`
  - `POST /api/admin/recordings/burned/<id>`，body 为 MP4 字节，成功 `{ id }`，失败保持原文件

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 追加下面的启动方式和用例。先给现有 `start()` 增加可选参数，允许传入 `catalog`、`avatarDir`、`recordBurn`：

```javascript
async function startWithRecordings() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-http-rec-'))
  const recordDir = path.join(root, 'recordings')
  const avatarDir = path.join(root, 'avatars')
  const roleDir = path.join(recordDir, 'roles', 'roleA')
  fs.mkdirSync(roleDir, { recursive: true })
  fs.mkdirSync(avatarDir, { recursive: true })
  fs.writeFileSync(path.join(roleDir, '1700000000000.flv'), 'flv-bytes')
  fs.writeFileSync(path.join(roleDir, '1700000000000.overlay.json'), '{"startedAt":1700000000000,"events":[]}\n')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  store.saveAccountKeys({ apiKey: 'gw_live_secret' })
  store.saveGuhwoo({
    apiKey: 'gw_live_secret', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', aspectRatio: 'auto', ingestHost: '203.0.113.10',
  })
  const roleId = store.createRole().roles.find((role) => role.name === '新角色').id
  store.saveRole(roleId, {
    hostName: '主播', image: 'https://example.com/a.png', description: '外貌', voice: '声音', persona: '人设', gender: '女', published: true, active: true,
  })
  const room = createLiveRoom({
    openSession: async () => ({
      sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {},
    }),
  })
  const server = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root), catalog, avatarDir, recordBurn: false,
  })
  const base = await listen(server)
  const { headers } = await adminLogin(base)
  return { base, headers, catalog, roleDir, roleId }
}

test('pending recordings require admin and stay hidden from public replay after burned upload', async () => {
  const { base, headers, roleDir, roleId } = await startWithRecordings()
  const denied = await fetch(base + '/api/admin/recordings/pending')
  assert.equal(denied.status, 401)
  const pending = await fetch(base + '/api/admin/recordings/pending', { headers })
  assert.equal(pending.status, 200)
  const pendingBody = await pending.json()
  assert.equal(pendingBody.recordings[0].id, 'roles/roleA/1700000000000.flv')
  const packed = await fetch(base + '/api/admin/recordings/pack/' + encodeURIComponent('roles/roleA/1700000000000.flv'), { headers })
  assert.equal(packed.status, 200)
  const pack = await packed.json()
  assert.equal(pack.files.some((item) => item.name.endsWith('.flv')), true)
  assert.equal(pack.files.some((item) => item.name.endsWith('.overlay.json')), true)
  const bad = await fetch(base + '/api/admin/recordings/burned/' + encodeURIComponent('roles/roleA/1700000000000.flv'), {
    method: 'POST', headers: { authorization: headers.authorization }, body: Buffer.from('not-mp4'),
  })
  assert.equal(bad.status, 400)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.flv')), true)
  const uploaded = await fetch(base + '/api/admin/recordings/burned/' + encodeURIComponent('roles/roleA/1700000000000.flv'), {
    method: 'POST', headers: { authorization: headers.authorization }, body: Buffer.from('....ftypisom'),
  })
  assert.equal(uploaded.status, 200)
  assert.equal((await uploaded.json()).id, 'roles/roleA/1700000000000.mp4')
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.flv')), false)
  assert.equal(fs.existsSync(path.join(roleDir, '1700000000000.overlay.json')), false)
  const live = await fetch(base + '/api/live')
  assert.deepEqual((await live.json()).replays, [])
  const shown = await fetch(base + '/api/admin/recordings/' + encodeURIComponent('roles/roleA/1700000000000.mp4'), {
    method: 'PUT', headers, body: JSON.stringify({ shown: true }),
  })
  assert.equal(shown.status, 200)
})
```

测试文件顶部补上 `createRecordingCatalog` 的 import。`roleId` 若与 `roleA` 不一致，把录像改写到当前激活角色目录，或在断言前把测试角色 id 固定为当前激活角色。

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveHttp.test.js`

Expected: FAIL，pending 接口 404

- [ ] **Step 3: Write minimal implementation**

在 `server/src/http.js` 的管理路由中增加上述三个接口。回传读取上限改为 `512 * 1024 * 1024`，错误文案为 `视频需小于 512MB`。`createApp` 增加 `avatarDir`。`index.js` 传入 `avatarDir: avatarsDir`。

后台原上传接口在 `recordBurn === false` 时只保存原文件。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveHttp.test.js server/test/recordingCatalog.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add server/src/http.js server/src/index.js server/test/liveHttp.test.js
git commit -m "feat: add admin export and burned replay upload"
```

仅在用户要求提交时执行。

---

### Task 5: 本地导出、烧录、回传命令

**Files:**
- Create: `scripts/record-export.js`
- Create: `scripts/record-burn.js`
- Create: `scripts/record-upload.js`
- Test: `server/test/recordCli.test.js`

**Interfaces:**
- Consumes: Task 4 的三个管理接口；本地 `convertFinishedFlvs` / `markFinishedRecordings`
- Produces:
  - `node scripts/record-export.js --base <url> --out <dir> [--id <id>]`
  - `node scripts/record-burn.js --dir <dir> [--id <id>]`
  - `node scripts/record-upload.js --base <url> --dir <dir> [--id <id>]`
  - 登录信息来自 `--user` / `--password`，或环境变量 `LIVE_ADMIN_USER` / `LIVE_ADMIN_PASSWORD`

- [ ] **Step 1: Write the failing test**

创建 `server/test/recordCli.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import http from 'node:http'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

function run(script, args) {
  return spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { encoding: 'utf8' })
}

test('export command stops and names a missing avatar', async () => {
  const server = http.createServer((req, res) => {
    if (req.url === '/api/admin/login') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ token: 't' }))
      return
    }
    if (req.url === '/api/admin/recordings/pending') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ recordings: [{ id: 'roles/roleA/1.flv' }] }))
      return
    }
    res.writeHead(409, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ error: '导出文件不完整', missing: ['avatars/a.jpg'] }))
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'record-export-'))
  const result = run('record-export.js', ['--base', `http://127.0.0.1:${port}`, '--out', out, '--user', 'admin', '--password', 'admin'])
  server.close()
  assert.notEqual(result.status, 0)
  assert.match(result.stderr + result.stdout, /avatars\/a\.jpg/)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/recordCli.test.js`

Expected: FAIL，脚本文件不存在

- [ ] **Step 3: Write minimal implementation**

`scripts/record-export.js`：登录 `/api/admin/login`，拉 pending，再拉 pack，按 `files[].name` 写到 `--out`。`missing` 非空则打印缺文件并退出 1。

`scripts/record-burn.js`：把 `--dir` 当作 `recordDir`，把头像目录设为 `--dir/avatars`，调用现有 `convertFinishedFlvs` 和 `markFinishedRecordings`。失败时保留原文件，退出 1。

`scripts/record-upload.js`：只上传目录中已烧录的 `.mp4` 到 `/api/admin/recordings/burned/<原id>`。原 id 由同名 `.flv` 或清单记录推断；若本地只剩 MP4，则用该 MP4 编号回传。失败时不删本地文件。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordCli.test.js server/test/recordMp4.test.js`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add scripts/record-export.js scripts/record-burn.js scripts/record-upload.js server/test/recordCli.test.js
git commit -m "feat: add local recording export, burn, and upload commands"
```

仅在用户要求提交时执行。

---

### Task 6: 回归和正式服切换说明

**Files:**
- Modify: `server/src/index.js`
- Test: `server/test/*.test.js`

**Interfaces:**
- Consumes: 前序任务全部接口
- Produces: 本地默认仍烧录；正式服启动命令带 `RECORD_BURN=0`

- [ ] **Step 1: Run the full server test suite**

Run: `node --test server/test/*.test.js`

Expected: PASS

- [ ] **Step 2: Confirm production start command**

正式服部署后用下面方式启动，且在此之前保持 `live-web` 停止：

```bash
RECORD_BURN=0 pm2 restart live-web --update-env
```

若 PM2 尚未保存该环境变量，先：

```bash
pm2 delete live-web
RECORD_BURN=0 pm2 start /www/wwwroot/live-web/app/server/src/index.js --name live-web --cwd /www/wwwroot/live-web/app
pm2 save
```

启动后确认：

```bash
ss -lnt | grep 39080
ps -eo pid,rss,cmd | grep live-web | grep -v grep
ls /tmp/live-overlay-frames-* 2>/dev/null || echo no_tmp
```

Expected: 39080 在听；`live-web` 内存远低于 1GB；没有叠层临时目录。

- [ ] **Step 3: Local burn the current production leftovers**

当前正式服仍有这些未烧录文件：

- `roles/8614ac56429b/1797999790489.flv`
- `roles/8614ac56429b/1798018902689.flv` 与 `.overlay.json`
- `roles/8614ac56429b/1798019087970.flv` 与 `.overlay.json`
- `roles/fa9a4de1cb70/1798004460123.flv`

部署并启动后执行：

```bash
node scripts/record-export.js --base https://live.kurangames.cn --out ./record-work
node scripts/record-burn.js --dir ./record-work
node scripts/record-upload.js --base https://live.kurangames.cn --dir ./record-work
```

Expected: 导出包含 4 个 FLV、2 条时间线和用到的头像；烧录得到 4 个 MP4；回传后正式服删除对应 FLV 和时间线。后台打开显示前，观众回放列表仍为空。

- [ ] **Step 4: Commit**

仅在用户要求提交时执行。本任务若只改了测试或说明，按实际改动提交。

---
