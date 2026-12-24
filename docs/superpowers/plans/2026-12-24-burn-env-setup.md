# 烧录页一键安装烧录环境 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 本地烧录页增加「安装烧录环境」按钮，一键检查并补齐 Node、项目依赖、ffmpeg-static、临时目录和 NVIDIA 驱动；正式服拒绝安装。

**Architecture:** 烧录开关继续由 `RECORD_BURN` 和基础页 `recordBurn` 共同决定。`createBurnEnv` 负责检查和安装，HTTP 只在烧录开启时暴露状态和启动接口。页面轮询安装进度。测试注入检查和安装函数，不在单测里真装驱动。

**Tech Stack:** 现有 Node 直播服务、`ffmpeg-static`、Windows `nvidia-smi` / NVIDIA 静默安装包、`node:test`、管理后台 TypeScript 页面。

## Global Constraints

- 按钮放在烧录页工具栏，「导入」旁边。只有本地打开烧录、烧录页出现时才能看到。
- 正式服用 `RECORD_BURN=0` 强制关闭烧录。正式服不显示烧录页，安装接口直接拒绝，不安装 Node、ffmpeg 或驱动，也不改系统。
- 本地烧录开关关闭时，安装接口同样拒绝。
- 安装范围是整机：Node、项目依赖、`ffmpeg-static`、烧录临时目录、NVIDIA 驱动。
- 先检查，缺什么补什么。已经可用的步骤跳过，不重装，不重启。
- 安装假定当前已是管理员权限，静默执行，不弹授权框。
- 缺 NVIDIA 驱动时静默安装对应驱动。驱动安装明确要求重启时，自动重启电脑。
- 硬件编码不可用时退回现有 CPU 编码，这不算安装失败。
- 某一步失败时立刻停住，页面显示失败原因。已经完成的步骤保留，再点一次从缺的地方继续。
- 安装过程中直播服务保持运行。只有驱动安装明确要求重启时才自动重启。
- 用户未要求时不提交 git。
- 用户未授权时不部署、不改线上服务器。

## File Structure

- Create: `server/src/burnEnv.js` — 检查环境、按缺项安装、保存进度快照。
- Create: `server/test/burnEnv.test.js` — 跳过已就绪、补装 ffmpeg、无显卡走 CPU、失败停住。
- Modify: `server/src/recordMp4.js` — 导出 `resetVideoEncoder()`，安装 ffmpeg 或驱动后重新探测编码。
- Modify: `server/src/http.js` — `GET /api/admin/burn/env`、`POST /api/admin/burn/env/setup`。
- Modify: `server/src/index.js` — 创建 `burnEnv` 并交给 HTTP。
- Modify: `server/test/liveHttp.test.js` — 烧录关闭时环境接口 403；打开后可读取和启动。
- Modify: `client/admin.html` — 安装按钮和状态文字。
- Modify: `client/src/api.js` — 读取环境、开始安装。
- Modify: `client/src/admin.ts` — 打开烧录页读取状态，点击安装并轮询。
- Modify: `client/src/styles.css` — 安装状态排版。
- Modify: `client/test/watchMarkup.test.js` — 页面有安装按钮。
- Modify: `client/test/api.test.js` — 环境接口路径。

`createBurnEnv` 快照字段：

```js
{
  ready: false,
  installing: false,
  step: '',
  encoder: '',
  error: '',
  message: '',
  reboot: false
}
```

`step` 取值：`node`、`deps`、`ffmpeg`、`temp`、`nvidia`、`encoder`。  
就绪时 `message` 为 `烧录环境已就绪`，`encoder` 为 `h264_nvenc` 或 `libx264`。

---

### Task 1: 检查并补齐烧录环境

**Files:**
- Create: `server/src/burnEnv.js`
- Create: `server/test/burnEnv.test.js`
- Modify: `server/src/recordMp4.js`

