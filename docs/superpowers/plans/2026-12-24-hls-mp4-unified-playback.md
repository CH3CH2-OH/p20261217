# HLS 直播与 MP4 回放 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本地直播改为 HLS，回放统一为 MP4，页面不再播放 FLV。

**Architecture:** RTMP 收流保持不变。推流开始后，ffmpeg 从本机 FLV 拉流并写出 fMP4 HLS。观众页和角色试播播 `/media/live.m3u8` 与 `/media/role-test.m3u8`。关播归档后，已结束的 FLV 用 `-c copy` 封装成 MP4，不烧「AI生成」和叠层。本地烧录继续读成片并输出带标记的 MP4。

**Tech Stack:** 现有 Node 直播服务、`node-media-server`、`ffmpeg-static`、浏览器 `<video>` / MediaSource、`node:test`。

## Global Constraints

- 主播推流仍走现在的 RTMP，收流地址和开播流程不变。
- 开播后，服务用 ffmpeg 把当前直播切成 HLS。正式直播播放 `/media/live.m3u8`，角色试播播放 `/media/role-test.m3u8`。
- HLS 使用 fMP4 分片。没有系统 HLS 播放能力的浏览器，由页面拉取播放列表和分片后交给 MediaSource；iPhone 等没有 MediaSource 的环境，把 `live.m3u8` 交给系统 `<video>`。
- 直播开播保持静音，画面出来后自动播放。浏览器拦住带声音自动播放时，先静音出画，用户点一下再开声音。
- 页面不再加载 mpegts.js，也不再请求 `/media/live.flv` 和 `/media/role-test.flv`。
- 直播过程中，媒体服务仍可先写 FLV，避免录到一半的 MP4 缺少文件头。关播并归档后，把已结束的 FLV 原样封装成 MP4，成功后删除这份 FLV。
- 这次封装只换容器，不烧「AI生成」，不烧直播叠层。正式服烧录开关保持关闭。带叠层的成片仍走现有本地导出和烧录。
- 回放库、角色回放、观众关播回放、导出和烧录都以 MP4 为成片格式。库里已经结束的 FLV 在本地启动时一并封装。
- 封装失败时保留原 FLV，管理后台仍能看到这份文件；观众公开回放仍然只列出已烧录且已显示的 MP4。
- HLS 会比现在的 FLV 多几秒延迟。字幕和房间状态仍按现有直播事件走，不按画面延迟重排。
- 这次只改本地，不部署正式服，正式服继续 `RECORD_BURN=0`。
- 不改 Funloom 登录，不改房间开关播规则。
- 不提交，除非用户另外说明。

---

## File Structure

- Create: `server/src/liveHls.js` — 按路启动/停止 ffmpeg HLS，清理临时分片。
- Create: `server/test/liveHls.test.js` — HLS 启停、路径和失败重试。
- Create: `client/src/hlsPlayer.js` — 原生 HLS 与 MediaSource 播放。
- Create: `client/test/hlsPlayer.test.js` — 播放器选择、静音自动播放、停止。
- Modify: `server/src/recordMp4.js` — 增加只换容器的 `copyFlvToMp4` 和 `packFinishedFlvs`。现有 `convertFinishedFlvs` 继续给本地烧录命令用。
- Modify: `server/src/relay.js` — 把 `postPublish` / `donePublish` 交给 HLS。
- Modify: `server/src/http.js` — 提供 m3u8 和分片，去掉 FLV 直播代理。
- Modify: `server/src/liveRoom.js`、`server/src/index.js` — 播放地址改为 m3u8；关播和启动时封装 MP4。
- Modify: `server/src/recordingCatalog.js` — 归档后的封装由调用方完成；上传后的 FLV 交给封装。
- Modify: `client/src/watch.ts`、`client/src/roleTestRoom.ts`、`client/src/admin.ts` — 改用 HLS / 原生 MP4。
- Modify: `client/package.json` — 去掉 `mpegts.js`。
- Delete after switch: `client/src/flvPlayer.js`。`client/src/flvPlayback.js` 若只服务 FLV，一并停用。
- Test: 更新所有仍断言 `.flv` 播放地址或 mpegts 回放的测试。

