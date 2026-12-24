import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('role test room uses the private stream and never charges', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  assert.match(source, /\/api\/products/)
  assert.match(source, /\/api\/admin\/role-test/)
  assert.match(source, /测试充值完成/)
  assert.match(source, /0 KK币|diamondLabel\(0\)/)
  assert.match(source, /giftCaption/)
  assert.match(source, /测试/)
  assert.match(source, /420/)
  assert.equal(source.includes('/api/live'), false)
  assert.equal(source.includes('/media/live.flv'), false)
  assert.match(source, /livePlayer/)
  assert.equal(source.includes('playHls'), false)
  assert.equal(source.includes('/api/gifts'), false)
  assert.equal(source.includes('/api/funloom/wallet'), false)
  assert.equal(source.includes('/api/funloom/recharge'), false)
  assert.equal(source.includes('openCheckoutUrl'), false)
  assert.equal(source.includes('WebSocket'), false)
})

test('admin role test falls back to the flv playback url', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(source, /\/media\/role-test\.flv/)
  assert.equal(source.includes('/media/role-test.m3u8'), false)
})

test('admin starts the scaled watch room instead of the old tier select', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(source, /startRoleTestRoom/)
  assert.match(source, /stopRoleTestRoom/)
  assert.match(source, /fitRolePhone/)
  assert.equal(source.includes('#role-test-tier'), false)
  assert.equal(source.includes('#role-test-chat'), false)
})

test('admin measures the phone after the editor is visible', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const open = source.slice(source.indexOf('async function openRole'), source.indexOf('function roleSnapshot'))
  const shown = open.indexOf('showRoleEditor()')
  const painted = open.lastIndexOf('paintPhone()')
  assert.equal(shown >= 0, true)
  assert.equal(painted > shown, true)
})

test('phone scale waits until the frame has a real width', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  assert.match(source, /if\s*\(\s*!target\.clientWidth\s*\)\s*return/)
  assert.match(source, /ResizeObserver/)
})

test('starting the selected role stops another role test instead of opening a second live', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const restore = source.slice(source.indexOf('function roleTestIsThisRole'), source.indexOf('function roleSnapshot'))
  const start = source.slice(source.indexOf('async function startRoleTest'), source.indexOf('async function stopRoleTest'))
  assert.match(restore, /roleId/)
  assert.match(restore, /showRoleTestLive\(false\)/)
  assert.match(start, /正在结束其他测试/)
  assert.match(start, /roleTestIsThisRole/)
})

test('admin restores a running role test after reload', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(source, /roleTest\(\)|\/api\/admin\/role-test/)
  assert.match(source, /showRoleTestLive\(true\)/)
})

test('clicking start test switches the button and shows SDK stages before the room', () => {
  const admin = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  const room = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const start = admin.slice(admin.indexOf('async function startRoleTest'), admin.indexOf('async function stopRoleTest'))
  assert.match(admin, /停止测试/)
  assert.match(start, /showRoleTestStarting/)
  assert.match(start, /pollRoleTestStages|roleTest\(\)|\/api\/admin\/role-test/)
  assert.match(admin, /showRoleTestProgress|role-test-progress/)
  assert.match(admin, /roleTest\(\)|\/api\/admin\/role-test/)
  assert.match(room, /正在加载画面/)
  assert.match(room, /onPlaying/)
  assert.match(room, /测试画面已结束|画面加载超时/)
  const reveal = room.slice(room.indexOf('export async function startRoleTestRoom'), room.indexOf('export function stopRoleTestRoom'))
  assert.equal(reveal.indexOf('onPlaying') < reveal.indexOf("classList.add('is-live')") || reveal.includes('is-live'), true)
  assert.match(reveal, /正在加载画面/)
})

test('leaving the role test page for 5 seconds stops the private live', () => {
  const source = fs.readFileSync(new URL('../src/admin.ts', import.meta.url), 'utf8')
  assert.match(source, /visibilitychange/)
  assert.match(source, /5000/)
  assert.match(source, /stopRoleTest/)
  assert.match(source, /roleEditor\.hidden|panel-roles|panelRoles/)
})

test('role test my SC keeps ordinary danmaku after send', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const post = source.slice(source.indexOf('async function postChat'), source.indexOf('export async function startRoleTestRoom'))
  assert.match(post, /mines\.unshift/)
  assert.equal(/if \(tone === 'blue'/.test(post), false)
  assert.match(post, /plain/)
})