**Interfaces:**
- Consumes: `burnTempDir(projectRoot)`、`videoEncoder()` from `server/src/recordMp4.js`
- Produces: `createBurnEnv({ projectRoot, inspect, install, reboot })`，返回 `{ snapshot, start }`；`resetVideoEncoder()`

- [ ] **Step 1: Write the failing test**

创建 `server/test/burnEnv.test.js`：

```js
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createBurnEnv } from '../src/burnEnv.js'

function rootDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'burn-env-'))
}

test('ready environment skips install and reports the encoder', async () => {
  const calls = []
  const env = createBurnEnv({
    projectRoot: rootDir(),
    inspect: async () => ({
      node: true,
      deps: true,
      ffmpeg: true,
      temp: true,
      nvidiaGpu: true,
      nvidiaDriver: true,
      encoder: 'h264_nvenc',
    }),
    install: async (step) => { calls.push(step) },
  })
  const snap = await env.start()
  assert.deepEqual(calls, [])
  assert.equal(snap.ready, true)
  assert.equal(snap.encoder, 'h264_nvenc')
  assert.equal(snap.message, '烧录环境已就绪')
})

test('missing ffmpeg-static is installed and later steps continue', async () => {
  const state = {
    node: true,
    deps: true,
    ffmpeg: false,
    temp: false,
    nvidiaGpu: false,
    nvidiaDriver: false,
    encoder: 'libx264',
  }
  const calls = []
  const env = createBurnEnv({
    projectRoot: rootDir(),
    inspect: async () => ({ ...state }),
    install: async (step) => {
      calls.push(step)
      if (step === 'ffmpeg') state.ffmpeg = true
      if (step === 'temp') state.temp = true
    },
  })
  const snap = await env.start()
  assert.deepEqual(calls, ['ffmpeg', 'temp'])
  assert.equal(snap.ready, true)
  assert.equal(snap.encoder, 'libx264')
})

test('machine without NVIDIA GPU uses CPU encoding and skips driver install', async () => {
  const calls = []
  const env = createBurnEnv({
    projectRoot: rootDir(),
    inspect: async () => ({
      node: true,
      deps: true,
      ffmpeg: true,
      temp: true,
      nvidiaGpu: false,
      nvidiaDriver: false,
      encoder: 'libx264',
    }),
    install: async (step) => { calls.push(step) },
  })
  const snap = await env.start()
  assert.deepEqual(calls, [])
  assert.equal(snap.ready, true)
  assert.equal(snap.encoder, 'libx264')
})

test('failed ffmpeg install stops and keeps the error', async () => {
  const env = createBurnEnv({
    projectRoot: rootDir(),
    inspect: async () => ({
      node: true,
      deps: true,
      ffmpeg: false,
      temp: false,
      nvidiaGpu: false,
      nvidiaDriver: false,
      encoder: '',
    }),
    install: async (step) => {
      if (step === 'ffmpeg') throw new Error('ffmpeg 安装失败')
    },
  })
  const snap = await env.start()
  assert.equal(snap.ready, false)
  assert.equal(snap.installing, false)
  assert.equal(snap.error, 'ffmpeg 安装失败')
})

test('second start while installing returns the current snapshot', async () => {
  let release
  const env = createBurnEnv({
    projectRoot: rootDir(),
    inspect: async () => ({
      node: true,
      deps: false,
      ffmpeg: true,
      temp: true,
      nvidiaGpu: false,
      nvidiaDriver: false,
      encoder: 'libx264',
    }),
    install: () => new Promise((resolve) => { release = resolve }),
  })
  const first = env.start()
  await new Promise((resolve) => setTimeout(resolve, 20))
  const second = await env.start()
  assert.equal(second.installing, true)
  release()
  await first
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/burnEnv.test.js`  
Working directory: `D:\workspace\project\p20261217\server`  
Expected: FAIL with `Cannot find module '../src/burnEnv.js'`

- [ ] **Step 3: Write minimal implementation**

在 `server/src/recordMp4.js` 的 `videoEncoder` 旁增加：

