/** A partial or mixed revision cannot be published as one usable GGUF model. */
import { expect, it } from 'vitest'
import { ggufParts, parseGgufParts } from '../src/gguf-shards.ts'
const parts = [1, 2, 3].map(index => ({ file: `Q4/model-${String(index).padStart(5, '0')}-of-00003.gguf`, size: 100 + index, sha256: String(index).repeat(64) }))

it('orders every member even when metadata arrives out of order and selection names another part', () => {
  expect(ggufParts([...parts].reverse(), parts[1]!.file)).toEqual(parts)
  expect(ggufParts(parts, 'model.gguf')).toBeUndefined()
  expect(parseGgufParts(parts, parts[0]!.file, 306)).toEqual(parts)
})
it('rejects missing, duplicated, unverified and inconsistent members', () => {
  expect(() => ggufParts(parts.slice(1), parts[0]!.file)).toThrow('Incomplete')
  expect(() => ggufParts([...parts, parts[1]!], parts[0]!.file)).toThrow('Incomplete')
  expect(() => ggufParts(parts.map((part, i) => i === 2 ? { ...part, sha256: '' } : part), parts[0]!.file)).toThrow('unverified')
  expect(() => parseGgufParts(parts, parts[0]!.file, 999)).toThrow('Inconsistent')
  expect(() => parseGgufParts(parts.map(part => ({ ...part, file: '../' + part.file })), '../' + parts[0]!.file, 306)).toThrow('path')
})