HLS 文件落在 `data/hls/live/` 和 `data/hls/role-test/`。播放列表对外是 `/media/live.m3u8`、`/media/role-test.m3u8`。分片对外是 `/media/hls/live/...`、`/media/hls/role-test/...`。ffmpeg 写列表时用 `-hls_base_url`，让相对分片能从 `/media` 取到。

---

### Task 1: 已结束 FLV 只换容器成 MP4

**Files:**
- Modify: `server/src/recordMp4.js`
- Modify: `server/test/recordMp4.test.js`
- Modify: `server/test/recordBurn.test.js`

**Interfaces:**
- Consumes: `ffmpeg-static`，`catalog.replaceId`，`overlayPathFor`
- Produces:
  - `copyFlvToMp4(flvPath) => string` 成功返回 mp4 路径，失败返回 `''`
  - `packFinishedFlvs({ recordDir, catalog, skipIds = [] }) => Promise<number>`

- [ ] **Step 1: Write the failing tests**

在 `server/test/recordMp4.test.js` 增加：

```javascript
import { copyFlvToMp4, packFinishedFlvs } from '../src/recordMp4.js'

test('copy remux keeps the picture and does not burn AI生成', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const flv = path.join(root, '1700000000000.flv')
  writeSolidFlv(flv)
  const mp4 = copyFlvToMp4(flv)
  assert.equal(mp4, path.join(root, '1700000000000.mp4'))
  assert.equal(fs.readFileSync(mp4).subarray(4, 8).toString(), 'ftyp')
  assert.equal(fs.existsSync(flv), true)
  assert.equal(topLeftHasWhite(mp4), false)
})

test('packing a finished flv replaces the catalog id and keeps the overlay', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'roles', 'roleA', '1700000000000.flv')
  writeSampleFlv(flv)
  fs.writeFileSync(overlayPathFor(flv), JSON.stringify({ startedAt: 1, events: [] }))
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  catalog.setTitle('roles/roleA/1700000000000.flv', '开场')
  assert.equal(await packFinishedFlvs({ recordDir, catalog }), 1)
  assert.equal(fs.existsSync(flv), false)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.mp4')), true)
  assert.equal(fs.existsSync(path.join(recordDir, 'roles', 'roleA', '1700000000000.overlay.json')), true)
  assert.equal(catalog.listRole('roleA')[0].id, 'roles/roleA/1700000000000.mp4')
  assert.equal(catalog.hasAiMark('roles/roleA/1700000000000.mp4'), false)
})

test('a broken flv stays when packing fails', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-pack-'))
  const recordDir = path.join(root, 'recordings')
  const flv = path.join(recordDir, 'live', 'room', '1700000000000.flv')
  fs.mkdirSync(path.dirname(flv), { recursive: true })
  fs.writeFileSync(flv, 'not-a-video')
  const catalog = createRecordingCatalog({ recordDir, choicesFile: path.join(root, 'choices.json') })
  assert.equal(await packFinishedFlvs({ recordDir, catalog }), 0)
  assert.equal(fs.existsSync(flv), true)
})
```

把 `server/test/recordBurn.test.js` 里「live server skips burn work」改成仍禁止 `convertFinishedFlvs` 和 `markFinishedRecordings`，但允许后面任务接入 `packFinishedFlvs`。这一步先保持原断言。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/recordMp4.test.js`

Expected: FAIL，`copyFlvToMp4` / `packFinishedFlvs` 未导出。

- [ ] **Step 3: Write the remux implementation**

在 `server/src/recordMp4.js` 增加：

```javascript
export function copyFlvToMp4(flvPath) {
  const source = path.resolve(flvPath)
  if (!source.toLowerCase().endsWith('.flv') || !fs.existsSync(source)) return ''
  const ffmpeg = ffmpegPath()
  if (!ffmpeg) return ''
  const dest = source.slice(0, -4) + '.mp4'
  const temp = `${dest}.tmp.mp4`
  try { fs.rmSync(temp, { force: true }) } catch { /* 上次留下的半成品可以覆盖 */ }
  const result = spawnSync(ffmpeg, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-i', source, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', temp,
  ], { encoding: 'utf8', windowsHide: true })
  if (result.status !== 0 || !looksLikeMp4(temp)) {
    try { fs.rmSync(temp, { force: true }) } catch { /* 失败时丢掉半成品 */ }
    return ''
  }
  return finishMp4(temp, dest, source) ? dest : ''
}