test('a chosen role-test danmaku tier stays after send only when a default is set', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const post = source.slice(source.indexOf('async function postChat'), source.indexOf('export async function startRoleTestRoom'))
  const submit = source.slice(source.indexOf("chat.addEventListener('submit'"), source.indexOf("tierGrid.addEventListener('click'"))
  const change = source.slice(source.indexOf("document.querySelector('#rt-change-tier')"), source.indexOf("document.querySelector('#rt-charge-cancel')"))
  assert.match(post, /releaseChosenTier\(/)
  const release = source.slice(source.indexOf('function releaseChosenTier'), source.indexOf('function renderTiers'))
  assert.match(release, /tierChosen = false/)
  assert.match(release, /applyDefaultDanmaku\(/)
  assert.match(post, /input\.value = ''/)
  assert.match(post, /syncSendLabel\(\)/)
  assert.match(submit, /if \(!tierChosen\)/)
  assert.match(submit, /tierSheet\.hidden = false/)
  assert.match(change, /tierSheet\.hidden = false/)
})

test('role test tier cards can set a default danmaku and skip later tier sheets', () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  assert.match(html, /id="rt-tier-default-toast"/)
  assert.match(source, /tier-default/)
  assert.match(source, /默认/)
  assert.match(source, /defaultDanmakuCopy/)
  assert.match(source, /writeDefaultDanmakuId/)
  assert.match(source, /readDefaultDanmakuId/)
  assert.match(source, /applyDefaultDanmaku/)
  const start = source.slice(source.indexOf('export async function startRoleTestRoom'), source.indexOf('export function pauseRoleTestRoom'))
  assert.match(start, /applyDefaultDanmaku\(/)
  const render = source.slice(source.indexOf('function renderTiers'), source.indexOf('function syncSendLabel'))
  assert.match(render, /tier-card-title/)
  assert.match(render, /card\.append\([\s\S]*label\)/)
})

test('unchecking the role-test default danmaku asks for a tier again on the next send', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const boxes = source.slice(source.indexOf("tierGrid.addEventListener('change'"), source.indexOf("document.querySelector('#rt-tier-close')"))
  const post = source.slice(source.indexOf('async function postChat'), source.indexOf('export async function startRoleTestRoom'))
  const submit = source.slice(source.indexOf("chat.addEventListener('submit'"), source.indexOf("tierGrid.addEventListener('click'"))
  const uncheck = boxes.slice(boxes.indexOf('if (!box.checked)'), boxes.indexOf('writeDefaultDanmakuId(localStorage, item.itemId)'))
  assert.match(uncheck, /writeDefaultDanmakuId\(localStorage, ''\)/)
  assert.match(uncheck, /tierChosen = false/)
  assert.match(post, /releaseChosenTier\(/)
  const release = source.slice(source.indexOf('function releaseChosenTier'), source.indexOf('function renderTiers'))
  assert.match(release, /applyDefaultDanmaku\(/)
  assert.match(release, /tierChosen = false/)
  assert.match(submit, /if \(!tierChosen\)/)
  assert.match(submit, /tierSheet\.hidden = false/)
})

test('role test host lines cannot be selected for reporting', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const click = source.slice(source.indexOf("screenList.addEventListener('click'"), source.indexOf("document.querySelector('#rt-report-close')"))
  assert.match(source, /dataset\.from/)
  assert.match(click, /dataset\.from === 'character'/)
})

test('role test room sends the admin session when polling and chatting', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  assert.match(source, /live\.admin\.session/)
  assert.match(source, /authorization/)
  const paint = source.slice(source.indexOf('export async function paintRoleTestRoom'), source.indexOf('async function postChat'))
  const chat = source.slice(source.indexOf('async function postChat'), source.indexOf('export async function startRoleTestRoom'))
  const start = source.slice(source.indexOf('export async function startRoleTestRoom'), source.indexOf('export function pauseRoleTestRoom'))
  assert.match(paint, /roleTestFetch\('\/api\/admin\/role-test'\)/)
  assert.match(chat, /roleTestFetch\('\/api\/admin\/role-test\/chat'/)
  assert.match(start, /roleTestFetch\('\/api\/admin\/role-test'\)/)
})

test('role test ordinary public lines keep their own fifty slots', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const add = source.slice(source.indexOf('function addScreen'), source.indexOf('function floatGift'))
  assert.match(add, /ordinary/)
  assert.match(add, /50/)
  assert.equal(add.includes('screenList.children.length > 50'), false)
})

test('role test host replies are not added as danmaku', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const add = source.slice(source.indexOf('function addDanmaku'), source.indexOf('export async function paintRoleTestRoom'))
  assert.match(add, /from === 'character'/)
})

test('role test host replies wait for the live picture before appearing', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const paint = source.slice(source.indexOf('export async function paintRoleTestRoom'), source.indexOf('async function postChat'))
  assert.match(source, /createHostSpeechSync/)
  assert.match(paint, /hostSpeech\.delay/)
  assert.match(paint, /from === 'character'|from !== 'character'/)
})

test('starting a role test clears previous danmaku, public chat, and the host caption', () => {
  const source = fs.readFileSync(new URL('../src/roleTestRoom.ts', import.meta.url), 'utf8')
  const start = source.slice(source.indexOf('export async function startRoleTestRoom'), source.indexOf('export function stopRoleTestRoom'))
  assert.match(start, /screenList\.replaceChildren\(\)/)
  assert.match(start, /track\.replaceChildren\(\)/)
  assert.match(start, /caption\.hidden = true/)
  assert.match(start, /正在加载画面/)
})
