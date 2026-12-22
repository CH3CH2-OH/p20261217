import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

test('production build targets es2022 so watch page top-level await can compile', () => {
  const source = fs.readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
  assert.match(source, /build:\s*\{[\s\S]*target:\s*'es2022'/)
})