export async function packFinishedFlvs({ recordDir, catalog, skipIds = [] } = {}) {
  const root = path.resolve(recordDir)
  const skip = new Set(Array.isArray(skipIds) ? skipIds : [])
  const files = []
  walkVideos(root, root, files)
  let packed = 0
  for (const id of files) {
    if (!id.toLowerCase().endsWith('.flv') || skip.has(id)) continue
    const flv = path.join(root, ...id.split('/'))
    try {
      if (!fs.existsSync(flv) || fs.statSync(flv).size === 0) continue
    } catch {
      continue
    }
    const mp4 = copyFlvToMp4(flv)
    if (!mp4) continue
    const mp4Id = id.slice(0, -4) + '.mp4'
    try {
      catalog.replaceId(id, mp4Id)
      const overlayFrom = overlayPathFor(flv)
      const overlayTo = overlayPathFor(mp4)
      if (fs.existsSync(overlayFrom) && overlayFrom !== overlayTo && !fs.existsSync(overlayTo)) {
        fs.renameSync(overlayFrom, overlayTo)
      }
      fs.rmSync(flv)
      packed += 1
    } catch {
      /* 清单没改成就留下 FLV */
    }
  }
  return packed
}
```

`convertFinishedFlvs` 和 `remuxFlvToMp4` 先不动，本地烧录命令还在用它们。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordMp4.test.js`

Expected: PASS。原有烧录测试仍通过。`copy remux` 的画面左上角没有「AI生成」白字。

---

### Task 2: 关播、启动和上传后封装 MP4

**Files:**
- Modify: `server/src/index.js`
- Modify: `server/src/http.js`
- Modify: `server/src/recordingCatalog.js`
- Modify: `server/test/recordBurn.test.js`
- Modify: `server/test/liveHttp.test.js`
- Modify: `server/test/recordExport.test.js`

**Interfaces:**
- Consumes: `packFinishedFlvs({ recordDir, catalog, skipIds })`
- Produces: 关播归档后、服务启动时、角色上传后，已结束 FLV 变成 MP4

- [ ] **Step 1: Write the failing tests**

`server/test/recordBurn.test.js`：

```javascript
test('the live server packs finished flv files and still skips burn work when RECORD_BURN is 0', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('packFinishedFlvs'), true)
  assert.equal(source.includes('convertFinishedFlvs'), false)
  assert.equal(source.includes('markFinishedRecordings'), false)
})
```

`server/test/liveHttp.test.js` 增加：

```javascript
test('uploading a role flv packs it to mp4', async () => {
  const { base, headers, roleId, recordDir } = await startWithCatalog()
  const flv = path.join(os.tmpdir(), `upload-${Date.now()}.flv`)
  writeSampleFlv(flv)
  const uploaded = await fetch(`${base}/api/admin/roles/${roleId}/recordings`, {
    method: 'POST',
    headers: { ...headers, 'x-filename': 'clip.flv' },
    body: fs.readFileSync(flv),
  })
  assert.equal(uploaded.status, 200)
  const body = await uploaded.json()
  assert.equal(body.recordings[0].id.endsWith('.mp4'), true)
  assert.equal(fs.readdirSync(path.join(recordDir, 'roles', roleId)).some((name) => name.endsWith('.flv')), false)
})
```

`startWithCatalog` 按现有 `liveHttp.test.js` 的临时目录和 admin 登录来建，并把 `catalog`、`recordDir`、`roleId` 传给 `createApp`。`writeSampleFlv` 从 `server/test/recordMp4.test.js` 复制同一份 ffmpeg 样片写法。

