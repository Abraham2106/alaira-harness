import { s } from '../schema.ts'
import { deepFreeze } from '../util.ts'
import { FAMILIES, type FloorPolicy, type ProductCaseMeta, type Variant } from './types.ts'

const nonempty = s.string().refine(value => value.trim().length > 0, { message: 'expected nonempty text' })
const boolean = s.custom((value): value is boolean => typeof value === 'boolean')
const actorStatus = s.enum(['draft', 'approved'])
const rate = s.number().nonnegative().refine(value => value <= 1, { message: 'expected rate in [0, 1]' })
const count = s.number().int().positive().refine(Number.isSafeInteger, { message: 'expected safe integer' })
const floor = { floor: rate, mode: s.enum(['point', 'lower']) }
const family = s.enum(FAMILIES)
const currency = s.string().regex(/^[A-Z]{3}$/)
const date = s.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(value => {
  const instant = new Date(value)
  return Number.isFinite(instant.getTime()) && instant.toISOString().slice(0, 10) === value
}, { message: 'expected calendar date' })

const caseSchema = s.strictObject({
  format: s.literal('alaira-product-case'),
  formatVersion: s.literal(1),
  taskId: nonempty,
  taskVersion: nonempty,
  family,
  category: s.enum(['typical', 'edge', 'abstain']),
  split: s.enum(['dev', 'test']),
  critical: boolean,
  smoke: boolean,
  groupId: nonempty,
  origin: s.enum(['authored', 'real-sanitized']),
  status: actorStatus,
  author: nonempty,
  reviewedBy: nonempty.optional(),
  judge: s.strictObject({
    rubricId: nonempty,
    pointer: s.string().regex(/^\/(?:[^~]|~[01])*$/).optional(),
  }).optional(),
})

const policySchema = s.strictObject({
  version: s.literal(1),
  status: actorStatus,
  approvedBy: nonempty.optional(),
  repetitions: count,
  total: s.strictObject(floor),
  families: s.array(s.strictObject({ ...floor, family })).refine(
    entries => new Set(entries.map(entry => entry.family)).size === entries.length,
    { message: 'expected distinct families' },
  ),
  maxUnknownRate: rate,
  smokeMinPassed: count,
})

const pricingSchema = s.discriminatedUnion('kind', ['api', 'local'], [
  s.strictObject({
    kind: s.literal('api'),
    currency,
    inputPerMTok: s.number().nonnegative(),
    outputPerMTok: s.number().nonnegative(),
    asOf: date,
    source: nonempty,
  }),
  s.strictObject({
    kind: s.literal('local'),
    currency: currency.optional(),
    perHour: s.number().nonnegative().optional(),
  }).refine(value => (value.currency === undefined) === (value.perHour === undefined), {
    message: 'currency and perHour must appear together',
  }),
])

const variantSchema = s.strictObject({
  key: s.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
  provider: nonempty,
  model: nonempty,
  maxTokens: count.optional(),
  pricing: pricingSchema,
})

export function parseCaseMeta(raw: unknown): ProductCaseMeta {
  return deepFreeze(caseSchema.parse(raw))
}

export function parsePolicy(raw: unknown): FloorPolicy {
  return deepFreeze(policySchema.parse(raw))
}

export function parseVariant(raw: unknown): Variant {
  return deepFreeze(variantSchema.parse(raw))
}
