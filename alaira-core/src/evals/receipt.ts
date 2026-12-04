import { s } from '../schema.ts'
import { hashValue } from '../tasks/canonical.ts'
import { deepFreeze } from '../util.ts'
import type { RunContext, Variant } from './types.ts'

const digest = s.string().regex(/^[a-f0-9]{64}$/)
const gitCommit = s.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/)
const natural = s.number().int().nonnegative().refine(Number.isSafeInteger, { message: 'expected safe integer' })
const contextSchema = s.strictObject({
  runId: s.string(), suiteHash: digest, policyHash: digest, subjectDigest: digest, profileDigest: digest,
  evaluatorFingerprint: digest, hostDigest: digest, judgeFingerprint: digest.optional(),
  judgeCalibrated: s.custom((value): value is boolean => typeof value === 'boolean'),
})
const bodyFields = {
  format: s.literal('alaira-smoke-receipt'), version: s.literal(1),
  createdAt: s.isoDateTime(), coreCommit: gitCommit, context: contextSchema,
  variantKey: s.string(), provider: s.string(), model: s.string(),
  passed: natural, required: natural, criticalFailures: natural, infraErrors: natural,
  missing: natural, pending: natural, runs: s.array(digest).max(2),
  decision: s.enum(['pass', 'fail']),
}
const schema = s.strictObject({ ...bodyFields, digest })
export type SmokeReceipt = typeof schema['_type']

function decision(body: Omit<SmokeReceipt, 'digest'>): 'pass' | 'fail' {
  return body.passed >= body.required && body.required > 0 && body.criticalFailures === 0 &&
    body.infraErrors === 0 && body.missing === 0 && body.pending === 0 ? 'pass' : 'fail'
}

export function makeReceipt(
  fields: Omit<SmokeReceipt, 'digest' | 'format' | 'version' | 'decision'>,
): SmokeReceipt {
  const body = { ...fields, format: 'alaira-smoke-receipt' as const, version: 1 as const }
  const evidence = { ...body, decision: decision({ ...body, decision: 'fail' }) }
  return deepFreeze(schema.parse({ ...evidence, digest: hashValue(evidence) }))
}

export function verifyReceipt(
  raw: unknown, context: RunContext, variant: Variant, approvedPolicy: boolean,
  required: number, now: string,
): SmokeReceipt {
  const receipt = schema.parse(raw)
  const { digest: actual, ...evidence } = receipt
  if (hashValue(evidence) !== actual) throw new Error('RECEIPT_DIGEST')
  if (receipt.decision !== decision(evidence) || receipt.decision !== 'pass') throw new Error('RECEIPT_FAILED')
  if (receipt.required !== required || receipt.passed > 10 || receipt.runs.length === 0 ||
      new Set(receipt.runs).size !== receipt.runs.length) throw new Error('RECEIPT_SMOKE_POLICY')
  if (!approvedPolicy) throw new Error('RECEIPT_POLICY_DRAFT')
  for (const field of ['subjectDigest', 'policyHash', 'suiteHash', 'profileDigest', 'evaluatorFingerprint',
    'hostDigest', 'judgeFingerprint', 'judgeCalibrated'] as const) {
    if (receipt.context[field] !== context[field]) throw new Error('RECEIPT_CONTEXT_' + field)
  }
  if (context.subjectDigest === '0'.repeat(64)) throw new Error('RECEIPT_UNBOUND')
  if (receipt.variantKey !== variant.key || receipt.provider !== variant.provider || receipt.model !== variant.model) {
    throw new Error('RECEIPT_VARIANT')
  }
  const delta = Date.parse(now) - Date.parse(receipt.createdAt)
  if (!Number.isFinite(delta) || delta < -5 * 60_000 || delta > 14 * 86_400_000) throw new Error('RECEIPT_AGE')
  return deepFreeze(receipt)
}