把 `server/test/recordExport.test.js` 和 `server/test/liveHttp.test.js` 里“导出包含 `.flv`”的用例改成：先写入样片 FLV，调用 `packFinishedFlvs`，再断言导出包含 `.mp4`。未封装成功的 FLV 仍可被管理端导出，观众公开列表继续看不到未烧录文件。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/recordBurn.test.js server/test/liveHttp.test.js server/test/recordExport.test.js`

Expected: FAIL，`index.js` 还没有 `packFinishedFlvs`，上传后仍是 FLV。

- [ ] **Step 3: Call packing after archive, on startup, and after upload**

`server/src/index.js` 在 `catalog.archiveFinished(...)` 之后：

```javascript
catalog.archiveFinished({ streamKey, roleId, since: broadcastStartedAt })
broadcastStartedAt = 0
packFinishedFlvs({ recordDir, catalog }).catch(() => {})
```

服务 `listen` 之前：

```javascript
await packFinishedFlvs({ recordDir, catalog })
```

正在写入的直播文件位于 `live/<streamKey>/`。启动封装时跳过当前仍在推流的文件：若正式直播或角色试播正在进行，把对应 `live/<streamKey>/` 下的 `.flv` 放进 `skipIds`。

`server/src/http.js` 角色上传成功后：

```javascript
catalog.upload(roleId, { filename, bytes })
await packFinishedFlvs({ recordDir: catalog.recordDir || undefined, catalog })
```

如果 catalog 没有暴露 `recordDir`，给 `createRecordingCatalog` 增加 `rootDir()`，返回录像根目录。上传接口改为返回封装后的列表。

烧录导入仍可先收下 FLV，导入处理结束后对本地 `recordDir` 调用 `packFinishedFlvs`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordBurn.test.js server/test/liveHttp.test.js server/test/recordExport.test.js server/test/recordMp4.test.js`

Expected: PASS。`RECORD_BURN=0` 时仍然不跑 `convertFinishedFlvs` / `markFinishedRecordings`。

---

### Task 3: 推流后切出 HLS

**Files:**
- Create: `server/src/liveHls.js`
- Create: `server/test/liveHls.test.js`
- Modify: `server/src/relay.js`

**Interfaces:**
- Consumes: `ffmpeg-static`，本机 `http://127.0.0.1:${httpPort}/live/${streamName}.flv`
- Produces:
  - `createLiveHls({ hlsRoot, mediaHttpPort, ffmpegPath, spawnImpl, schedule, cancel })`
  - `hls.start({ name, streamName })`
  - `hls.stop(name)`
  - `hls.fileFor(urlPath)` 把 `/media/live.m3u8`、`/media/role-test.m3u8`、`/media/hls/live/...`、`/media/hls/role-test/...` 映射到磁盘文件
  - `startRelay` 增加 `onPublish(session)`、`onUnpublish(session)`

- [ ] **Step 1: Write the failing test**

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createLiveHls } from '../src/liveHls.js'

test('starting live hls writes into the live folder and stop clears it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-hls-'))
  const spawned = []
  const hls = createLiveHls({
    hlsRoot: root,
    mediaHttpPort: 8000,
    ffmpegPath: 'ffmpeg',
    spawnImpl(cmd, args) {
      spawned.push({ cmd, args })
      return { kill() { this.killed = true }, on() {}, killed: false }
    },
  })
  await hls.start({ name: 'live', streamName: 'room1' })
  assert.equal(spawned.length, 1)
  assert.equal(spawned[0].args.includes('http://127.0.0.1:8000/live/room1.flv'), true)
  assert.equal(spawned[0].args.includes('-hls_segment_type'), true)
  assert.equal(spawned[0].args.includes('fmp4'), true)
  assert.equal(hls.fileFor('/media/live.m3u8'), path.join(root, 'live', 'live.m3u8'))
  hls.stop('live')
  assert.equal(fs.existsSync(path.join(root, 'live')), false)
})