```js
export function resetVideoEncoder() {
  cachedEncoder = ''
}
```

创建 `server/src/burnEnv.js`：

```js
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { burnTempDir, resetVideoEncoder, videoEncoder } from './recordMp4.js'

const require = createRequire(import.meta.url)
const STEP_ERROR = {
  node: 'Node 不可用',
  deps: '依赖安装失败',
  ffmpeg: 'ffmpeg 安装失败',
  temp: '依赖安装失败',
  nvidia: 'NVIDIA 驱动安装失败',
}

function ffmpegFile() {
  try {
    const file = require('ffmpeg-static') || ''
    return file && fs.existsSync(file) ? file : ''
  } catch {
    return ''
  }
}

function depsReady(serverDir) {
  const names = ['@funloom/sdk', '@napi-rs/canvas', 'ffmpeg-static', 'node-media-server', 'tencentcloud-sdk-nodejs-tms', 'ws']
  return names.every((name) => fs.existsSync(path.join(serverDir, 'node_modules', name)))
}

function run(command, args, cwd) {
  return spawnSync(command, args, { cwd, encoding: 'utf8', windowsHide: true, shell: process.platform === 'win32' })
}

function nvidiaGpuName() {
  if (process.platform !== 'win32') return ''
  const result = run('powershell', ['-NoProfile', '-Command', 'Get-CimInstance Win32_VideoController | Select-Object -ExpandProperty Name'])
  return String(result.stdout || '').split(/\r?\n/).map((line) => line.trim()).find((name) => /NVIDIA/i.test(name)) || ''
}

function nvidiaDriverReady() {
  const result = run('nvidia-smi', ['-L'])
  return result.status === 0
}

async function lookupNvidiaDriverUrl(gpuName) {
  const seriesRes = await fetch('https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=2&ParentID=1')
  const seriesXml = await seriesRes.text()
  const series = [...seriesXml.matchAll(/<Name>([^<]+)<\/Name>\s*<Value>([^<]+)<\/Value>/g)]
  const seriesHit = series.find((item) => gpuName.includes(item[1].replace('GeForce ', ''))) || series.find((item) => /RTX 30/i.test(item[1]) && /3050|RTX 30/i.test(gpuName))
  if (!seriesHit) throw new Error('NVIDIA 驱动安装失败')
  const productRes = await fetch(`https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=3&ParentID=${seriesHit[2]}`)
  const productXml = await productRes.text()
  const products = [...productXml.matchAll(/<Name>([^<]+)<\/Name>\s*<Value>([^<]+)<\/Value>/g)]
  const productHit = products.find((item) => gpuName.includes(item[1])) || products.find((item) => /3050/.test(item[1]) && /3050/.test(gpuName))
  if (!productHit) throw new Error('NVIDIA 驱动安装失败')
  const osRes = await fetch(`https://www.nvidia.com/Download/API/lookupValueSearch.aspx?TypeID=4&ParentID=${productHit[2]}`)
  const osXml = await osRes.text()
  const systems = [...osXml.matchAll(/<Name>([^<]+)<\/Name>\s*<Value>([^<]+)<\/Value>/g)]
  const osHit = systems.find((item) => /Windows 10\/11 64-bit/i.test(item[1])) || systems.find((item) => /64-bit/i.test(item[1]))
  if (!osHit) throw new Error('NVIDIA 驱动安装失败')
  const findUrl = `https://www.nvidia.com/Download/processFind.aspx?psid=${seriesHit[2]}&pfid=${productHit[2]}&osid=${osHit[2]}&lid=1&whql=1&lang=en-us&ctk=0`
  const findRes = await fetch(findUrl)
  const html = await findRes.text()
  const href = /href="(https:\/\/www\.nvidia\.com\/Download\/driverResults\.aspx\/\d+\/en-us\/?)"/i.exec(html)
    || /href="(\/Download\/driverResults\.aspx\/\d+\/en-us\/?)"/i.exec(html)
  if (!href) throw new Error('NVIDIA 驱动安装失败')
  const resultUrl = href[1].startsWith('http') ? href[1] : `https://www.nvidia.com${href[1]}`
  const resultHtml = await (await fetch(resultUrl)).text()
  const download = /href="(https:\/\/[^"]+\.exe)"/i.exec(resultHtml)
  if (!download) throw new Error('NVIDIA 驱动安装失败')
  return download[1]
}

