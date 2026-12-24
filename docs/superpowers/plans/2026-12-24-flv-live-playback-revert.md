# 直播画面改回 FLV Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 观众页和角色试播重新直接播放 FLV，停止 HLS 直播播放，回放继续用 MP4。

**Architecture:** RTMP 收流保持不变。`/api/live` 和角色试播返回 `/media/live.flv`、`/media/role-test.flv`。页面用 mpegts.js 播放 FLV。服务端不再切 HLS，也不再提供 m3u8 和分片。关播后仍把已结束 FLV 封装成 MP4。

**Tech Stack:** 现有 Node 直播服务、`node-media-server`、`mpegts.js`、`node:test`。

## Global Constraints

- 主播推流仍走现在的 RTMP，收流地址和开播流程不变。
- 开播后，正式直播播放 `/media/live.flv`，角色试播播放 `/media/role-test.flv`。`/api/live` 和角色试播接口返回这两个地址，不再返回 `.m3u8`。
- 页面用 mpegts.js 播放 FLV，不再把 m3u8 改写成 FLV，也不再加载 HLS 播放器。
- 直播开播保持静音，画面出来后自动播放。浏览器拦住带声音自动播放时，先静音出画，用户点静音按钮再开声音。现有静音按钮和图标保持不变。
- 服务端停止切 HLS，也不再提供 `/media/live.m3u8`、`/media/role-test.m3u8` 和 `/media/hls/` 分片。
- 试播期间加的播放调试日志去掉，包括 `/api/playback-debug`。
- 直播过程中，媒体服务仍可先写 FLV。关播并归档后，把已结束的 FLV 原样封装成 MP4。
- 回放库、角色回放、观众关播回放、导出和烧录仍以 MP4 为成片格式。
- 这次只改本地，不部署正式服，正式服继续 `RECORD_BURN=0`。
- 不改 Funloom 登录，不改房间开关播规则。
- 不改回放 MP4 封装、导出和烧录。
- 移动端自动出声、字幕和画面同步，这次不做。
- 不提交，除非用户另外说明。

---

## File Structure

- Modify: `server/src/liveRoom.js` — 默认播放地址改回 `/media/live.flv`。
- Modify: `server/src/index.js` — 角色试播地址改回 `/media/role-test.flv`；去掉 HLS 启停。
- Modify: `server/src/http.js` — 保留 FLV 代理；去掉 HLS 路由、`hls` 参数、播放调试接口和 HLS 请求日志。
- Modify: `server/test/liveRoom.test.js`、`server/test/liveHttp.test.js` — 断言 FLV 地址，并确认 m3u8 不再提供。
- Delete: `server/src/liveHls.js`、`server/test/liveHls.test.js`。
- Modify: `client/src/livePlayer.js` — 直接把传入的 FLV 地址交给 `flvPlayer.js`。
- Modify: `client/src/admin.ts` — 角色试播缺省地址改回 `/media/role-test.flv`。
- Modify: `client/test/watchMarkup.test.js`、`client/test/roleTestRoom.test.js`。
- Delete: `client/src/liveStreamUrl.js`、`client/src/hlsPlayer.js`、`client/test/livePlayer.test.js`、`client/test/hlsPlayer.test.js`。
- Keep: `client/src/flvPlayer.js`、`client/src/flvPlayback.js`、`client/package.json` 里的 `mpegts.js`、静音按钮、MP4 回放封装。

---

### Task 1: 直播接口改回 FLV 地址

**Files:**
- Modify: `server/src/liveRoom.js:24`
- Modify: `server/src/index.js:128`
- Modify: `server/test/liveRoom.test.js:61`
- Modify: `server/test/liveHttp.test.js:138,780-781,795,802,812,866,919,1025,1078,1105`

**Interfaces:**
- Consumes: `createLiveRoom({ playbackPath })`
- Produces: 正式直播 `playbackUrl` 为 `/media/live.flv`；角色试播 `playbackUrl` 为 `/media/role-test.flv`

