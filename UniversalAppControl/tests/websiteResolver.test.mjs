import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWebsiteTarget } from '../frontend/websiteResolver.ts'

test('corrects a clear one-character domain typo', () => {
  const result = resolveWebsiteTarget('open neaal.fun')
  assert.equal(result.ok, true)
  assert.equal(result.hostname, 'neal.fun')
  assert.equal(result.correctedFrom, 'neaal.fun')
})

test('repairs a joined open command', () => {
  const result = resolveWebsiteTarget('openchess.com')
  assert.equal(result.ok, true)
  assert.equal(result.hostname, 'chess.com')
})

test('infers a known site TLD without blindly appending .com', () => {
  const result = resolveWebsiteTarget('open neal')
  assert.equal(result.ok, true)
  assert.equal(result.hostname, 'neal.fun')
})

test('keeps an explicit valid URL and path', () => {
  const result = resolveWebsiteTarget('https://neal.fun/infinite-craft/')
  assert.equal(result.ok, true)
  assert.equal(result.url, 'https://neal.fun/infinite-craft/')
})

test('rejects embedded credentials and non-http protocols', () => {
  assert.equal(resolveWebsiteTarget('https://user:pass@example.com').ok, false)
  assert.equal(resolveWebsiteTarget('javascript://example.com').ok, false)
})

test('does not guess an unknown bare hostname', () => {
  const result = resolveWebsiteTarget('open someunknownsite')
  assert.equal(result.ok, false)
})