async function downloadFile(url, dest) {
  const res = await fetch(url)
  if (!res.ok) throw new Error('NVIDIA 驱动安装失败')
  fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()))
}

export async function inspectBurnEnv(projectRoot) {
  const serverDir = path.join(projectRoot, 'server')
  resetVideoEncoder()
  return {
    node: Boolean(process.versions.node),
    deps: depsReady(serverDir),
    ffmpeg: Boolean(ffmpegFile()),
    temp: fs.existsSync(burnTempDir(projectRoot)),
    nvidiaGpu: Boolean(nvidiaGpuName()),
    nvidiaDriver: nvidiaDriverReady(),
    encoder: ffmpegFile() ? videoEncoder() : '',
  }
}

export async function installBurnStep(step, projectRoot) {
  const serverDir = path.join(projectRoot, 'server')
  if (step === 'node') {
    if (!process.versions.node) throw new Error(STEP_ERROR.node)
    return
  }
  if (step === 'deps') {
    const result = run('npm', ['install'], serverDir)
    if (result.status !== 0 || !depsReady(serverDir)) throw new Error(STEP_ERROR.deps)
    return
  }
  if (step === 'ffmpeg') {
    const result = run('npm', ['install', 'ffmpeg-static'], serverDir)
    if (result.status !== 0 || !ffmpegFile()) throw new Error(STEP_ERROR.ffmpeg)
    return
  }
  if (step === 'temp') {
    fs.mkdirSync(burnTempDir(projectRoot), { recursive: true })
    return
  }
  if (step === 'nvidia') {
    const gpu = nvidiaGpuName()
    if (!gpu || nvidiaDriverReady()) return
    const dest = path.join(burnTempDir(projectRoot), 'nvidia-driver.exe')
    fs.mkdirSync(burnTempDir(projectRoot), { recursive: true })
    await downloadFile(await lookupNvidiaDriverUrl(gpu), dest)
    const result = run(dest, ['-s', '-noreboot'])
    if (result.status === 1) return { reboot: true }
    if (result.status !== 0) throw new Error(STEP_ERROR.nvidia)
  }
}

function missingSteps(info) {
  const steps = []
  if (!info.node) steps.push('node')
  if (!info.deps) steps.push('deps')
  if (!info.ffmpeg) steps.push('ffmpeg')
  if (!info.temp) steps.push('temp')
  if (info.nvidiaGpu && !info.nvidiaDriver) steps.push('nvidia')
  return steps
}