- [ ] **Step 1: Write the failing tests**

把 `server/test/liveRoom.test.js` 里开播后的断言改成：

```javascript
assert.equal(room.getState().playbackUrl, '/media/live.flv')
```

把 `server/test/liveHttp.test.js` 里所有直播播放地址从 `.m3u8` 改成对应 `.flv`：

```javascript
assert.equal((await started.json()).playbackUrl, '/media/live.flv')
```

```javascript
const room = roomFor('/media/live.flv')
const roleTest = roomFor('/media/role-test.flv')
```

```javascript
assert.equal(body.playbackUrl, '/media/role-test.flv')
assert.equal(official.playbackUrl, '/media/live.flv')
```

其余 `playbackPath: '/media/role-test.m3u8'` 全部改成 `playbackPath: '/media/role-test.flv'`。

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test server/test/liveRoom.test.js server/test/liveHttp.test.js`

Expected: FAIL，实际地址仍是 `/media/live.m3u8` 或 `/media/role-test.m3u8`。

- [ ] **Step 3: Write minimal implementation**

`server/src/liveRoom.js`：

```javascript
playbackPath = '/media/live.flv',
```

`server/src/index.js` 角色试播房间：

```javascript
playbackPath: '/media/role-test.flv',
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveRoom.test.js server/test/liveHttp.test.js`

Expected: 与播放地址相关的断言通过。HLS 路由测试可以暂时仍按旧行为，下一任务再改。

---

### Task 2: 停止提供 HLS，并去掉播放调试接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/test/liveHttp.test.js:69-132`

**Interfaces:**
- Consumes: `media.httpPort`、`media.streamName()`、`media.testStreamName()`
- Produces: `GET /media/live.flv`、`GET /media/role-test.flv`；`/media/live.m3u8`、`/media/role-test.m3u8`、`/media/hls/*`、`POST /api/playback-debug` 不再处理

- [ ] **Step 1: Write the failing test**

把 `server/test/liveHttp.test.js` 的 HLS 测试整段换成：

```javascript
test('live flv paths are proxied and hls paths are gone', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'live-http-flv-'))
  const store = createConfigStore({ dataDir: path.join(root, 'data'), projectRoot: root })
  const room = createLiveRoom({
    openSession: async () => ({ sessionId: 'sess_1', ready: async () => {}, userText: async () => {}, subscribe: () => () => {}, close: async () => {} }),
  })
  const missingMedia = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root),
  })
  const missingBase = await listen(missingMedia)
  assert.equal((await fetch(missingBase + '/media/live.flv')).status, 404)
  assert.equal((await fetch(missingBase + '/media/role-test.flv')).status, 404)
  assert.equal((await fetch(missingBase + '/media/live.m3u8')).status, 404)
  assert.equal((await fetch(missingBase + '/media/role-test.m3u8')).status, 404)
  assert.equal((await fetch(missingBase + '/media/hls/live/init.mp4')).status, 404)
  assert.equal((await fetch(missingBase + '/api/playback-debug', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 404)
  missingMedia.close()

  const upstream = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'video/x-flv' })
    res.end('FLV')
  })
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve))
  const flvPort = upstream.address().port
  const flvApp = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root),
    media: { httpPort: flvPort, streamName: () => 'livekey', testStreamName: () => 'testkey' },
  })
  const flvBase = await listen(flvApp)
  const liveFlv = await fetch(flvBase + '/media/live.flv')
  assert.equal(liveFlv.status, 200)
  assert.equal(liveFlv.headers.get('content-type'), 'video/x-flv')
  assert.equal(await liveFlv.text(), 'FLV')
  const roleFlv = await fetch(flvBase + '/media/role-test.flv')
  assert.equal(roleFlv.status, 200)
  assert.equal(await roleFlv.text(), 'FLV')
  upstream.close()
  flvApp.close()
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "live flv paths are proxied and hls paths are gone" server/test/liveHttp.test.js`

