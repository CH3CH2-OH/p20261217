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
  const file = process.platform === 'win32' && command === 'npm' ? 'npm.cmd' : command
  return spawnSync(file, args, { cwd, encoding: 'utf8', windowsHide: true })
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
    if (installing) return snapshot()
    const info = await inspect()
    const encoder = info.encoder || (info.ffmpeg ? 'libx264' : '')
    const ready = missingSteps(info).length === 0 && Boolean(encoder)
    current = {
      ready,
      installing: false,
      step: ready ? 'encoder' : '',
      encoder,
      error: current.error && !ready ? current.error : '',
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
      const ready = missingSteps(info).length === 0
      current = {
        ready,
        installing: false,
        step: 'encoder',
        encoder,
        error: ready ? '' : (STEP_ERROR[missingSteps(info)[0]] || '依赖安装失败'),
        message: ready ? '烧录环境已就绪' : '',
        reboot: false,
      }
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
      if (!current.reboot) installing = false
    }
  }

  refreshReady().catch(() => {})
  return { snapshot, start, refreshReady }
}