export function createBurnEnv({
  projectRoot,
  inspect = () => inspectBurnEnv(projectRoot),
  install = (step) => installBurnStep(step, projectRoot),
  reboot = () => { run('shutdown', ['/r', '/t', '5']) },
} = {}) {
  let installing = false
  let current = {
    ready: false,
    installing: false,
    step: '',
    encoder: '',
    error: '',
    message: '',
    reboot: false,
  }

  function snapshot() {
    return { ...current }
  }

  async function refreshReady() {
    const info = await inspect()
    const encoder = info.encoder || (info.ffmpeg ? 'libx264' : '')
    const ready = missingSteps(info).length === 0 && Boolean(encoder)
    current = {
      ready,
      installing: false,
      step: ready ? 'encoder' : '',
      encoder,
      error: '',
      message: ready ? '烧录环境已就绪' : '',
      reboot: false,
    }
    return snapshot()
  }

  async function start() {
    if (installing) return snapshot()
    installing = true
    current = { ...current, installing: true, error: '', message: '', reboot: false }
    try {
      let info = await inspect()
      for (const step of missingSteps(info)) {
        current = { ...current, installing: true, step, error: '', message: '' }
        const result = await install(step, projectRoot)
        if (result?.reboot) {
          current = { ...current, installing: false, step: 'nvidia', reboot: true, message: 'NVIDIA 驱动已安装，即将重启' }
          reboot()
          return snapshot()
        }
        info = await inspect()
      }
      resetVideoEncoder()
      info = await inspect()
      const encoder = info.encoder || 'libx264'
      current = {
        ready: missingSteps(info).length === 0,
        installing: false,
        step: 'encoder',
        encoder,
        error: '',
        message: missingSteps(info).length === 0 ? '烧录环境已就绪' : '',
        reboot: false,
      }
      if (!current.ready) current.error = STEP_ERROR[missingSteps(info)[0]] || '依赖安装失败'
      return snapshot()
    } catch (reason) {
      current = {
        ...current,
        ready: false,
        installing: false,
        error: reason instanceof Error ? reason.message : String(reason),
        message: '',
      }
      return snapshot()
    } finally {
      installing = current.reboot ? installing : false
      if (!current.reboot) installing = false
    }
  }

  refreshReady().catch(() => {})
  return { snapshot, start, refreshReady }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/burnEnv.test.js`  
Working directory: `D:\workspace\project\p20261217\server`  
Expected: PASS，5 tests

- [ ] **Step 5: Commit**

用户未要求时跳过提交。

---

### Task 2: 烧录环境管理接口

**Files:**
- Modify: `server/src/http.js`
- Modify: `server/src/index.js`
- Modify: `server/test/liveHttp.test.js`

**Interfaces:**
- Consumes: `createBurnEnv().snapshot()`、`createBurnEnv().start()`、`requireBurn`
- Produces: `GET /api/admin/burn/env`、`POST /api/admin/burn/env/setup`

- [ ] **Step 1: Write the failing test**

在 `server/test/liveHttp.test.js` 的 `startWithBurn` 增加可选 `burnEnv`，并把它传给 `createApp`。然后追加：

```js
test('burn env routes stay closed when local burn is off', async () => {
  const { base, headers } = await startWithBurn({ recordBurn: false, enabled: true })
  const denied = await fetch(base + '/api/admin/burn/env', { headers })
  assert.equal(denied.status, 403)
  const setup = await fetch(base + '/api/admin/burn/env/setup', { method: 'POST', headers })
  assert.equal(setup.status, 403)
})

test('burn env can be read and setup started when local burn is on', async () => {
  let started = 0
  const burnEnv = {
    snapshot: () => ({ ready: true, installing: false, step: 'encoder', encoder: 'h264_nvenc', error: '', message: '烧录环境已就绪', reboot: false }),
    start: async () => {
      started += 1
      return { ready: true, installing: false, step: 'encoder', encoder: 'h264_nvenc', error: '', message: '烧录环境已就绪', reboot: false }
    },
  }
  const { base, headers } = await startWithBurn({ recordBurn: true, enabled: true, burnEnv })
  const listed = await fetch(base + '/api/admin/burn/env', { headers })
  assert.equal(listed.status, 200)
  assert.equal((await listed.json()).encoder, 'h264_nvenc')
  const setup = await fetch(base + '/api/admin/burn/env/setup', { method: 'POST', headers })
  assert.equal(setup.status, 200)
  assert.equal(started, 1)
})
```

把 `startWithBurn` 改成：

```js
async function startWithBurn({ recordBurn = true, enabled = false, burnEnv = null } = {}) {
  // 现有准备代码保持不变
  const server = createApp({
    store, adminToken: 'secret', allowedOrigins: ['http://localhost:5173'], room, voices: async () => [],
    adminUsers: adminUsersFor(root), catalog, avatarDir, recordBurn, burnQueue, burnEnv,
  })
  // 其余返回保持不变
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/liveHttp.test.js`  
Working directory: `D:\workspace\project\p20261217\server`  
Expected: FAIL，`/api/admin/burn/env` 不是 200/403 的目标行为，当前会落到未处理路径

- [ ] **Step 3: Write minimal implementation**

`createApp` 参数增加 `burnEnv = null`。

在 `requireBurn` 通过后、现有 `GET /api/admin/burn` 之前加入：

```js
if (req.method === 'GET' && url.pathname === '/api/admin/burn/env') {
  if (!burnEnv) return send(res, 404, { error: 'not found' })
  return send(res, 200, burnEnv.snapshot())
}
if (req.method === 'POST' && url.pathname === '/api/admin/burn/env/setup') {
  if (!burnEnv) return send(res, 404, { error: 'not found' })
  burnEnv.start().catch(() => {})
  return send(res, 200, burnEnv.snapshot())
}
```

`server/src/index.js`：

```js
import { createBurnEnv } from './burnEnv.js'
```

在 `burnQueue` 之后：

```js
const burnEnv = createBurnEnv({ projectRoot: root })
```

`createApp({...})` 增加 `burnEnv`。

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/liveHttp.test.js test/burnEnv.test.js`  
Working directory: `D:\workspace\project\p20261217\server`  
Expected: PASS

- [ ] **Step 5: Commit**

用户未要求时跳过提交。

---

### Task 3: 烧录页安装按钮

**Files:**
- Modify: `client/admin.html`
- Modify: `client/src/api.js`
- Modify: `client/src/admin.ts`
- Modify: `client/src/styles.css`
- Modify: `client/test/watchMarkup.test.js`
- Modify: `client/test/api.test.js`

**Interfaces:**
- Consumes: `GET /api/admin/burn/env`、`POST /api/admin/burn/env/setup`
- Produces: 烧录页按钮 `#burn-setup`、状态 `#burn-env`

- [ ] **Step 1: Write the failing test**

在 `client/test/watchMarkup.test.js` 追加：

```js
test('burn tab can install the local burn environment', () => {
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const script = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const api = fs.readFileSync(new URL('../src/api.js', import.meta.url), 'utf8')
  assert.match(admin, /id="burn-setup"/)
  assert.match(admin, /安装烧录环境/)
  assert.match(admin, /id="burn-env"/)
  assert.match(script, /setupBurnEnv/)
  assert.match(script, /烧录环境已就绪/)
  assert.match(api, /\/api\/admin\/burn\/env/)
  assert.match(api, /\/api\/admin\/burn\/env\/setup/)
})
```

在 `client/test/api.test.js` 追加：

```js
test('burn env setup posts to the admin burn env route', async () => {
  const calls = []
  const client = api('http://localhost:3000', () => 'secret', async (url, options) => {
    calls.push([url, options.method])
    return { ok: true, json: async () => ({ ready: true }) }
  })
  await client.getBurnEnv()
  await client.setupBurnEnv()
  assert.equal(calls[0][0], 'http://localhost:3000/api/admin/burn/env')
  assert.equal(calls[1][0], 'http://localhost:3000/api/admin/burn/env/setup')
  assert.equal(calls[1][1], 'POST')
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test test/watchMarkup.test.js test/api.test.js`  
Working directory: `D:\workspace\project\p20261217\client`  
Expected: FAIL，找不到 `burn-setup` 或 `getBurnEnv`

- [ ] **Step 3: Write minimal implementation**

`client/admin.html` 烧录工具栏改成：

```html
<div class="burn-toolbar">
  <label class="burn-import">导入 <input id="burn-import" type="file" multiple /></label>
  <button type="button" id="burn-setup">安装烧录环境</button>
  <button type="button" id="burn-start">开始</button>
  <button type="button" id="burn-pause">暂停</button>
  <button type="button" id="burn-resume">恢复</button>
</div>
<p class="mask" id="burn-env"></p>
```

`client/src/api.js` 在 `getBurn` 旁增加：

```js
getBurnEnv: () => request('/api/admin/burn/env'),
setupBurnEnv: () => request('/api/admin/burn/env/setup', { method: 'POST' }),
```

`client/src/admin.ts`：

```ts
const burnSetup = document.querySelector<HTMLButtonElement>('#burn-setup')!
const burnEnv = document.querySelector<HTMLElement>('#burn-env')!
let burnEnvPoll = 0

function burnStepText(step: string) {
  if (step === 'node') return '检查 Node'
  if (step === 'deps') return '安装依赖'
  if (step === 'ffmpeg') return '检查 ffmpeg'
  if (step === 'temp') return '检查 ffmpeg'
  if (step === 'nvidia') return '检查 NVIDIA 驱动'
  if (step === 'encoder') return '检查 NVIDIA 驱动'
  return ''
}

function paintBurnEnv(body: { ready?: boolean, installing?: boolean, step?: string, encoder?: string, error?: string, message?: string }) {
  burnSetup.disabled = body.installing === true
  burnSetup.textContent = body.installing ? '安装中' : '安装烧录环境'
  if (body.error) {
    burnEnv.hidden = false
    burnEnv.textContent = body.error
    return
  }
  if (body.installing) {
    burnEnv.hidden = false
    burnEnv.textContent = burnStepText(body.step || '')
    return
  }
  if (body.ready) {
    burnEnv.hidden = false
    const encoder = body.encoder === 'h264_nvenc' ? 'NVIDIA 硬件编码' : 'CPU 编码'
    burnEnv.textContent = `烧录环境已就绪，当前使用${encoder}`
    return
  }
  burnEnv.hidden = true
  burnEnv.textContent = ''
}

async function refreshBurnEnv() {
  paintBurnEnv(await client().getBurnEnv())
}

function startBurnEnvPoll() {
  window.clearInterval(burnEnvPoll)
  burnEnvPoll = window.setInterval(() => {
    if (panelBurn.hidden) return
    refreshBurnEnv().catch(() => {})
  }, 1000)
}

burnSetup.addEventListener('click', async () => {
  if (burnSetup.disabled) return
  try {
    paintBurnEnv(await client().setupBurnEnv())
    startBurnEnvPoll()
  } catch (reason) {
    showError(reason)
  }
})
```

烧录页签点击改为同时读取环境和列表：

```ts
tabBurn.addEventListener('click', () => {
  showConfig('burn')
  refreshBurn().catch((reason) => showError(reason))
  refreshBurnEnv().catch((reason) => showError(reason))
  startBurnPoll()
  startBurnEnvPoll()
})
```

`client/src/styles.css` 增加：

```css
#burn-env {
  margin: 0 0 12px;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test test/watchMarkup.test.js test/api.test.js`  
Working directory: `D:\workspace\project\p20261217\client`  
Expected: PASS

再运行：`npm run build`  
Working directory: `D:\workspace\project\p20261217\client`  
Expected: 构建成功

- [ ] **Step 5: Commit**

用户未要求时跳过提交。

---

### Task 4: 全量回归

**Files:**
- Test: `server/test/*.test.js`
- Test: `client/test/*.test.js`

**Interfaces:**
- Consumes: Task 1-3 的接口和页面
- Produces: 本地测试通过记录

- [ ] **Step 1: Run server tests**

Run: `npm test`  
Working directory: `D:\workspace\project\p20261217\server`  
Expected: 全部通过。若出现已知的 `closing official live clears the snapshot` 偶发失败，重跑一次。

- [ ] **Step 2: Run client tests**

Run: `node --test test/*.test.js`  
Working directory: `D:\workspace\project\p20261217\client`  
Expected: 全部通过

- [ ] **Step 3: Confirm production stays locked**

不要改正式服。本地确认 `recordBurn: false` 时 `/api/admin/burn/env` 仍返回 403。

- [ ] **Step 4: Commit**

用户未要求时跳过提交。
