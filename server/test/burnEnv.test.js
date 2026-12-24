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
  const state = {
    node: true,
    deps: false,
    ffmpeg: true,
    temp: true,
    nvidiaGpu: false,
    nvidiaDriver: false,
    encoder: 'libx264',
  }
  const env = createBurnEnv({
    projectRoot: rootDir(),
    inspect: async () => ({ ...state }),
    install: () => new Promise((resolve) => {
      release = () => {
        state.deps = true
        resolve()
      }
    }),
  })
  const first = env.start()
  await new Promise((resolve) => setTimeout(resolve, 20))
  const second = await env.start()
  assert.equal(second.installing, true)
  release()
  await first
})
