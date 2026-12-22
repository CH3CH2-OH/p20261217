import test from 'node:test'
import assert from 'node:assert/strict'
import { decideFunloomEntry } from '../src/funloomEntry.js'

test('a saved login account continues without opening Funloom again', () => {
  assert.equal(decideFunloomEntry({ forceFunloom: true, account: { chatToken: 'tok' } }), 'ready')
  assert.equal(decideFunloomEntry({ forceFunloom: false, account: { chatToken: 'tok' } }), 'ready')
})

test('funloom=1 starts Funloom login when there is no saved account', () => {
  assert.equal(decideFunloomEntry({ forceFunloom: true, account: null }), 'funloom')
  assert.equal(decideFunloomEntry({ forceFunloom: true, account: {} }), 'funloom')
})

test('the loading page without funloom=1 still asks for a login account', () => {
  assert.equal(decideFunloomEntry({ forceFunloom: false, account: null }), 'login')
})
