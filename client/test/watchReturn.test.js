import test from 'node:test'
import assert from 'node:assert/strict'
import { watchReturnUrl } from '../src/watchReturn.js'

test('watch back uses the configured external return address', () => {
  assert.equal(
    watchReturnUrl('https://funloom.kurangames.com/funloom/home', 'https://live.kurangames.cn'),
    'https://funloom.kurangames.com/funloom/home',
  )
})

test('watch back rejects a missing, unsafe, or same-origin return address', () => {
  assert.equal(watchReturnUrl('', 'https://live.kurangames.cn'), '')
  assert.equal(watchReturnUrl('javascript:alert(1)', 'https://live.kurangames.cn'), '')
  assert.equal(watchReturnUrl('/dlm?funloom=1', 'https://live.kurangames.cn'), '')
  assert.equal(watchReturnUrl('https://live.kurangames.cn/watch', 'https://live.kurangames.cn'), '')
})
