import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPointer } from '../../src/evals/pointer.ts'

test('reads root values and ordinary nested object and array tokens', () => {
  const value = { answer: { items: [{ label: 'first' }, { label: 'second' }] } }
  assert.equal(readPointer(value, ''), value)
  assert.equal(readPointer(value, '/answer/items/1/label'), 'second')
  assert.equal(readPointer(value, '/answer/items/0'), value.answer.items[0])
})

test('decodes RFC 6901 escapes in the required order', () => {
  const value = { 'a/b': { 'm~n': 'found', '~1': 'literal slash escape' } }
  assert.equal(readPointer(value, '/a~1b/m~0n'), 'found')
  assert.equal(readPointer(value, '/a~1b/~01'), 'literal slash escape')
})

test('returns undefined for missing, malformed, inherited and hostile paths', () => {
  const inherited = Object.create({ inherited: 'blocked' }) as Record<string, unknown>
  inherited.present = 'yes'
  const value = { inherited, array: ['zero', 'one'] }
  for (const pointer of [
    'answer', '/absent', '/inherited/missing', '/inherited/inherited', '/__proto__/polluted',
    '/array/01', '/array/-', '/array/2', '/array/999999999999999999999', '/array/~2', '/array/~',
  ]) assert.equal(readPointer(value, pointer), undefined, pointer)
  assert.equal(readPointer(value, '/inherited/present'), 'yes')
})

test('does not traverse inherited array properties', () => {
  const original = Array.prototype['0']
  try {
    Object.defineProperty(Array.prototype, '0', { configurable: true, value: 'polluted' })
    assert.equal(readPointer(new Array(1), '/0'), undefined)
  } finally {
    if (original === undefined) delete Array.prototype['0']
    else Object.defineProperty(Array.prototype, '0', { configurable: true, value: original })
  }
})