test('role-test hls uses a separate folder', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-hls-'))
  const hls = createLiveHls({
    hlsRoot: root,
    mediaHttpPort: 8000,
    ffmpegPath: 'ffmpeg',
    spawnImpl() { return { kill() {}, on() {} } },
  })
  await hls.start({ name: 'role-test', streamName: 'test1' })
  assert.equal(hls.fileFor('/media/role-test.m3u8'), path.join(root, 'role-test', 'live.m3u8'))
  assert.equal(hls.fileFor('/media/hls/role-test/init.mp4'), path.join(root, 'role-test', 'init.mp4'))
  assert.equal(hls.fileFor('/media/live.flv'), '')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test server/test/liveHls.test.js`

Expected: FAIL，`liveHls.js` 不存在。

- [ ] **Step 3: Implement the packager and relay hooks**

`server/src/liveHls.js`：

```javascript
import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)

function defaultFfmpeg() {
  try { return require('ffmpeg-static') || '' } catch { return '' }
}

const NAMES = {
  live: { playlist: '/media/live.m3u8', base: '/media/hls/live/' },
  'role-test': { playlist: '/media/role-test.m3u8', base: '/media/hls/role-test/' },
}

export function createLiveHls({
  hlsRoot,
  mediaHttpPort,
  ffmpegPath = defaultFfmpeg(),
  spawnImpl = spawn,
  schedule = setTimeout,
  cancel = clearTimeout,
} = {}) {
  const jobs = new Map()

  function dirFor(name) {
    return path.join(hlsRoot, name)
  }

  function clearDir(name) {
    try { fs.rmSync(dirFor(name), { recursive: true, force: true }) } catch { /* 停播后的临时分片可以下次覆盖 */ }
  }

  return {
    async start({ name, streamName }) {
      if (!NAMES[name] || !streamName || !ffmpegPath) return false
      this.stop(name)
      const dir = dirFor(name)
      fs.mkdirSync(dir, { recursive: true })
      const playlist = path.join(dir, 'live.m3u8')
      const child = spawnImpl(ffmpegPath, [
        '-hide_banner', '-loglevel', 'error',
        '-fflags', 'nobuffer',
        '-i', `http://127.0.0.1:${mediaHttpPort}/live/${streamName}.flv`,
        '-c', 'copy',
        '-f', 'hls',
        '-hls_time', '2',
        '-hls_list_size', '6',
        '-hls_flags', 'delete_segments+append_list+independent_segments',
        '-hls_segment_type', 'fmp4',
        '-hls_fmp4_init_filename', 'init.mp4',
        '-hls_base_url', NAMES[name].base,
        '-hls_segment_filename', path.join(dir, 'seg_%05d.m4s'),
        playlist,
      ], { windowsHide: true })
      jobs.set(name, child)
      child.on?.('exit', () => {
        if (jobs.get(name) === child) jobs.delete(name)
      })
      return true
    },
    stop(name) {
      const child = jobs.get(name)
      jobs.delete(name)
      try { child?.kill() } catch { /* 进程已经退出 */ }
      clearDir(name)
    },
    fileFor(urlPath) {
      if (urlPath === '/media/live.m3u8') return path.join(dirFor('live'), 'live.m3u8')
      if (urlPath === '/media/role-test.m3u8') return path.join(dirFor('role-test'), 'live.m3u8')
      const match = /^\/media\/hls\/(live|role-test)\/([A-Za-z0-9._-]+)$/.exec(urlPath)
      if (!match) return ''
      return path.join(dirFor(match[1]), match[2])
    },
  }
}
```

`server/src/relay.js` 的 `startRelay` 增加参数 `onPublish = () => {}`、`onUnpublish = () => {}`：

```javascript
server.on('postPublish', (session) => {
  setImmediate(() => {
    try { handlePublish(session, deps) } catch { /* 推流结束或尚未发布时不录 */ }
    try { onPublish(session) } catch { /* HLS 启动失败时页面继续等待画面 */ }
  })
})
server.on('donePublish', (session) => {
  try { onUnpublish(session) } catch { /* 停播时清 HLS */ }
})
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test server/test/liveHls.test.js`

Expected: PASS。

---

### Task 4: 对外提供 HLS，播放地址改成 m3u8

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/liveRoom.js`
- Modify: `server/src/index.js`
- Modify: `server/test/liveHttp.test.js`
- Modify: `server/test/liveRoom.test.js`

