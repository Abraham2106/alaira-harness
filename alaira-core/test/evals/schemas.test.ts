import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SchemaError } from '../../src/schema.ts'
import { parseCaseMeta, parsePolicy, parseVariant } from '../../src/evals/schemas.ts'

const meta = {
  format: 'alaira-product-case', formatVersion: 1, taskId: 'pe-extract-risk-missing',
  taskVersion: '1.0.0', family: 'F7', category: 'abstain', split: 'dev',
  critical: false, smoke: true, groupId: 'extract-report', origin: 'authored',
  status: 'draft', author: 'agent:gpt-6',
}
const policy = {
  version: 1, status: 'draft', repetitions: 2, total: { floor: 0.8, mode: 'lower' },
  families: [{ family: 'F3', floor: 1, mode: 'point' }],
  maxUnknownRate: 0.05, smokeMinPassed: 9,
}
const pricing = {
  kind: 'api', currency: 'USD', inputPerMTok: 1, outputPerMTok: 5,
  asOf: '2024-02-29', source: 'pricing sheet',
}
const variant = { key: 'local-1', provider: 'example', model: 'model-1' }

test('parses examples and omits absent optional fields', () => {
  assert.deepEqual(parseCaseMeta(meta), meta)
  assert.deepEqual(parsePolicy(policy), policy)
  assert.deepEqual(parseVariant({ ...variant, pricing }), { ...variant, pricing })
  assert.deepEqual(parseVariant({ ...variant, pricing: { kind: 'local' } }), {
    ...variant, pricing: { kind: 'local' },
  })
  const parsed = parsePolicy(policy)
  assert.ok(Object.isFrozen(parsed.families[0]))
  assert.ok(!Object.hasOwn(parsed, 'approvedBy'))
})

test('rejects unknown keys, invalid metadata kinds and malformed pointers', () => {
  for (const input of [
    { extra: true }, { critical: 'false' }, { family: 'F9' },
    ...['', 'top_risk', '/bad~2'].map(pointer => ({ judge: { rubricId: 'top-risk', pointer } })),
  ]) {
    assert.throws(() => parseCaseMeta({ ...meta, ...input }), SchemaError)
  }
  assert.equal(parseCaseMeta({ ...meta, judge: { rubricId: 'top-risk', pointer: '/a~1b' } }).judge?.pointer, '/a~1b')
})

test('rejects invalid rates, counts and repeated family floors', () => {
  for (const input of [
    { total: { ...policy.total, floor: 1.01 } }, { total: { ...policy.total, floor: -0.1 } },
    { maxUnknownRate: Infinity }, { maxUnknownRate: -0.1 }, { maxUnknownRate: 1.01 },
    { repetitions: 0 }, { repetitions: 1.5 }, { smokeMinPassed: 0 }, { smokeMinPassed: 1.5 },
    { families: [...policy.families, ...policy.families] },
  ]) {
    assert.throws(() => parsePolicy({ ...policy, ...input }), SchemaError)
  }
})

test('rejects malformed variant keys, discriminants, currencies, dates and rates', () => {
  for (const input of [
    { key: '-local' }, { key: 'a'.repeat(65) }, { maxTokens: 0 }, { pricing: { kind: 'other' } },
    { pricing: { ...pricing, asOf: '2026-02-29' } }, { pricing: { ...pricing, currency: 'usd' } },
    { pricing: { ...pricing, inputPerMTok: -1 } }, { pricing: { ...pricing, outputPerMTok: Infinity } },
    { pricing: { kind: 'local', currency: 'USD' } }, { pricing: { kind: 'local', perHour: 0 } },
  ]) {
    assert.throws(() => parseVariant({ ...variant, pricing, ...input }), SchemaError)
  }
})
