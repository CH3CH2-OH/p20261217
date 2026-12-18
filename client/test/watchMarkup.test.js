import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

test('watch page loads gifts from the server and has a recharge control', () => {
  const html = fs.readFileSync(new URL('../watch.html', import.meta.url), 'utf8')
  assert.equal(html.includes('data-gift='), false)
  assert.match(html, /id="gifts"/)
  assert.match(html, /id="recharge"/)
  assert.match(html, /id="wallet"/)
  assert.match(html, /id="gifts-status"/)
  assert.match(html, /id="change-tier"/)
  assert.match(html, /id="charge-confirm"/)
  assert.match(html, /本次直播不再提示/)
  assert.match(html, /确认并发送/)
})

test('login is on the off-air screen, and the live bar has no return or login control', () => {
  const html = fs.readFileSync(new URL('../watch.html', import.meta.url), 'utf8')
  const lobby = html.slice(html.indexOf('id="lobby"'), html.indexOf('id="studio"'))
  const bar = html.slice(html.indexOf('class="room-bar"'), html.indexOf('id="gate"'))
  assert.match(lobby, /id="login"/)
  assert.match(lobby, />登录</)
  assert.match(lobby, /<button id="logout" type="button" hidden>退出登录<\/button>/)
  assert.equal(bar.includes('id="logout"'), false)
  assert.equal(bar.includes('id="login"'), false)
  assert.equal(bar.includes('leave-preview'), false)
  assert.equal(html.includes('leave-preview'), false)
  assert.equal(html.includes('返回关播界面'), false)
})

test('watch and admin pages open separately, and the watch page is a phone column', () => {
  const watch = fs.readFileSync(new URL('../watch.html', import.meta.url), 'utf8')
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8')
  assert.equal(watch.includes('<nav'), false)
  assert.equal(watch.includes('href="/admin"'), false)
  assert.equal(watch.includes('href="/watch"'), false)
  assert.match(watch, /class="watch"/)
  assert.match(watch, /id="host-name"/)
  assert.equal(admin.includes('<nav'), false)
  assert.equal(admin.includes('href="/watch"'), false)
  assert.equal(admin.includes('href="/admin"'), false)
})