**Interfaces:**
- Consumes: `hls.fileFor(urlPath)`，`hls.start`，`hls.stop`
- Produces: `playbackUrl` 为 `/media/live.m3u8` 或 `/media/role-test.m3u8`；`GET` 这些地址和分片；`/media/live.flv` 与 `/media/role-test.flv` 返回 404

- [ ] **Step 1: Write the failing tests**

改这些断言：

- `server/test/liveRoom.test.js`：`playbackUrl` 期望 `/media/live.m3u8`
- `server/test/liveHttp.test.js`：开播、角色试播的 `playbackUrl` 改为对应 `.m3u8`
- 新增 HTTP 测试：临时目录写入 `live.m3u8` 和 `init.mp4`，`createApp({ hls })` 后 `GET /media/live.m3u8` 为 200 且 `content-type` 为 `application/vnd.apple.mpegurl`；文件不存在时 404；`GET /media/live.flv` 为 404

`createLiveRoom` 默认 `playbackPath` 改为 `/media/live.m3u8`。角色试播在 `index.js` 使用 `/media/role-test.m3u8`。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/liveRoom.test.js server/test/liveHttp.test.js`

Expected: FAIL，仍返回 `.flv`。

- [ ] **Step 3: Serve HLS and switch playback paths**

`createApp` 增加 `hls = null`。删掉两处 `proxyFlv` 直播分支，改为：

```javascript
if (req.method === 'GET' && hls && (url.pathname === '/media/live.m3u8' || url.pathname === '/media/role-test.m3u8' || url.pathname.startsWith('/media/hls/'))) {
  const file = hls.fileFor(url.pathname)
  if (!file || !fs.existsSync(file)) return send(res, 404, { error: 'not found' })
  const ext = path.extname(file).toLowerCase()
  const type = ext === '.m3u8' ? 'application/vnd.apple.mpegurl' : 'video/mp4'
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' })
  fs.createReadStream(file).pipe(res)
  return
}
```

`index.js`：

```javascript
const hls = createLiveHls({
  hlsRoot: path.join(root, 'data', 'hls'),
  mediaHttpPort,
})
```

`startRelay` 里：

```javascript
onPublish(session) {
  const streamPath = session?.streamPath || ''
  const liveKey = store.loadGuhwoo().streamKey
  const testKey = store.loadAccount().testStreamKey
  if (liveKey && streamPath === `/live/${liveKey}`) hls.start({ name: 'live', streamName: liveKey })
  if (testKey && streamPath === `/live/${testKey}`) hls.start({ name: 'role-test', streamName: testKey })
},
onUnpublish(session) {
  const streamPath = session?.streamPath || ''
  const liveKey = store.loadGuhwoo().streamKey
  const testKey = store.loadAccount().testStreamKey
  if (liveKey && streamPath === `/live/${liveKey}`) hls.stop('live')
  if (testKey && streamPath === `/live/${testKey}`) hls.stop('role-test')
},
```

`createApp({ ..., hls, media })`。房间关闭时如果推流已停，`donePublish` 会清 HLS；若房间先关、推流稍后结束，仍以 `donePublish` 为准。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveRoom.test.js server/test/liveHttp.test.js server/test/liveHls.test.js`

Expected: PASS。

---

### Task 5: 页面用 HLS 播放直播

**Files:**
- Create: `client/src/hlsPlayer.js`
- Create: `client/test/hlsPlayer.test.js`
- Modify: `client/src/watch.ts`
- Modify: `client/src/roleTestRoom.ts`
- Modify: `client/src/admin.ts`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `client/test/roleTestRoom.test.js`

**Interfaces:**
- Consumes: 播放地址 `.m3u8`
- Produces: `playHls(video, url, options) => { supported, play, stop }`

- [ ] **Step 1: Write the failing tests**

`client/test/hlsPlayer.test.js`：