Expected: FAIL，因为 `/media/live.m3u8` 或 `/api/playback-debug` 还不是 404。若测试名尚未替换，先改测试再跑。

- [ ] **Step 3: Write minimal implementation**

`server/src/http.js`：

- 删除 `import { rewriteHlsPlaylist } from './liveHls.js'`
- 删除 `sendHls`
- `createApp` 参数去掉 `hls = null`
- 删除这段日志：

```javascript
if (url.pathname === '/media/live.m3u8' || url.pathname === '/media/role-test.m3u8' || url.pathname.startsWith('/media/hls/') || url.pathname === '/media/live.flv' || url.pathname === '/media/role-test.flv') {
  console.log(`[hls] ${req.method} ${url.pathname} range=${req.headers.range || '-'} ua=${req.headers['user-agent'] || '-'}`)
}
```

- 删除 `POST /api/playback-debug`
- 删除 HLS 文件路由整段
- 保留现有 `proxyFlv` 和两个 FLV GET 路由

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/liveHttp.test.js`

Expected: PASS

---

### Task 3: 停止切 HLS

**Files:**
- Modify: `server/src/index.js`
- Modify: `server/test/recordBurn.test.js`
- Delete: `server/src/liveHls.js`
- Delete: `server/test/liveHls.test.js`

**Interfaces:**
- Consumes: 现有 `startRelay` 的 `onPublish` / `onUnpublish`
- Produces: 推流开始和结束时不再启动 ffmpeg HLS；`createApp` 不再接收 `hls`

- [ ] **Step 1: Write the failing test**

在 `server/test/recordBurn.test.js` 增加：

```javascript
test('the live server no longer starts hls playback', () => {
  const source = fs.readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')
  assert.equal(source.includes('createLiveHls'), false)
  assert.equal(source.includes('hls.start'), false)
  assert.equal(source.includes('/media/role-test.m3u8'), false)
  assert.equal(source.includes('packFinishedFlvs'), true)
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --test-name-pattern "the live server no longer starts hls playback" server/test/recordBurn.test.js`

Expected: FAIL，`index.js` 仍包含 `createLiveHls`。

- [ ] **Step 3: Write minimal implementation**

`server/src/index.js`：

- 删除 `import { createLiveHls } from './liveHls.js'`
- 删除 `const hls = createLiveHls(...)`
- `startRelay` 去掉 `onPublish` 和 `onUnpublish` 里的 HLS 启停；如果这两个回调因此变空，整段删掉
- `createApp({...})` 去掉 `hls,`

然后删除：

- `server/src/liveHls.js`
- `server/test/liveHls.test.js`

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test server/test/recordBurn.test.js server/test/liveHttp.test.js server/test/liveRoom.test.js`

Expected: PASS

---

### Task 4: 页面直接播放 FLV

**Files:**
- Modify: `client/src/livePlayer.js`
- Modify: `client/src/admin.ts:1432`
- Modify: `client/test/watchMarkup.test.js:100-107`
- Modify: `client/test/roleTestRoom.test.js`
- Delete: `client/src/liveStreamUrl.js`
- Delete: `client/src/hlsPlayer.js`
- Delete: `client/test/livePlayer.test.js`
- Delete: `client/test/hlsPlayer.test.js`

**Interfaces:**
- Consumes: `playPlatformStream(video, url, options)` from `client/src/flvPlayer.js`
- Produces: `client/src/livePlayer.js` 导出同一个 `playPlatformStream`，原样使用传入的 `/media/live.flv` 或 `/media/role-test.flv`

- [ ] **Step 1: Write the failing tests**

把 `client/test/watchMarkup.test.js` 的试播断言改成：

```javascript
test('watch live playback uses flv directly', () => {
  const script = fs.readFileSync(new URL('../src/watch.ts', import.meta.url), 'utf8')
  const picker = fs.readFileSync(new URL('../src/livePlayer.js', import.meta.url), 'utf8')
  const player = fs.readFileSync(new URL('../src/flvPlayer.js', import.meta.url), 'utf8')
  assert.match(script, /livePlayer/)
  assert.match(picker, /flvPlayer/)
  assert.equal(picker.includes('liveStreamUrl'), false)
  assert.equal(picker.includes('.m3u8'), false)
  assert.match(player, /mpegts/)
  assert.equal(fs.existsSync(new URL('../src/hlsPlayer.js', import.meta.url)), false)
  assert.equal(fs.existsSync(new URL('../src/liveStreamUrl.js', import.meta.url)), false)
})
```

在 `client/test/roleTestRoom.test.js` 增加：

```javascript
test('admin role test falls back to the flv playback url', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(source, /\/media\/role-test\.flv/)
  assert.equal(source.includes('/media/role-test.m3u8'), false)
})
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `node --test client/test/watchMarkup.test.js client/test/roleTestRoom.test.js`

Expected: FAIL，`livePlayer.js` 仍引用 `liveStreamUrl`，`admin.ts` 仍写着 `/media/role-test.m3u8`。

- [ ] **Step 3: Write minimal implementation**

`client/src/livePlayer.js`：

```javascript
export { playPlatformStream } from './flvPlayer.js'
```

`client/src/admin.ts`：

```javascript
playbackUrl: live.playbackUrl || '/media/role-test.flv',
```

删除：

- `client/src/liveStreamUrl.js`
- `client/src/hlsPlayer.js`
- `client/test/livePlayer.test.js`
- `client/test/hlsPlayer.test.js`

保留 `client/package.json` 的 `"mpegts.js": "^1.8.0"`，以及现有 `flvPlayer.js`、`flvPlayback.js`、静音按钮逻辑。

- [ ] **Step 4: Run tests to verify they pass**

Run: `node --test client/test/*.test.js`

Expected: PASS

---

### Task 5: 全量回归，并确认本地服务不再切 HLS

**Files:**
- Test: `client/test/*.test.js`
- Test: `server/test/*.test.js`

**Interfaces:**
- Consumes: Task 1-4 的 FLV 地址、FLV 代理、页面播放入口
- Produces: 本地测试通过；重启后的直播服务不再写 HLS

- [ ] **Step 1: Run the full automated tests**

Run: `node --test client/test/*.test.js`

Expected: PASS

Run: `node --test server/test/*.test.js`

Expected: PASS

- [ ] **Step 2: Confirm RECORD_BURN stays off in production tests**

Run: `node --test --test-name-pattern "RECORD_BURN" server/test/recordBurn.test.js`

Expected: PASS，且 `RECORD_BURN=0` 时不烧录。

- [ ] **Step 3: Restart the local live server after code changes**

如果本地 `3010` 仍是旧进程，先停掉再启动：

```powershell
Get-NetTCPConnection -LocalPort 3010 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
$env:PORT='3010'; node server/src/index.js
```

Expected: 日志出现 `局域网可访问 http://192.168.10.155:3010`，并且推流后不再出现 HLS / ffmpeg 切片日志。

- [ ] **Step 4: Check playback URLs on the running local server**

未开播时：

```powershell
curl.exe -s "http://127.0.0.1:5173/api/live"
curl.exe -s -o NUL -w "%{http_code}" "http://127.0.0.1:3010/media/live.m3u8"
```

Expected: `/api/live` 的 `playbackUrl` 为 `null`；`/media/live.m3u8` 为 `404`。

开播后由用户确认。不要代点 Funloom 授权。开播后 `/api/live` 的 `playbackUrl` 应为 `/media/live.flv`。用户用 iPhone 打开 `http://192.168.10.155:5173/watch`，确认能出画。声音若被浏览器拦住，静音按钮保持静音，点一下再开声音。