```javascript
import test from 'node:test'
import assert from 'node:assert/strict'
import { playHls } from '../src/hlsPlayer.js'

test('iPhone uses the native playlist and starts muted', async () => {
  const video = {
    muted: false,
    src: '',
    playsInline: false,
    canPlayType: (type) => type === 'application/vnd.apple.mpegurl' ? 'maybe' : '',
    play: async () => {},
    pause() {},
    removeAttribute() {},
    load() {},
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
  }
  const playback = playHls(video, '/media/live.m3u8', { MediaSource: undefined })
  assert.equal(playback.supported, true)
  assert.equal(video.muted, true)
  assert.equal(video.src, '/media/live.m3u8')
  playback.stop()
})

test('a browser without native HLS feeds MediaSource', async () => {
  const calls = []
  class FakeMediaSource {
    static isTypeSupported() { return true }
    addEventListener(name, fn) { if (name === 'sourceopen') fn() }
    addSourceBuffer() {
      return {
        mode: '',
        updating: false,
        buffered: { length: 0 },
        addEventListener() {},
        appendBuffer() { calls.push('append') },
      }
    }
  }
  const video = {
    muted: false,
    src: '',
    canPlayType: () => '',
    play: async () => {},
    pause() {},
    removeAttribute() {},
    load() {},
    addEventListener() {},
    removeEventListener() {},
    setAttribute() {},
  }
  const playback = playHls(video, '/media/live.m3u8', {
    MediaSource: FakeMediaSource,
    fetchImpl: async (url) => ({
      ok: true,
      status: 200,
      text: async () => '#EXTM3U\n#EXT-X-MAP:URI="/media/hls/live/init.mp4"\n#EXTINF:2,\n/media/hls/live/seg_00001.m4s\n',
      arrayBuffer: async () => new ArrayBuffer(8),
    }),
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(playback.supported, true)
  assert.equal(video.muted, true)
  playback.stop()
})
```

`watchMarkup.test.js` 增加：

```javascript
test('watch live playback uses hls and no longer loads mpegts', () => {
  const script = fs.readFileSync(new URL('../src/watch.ts', import.meta.url), 'utf8')
  assert.match(script, /hlsPlayer/)
  assert.equal(script.includes('flvPlayer'), false)
  assert.equal(script.includes('/media/live.flv'), false)
})
```

`roleTestRoom.test.js` 把 `/media/live.flv` 断言保留，并增加试播源码包含 `hlsPlayer`、不包含 `flvPlayer`。`admin.ts` 默认试播地址改为 `/media/role-test.m3u8`。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test client/test/hlsPlayer.test.js client/test/watchMarkup.test.js client/test/roleTestRoom.test.js`

Expected: FAIL，`hlsPlayer.js` 不存在，页面仍引用 `flvPlayer`。

- [ ] **Step 3: Implement the player and switch the pages**

`client/src/hlsPlayer.js` 实现：

- 先把 video 设为 muted、playsinline。
- `video.canPlayType('application/vnd.apple.mpegurl')` 有值时，`video.src = url`，调用 `play()`。
- 否则用 `MediaSource` 或 `ManagedMediaSource`，MIME 为 `video/mp4; codecs="avc1.640028, mp4a.40.2"`。
- 每 700ms 拉播放列表；404 继续等，不改回 FLV。
- 新分片按顺序 `appendBuffer`。列表里的 URI 已是 `/media/hls/...`。
- `stop()` 清定时器、去掉 `src`、释放 object URL。
- 返回 `{ supported: true, play() { video.play() }, stop }`。MediaSource 和原生 HLS 都不可用时 `supported: false`。

`watch.ts`：

```javascript
function loadStreamPlayer() {
  streamPlayer ??= import('./hlsPlayer.js').then((mod) => ({ playPlatformStream: mod.playHls }))
  return streamPlayer
}
```

直播 `play()` 继续走现有 loading、播放按钮和 iPhone 静音逻辑。

`roleTestRoom.ts` 改为 `import { playHls } from './hlsPlayer.js'`，`playHls(video, start.playbackUrl, ...)`。

`admin.ts` 默认值改为 `/media/role-test.m3u8`。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/hlsPlayer.test.js client/test/watchMarkup.test.js client/test/roleTestRoom.test.js client/test/liveSound.test.js`

Expected: PASS。

---

### Task 6: 回放和管理后台只播 MP4

**Files:**
- Modify: `client/src/watch.ts`
- Modify: `client/src/admin.ts`
- Modify: `client/package.json`
- Modify: `client/test/watchMarkup.test.js`
- Delete: `client/src/flvPlayer.js`
- Modify or delete: `client/src/flvPlayback.js`、`client/test/flvPlayback.test.js`

**Interfaces:**
- Consumes: 公开回放 `kind: 'file'` 和 MP4 地址
- Produces: 关播回放、回放库预览都用原生 `<video>`

- [ ] **Step 1: Write the failing tests**

把 `watchMarkup.test.js` 中这些断言改掉：

- `item.kind || 'flv'` 改为 `item.kind || 'file'`
- 删除“iPhone replay arms the video before the tap”里对 `clip.kind === 'flv'` 和 `createReplayArm` 的要求；关播回放一律 `video.src = clip.url`
- `admin replay cards keep a play mark for flv files` 改为 MP4 预览仍先显示播放标记，点击后再创建 video

增加：

```javascript
test('client package no longer depends on mpegts', () => {
  const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.dependencies['mpegts.js'], undefined)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test client/test/watchMarkup.test.js`

Expected: FAIL，页面和 package 仍指向 FLV / mpegts。

- [ ] **Step 3: Switch replay playback and remove mpegts**

`watch.ts` 关播列表：

```javascript
...((body.replays || []).map((item) => ({ url: item.url, startedAt: item.startedAt || '', title: item.title || '', seconds: item.seconds || 0, kind: item.kind || 'file' }))),
```

所有 clip 都走现在 `kind === 'file'` 的原生播放分支。删掉 `loadStreamPlayer` 在回放里的用法；直播继续用 Task 5 的 HLS 加载。

`admin.ts` 删除 `isFlvReplay` 早退，所有回放卡片都可点开预览。封装失败留下的 FLV 仍显示在库里，预览失败时保持播放标记。

`client/package.json` 删除 `mpegts.js`。删除 `client/src/flvPlayer.js`。若 `flvPlayback.js` 不再被引用，删除它和 `client/test/flvPlayback.test.js`。在 `client` 目录执行 `npm install` 更新 lockfile。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/*.test.js`

Expected: PASS。

---

### Task 7: 本地回归和手机地址

**Files:**
- Test: `server/test/*.test.js`、`client/test/*.test.js`
- Runtime: 本地 `3010` 与 `5173`

**Interfaces:**
- Consumes: 前面全部任务
- Produces: 本地服务用 HLS 出画，回放库看到 MP4

- [ ] **Step 1: Run the full suites**

Run: `node --test server/test/*.test.js`

Expected: PASS。

Run: `node --test client/test/*.test.js`

Expected: PASS。

- [ ] **Step 2: Restart the local server and Vite**

只重启本地进程，不碰正式服。确认：

- `GET http://127.0.0.1:3010/api/live` 在直播中返回 `playbackUrl: "/media/live.m3u8"`
- 开播后 `GET http://127.0.0.1:5173/media/live.m3u8` 能拿到播放列表
- `GET http://127.0.0.1:5173/media/live.flv` 为 404

- [ ] **Step 3: Check the watch page on the phone address**

手机刷新 `http://192.168.10.155:5173/watch`。不点 Funloom 授权，除非用户同意。直播中应出现画面；iPhone 用系统播放器拉 m3u8。关播后回放库新文件是 MP4。

- [ ] **Step 4: Confirm production constraints were not changed**

Run: `node --test server/test/recordBurn.test.js`

Expected: PASS。没有部署，没有改正式服 `RECORD_BURN=0`。

---

## Self-Review

- 直播 HLS、iPhone 原生播放、MediaSource、静音自动播放：Task 3–5。
- 关播封装 MP4、失败保留 FLV、启动补封装、上传收成 MP4：Task 1–2。
- 回放、导出、烧录改读 MP4：Task 2 和 Task 6。烧录队列本来就能读 MP4。
- 公开回放仍只列出已烧录 MP4：不改 `publicReplays` 的烧录判断。
- `RECORD_BURN=0` 不烧录：Task 2 和 Task 7。
- 不提交、不部署：Global Constraints 和 Task 7。
