import { isAbsolute } from 'node:path'
import { s, SchemaError } from '../schema.ts'
import { loopbackBaseUrl } from '../hosts/loopback-eval/client.ts'
import { parseVariant } from '../evals/schemas.ts'
import type { Variant } from '../evals/types.ts'
import { expandLocalPaths } from './config.ts'

const absolute = s.string().refine(value => isAbsolute(value) && !value.includes('\0'), { message: 'expected absolute path' })
const id = s.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/)
const identity = s.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/@+-]{0,199}$/)
const positive = s.number().int().positive().refine(Number.isSafeInteger, { message: 'expected safe integer' })
const loopback = s.string().refine(value => {
  try { loopbackBaseUrl(value); return true } catch { return false }
}, { message: 'expected explicit loopback URL' })
const llamaRoute = s.strictObject({
  key: id, weights: absolute, baseUrl: loopback,
})
const host = s.discriminatedUnion('kind', ['dsh-sdk', 'llama.cpp'], [
  s.strictObject({
    kind: s.literal('dsh-sdk'), command: absolute, nodePath: absolute.optional(),
    nodeArgs: s.array(s.string()).max(16).optional(), patches: s.array(absolute).max(16).optional(),
  }),
  s.strictObject({
    kind: s.literal('llama.cpp'), command: absolute, routes: s.array(llamaRoute),
    /** `llama-server --list-devices` id of the NVIDIA GPU, for example Vulkan1. */
    device: s.string().regex(/^[A-Za-z]+\d+$/),
    gpuLayers: s.number().int().nonnegative().optional(),
  }),
])
const EvalConfigSchema = s.strictObject({
  version: s.literal(1),
  runId: id,
  repository: absolute.optional(),
  roots: s.strictObject({ evaluator: absolute }),
  suiteDirectory: absolute,
  reservedCatalogDirectory: absolute,
  host,
  profileDirectory: absolute.optional(),
  gpu: s.strictObject({ lockPath: absolute }).optional(),
  variants: s.array(s.custom((value): value is unknown => value !== undefined)),
  judge: s.strictObject({
    kind: s.literal('loopback'), baseUrl: loopback, provider: identity, model: identity, weights: absolute.optional(),
    calibrationPath: absolute.optional(), gpuLayers: s.custom((value): value is number | 'auto' => value === 'auto' || (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0)).optional(),
  }).optional(),
  turnTimeoutMs: positive.refine(value => value <= 3_600_000, { message: 'turn timeout exceeds one hour' }).optional(),
})
type ConfigShape = typeof EvalConfigSchema['_type']
export type EvalConfig = Omit<ConfigShape, 'variants'> & { readonly variants: readonly Variant[] }

export function parseEvalConfig(raw: unknown): EvalConfig {
  const parsed = EvalConfigSchema.parse(expandLocalPaths(raw))
  const variants = parsed.variants.map((input, index) => {
    try { return parseVariant(input) }
    catch (error) {
      if (error instanceof SchemaError) throw new SchemaError(error.issues.map(issue => ({
        ...issue, path: ['variants', index, ...issue.path],
      })))
      throw error
    }
  })
  const keys = new Set(variants.map(variant => variant.key))
  if (variants.length === 0 || keys.size !== variants.length) throw new Error('Evaluation needs uniquely keyed variants')
  if (!parsed.gpu && (parsed.judge || variants.some(variant => variant.pricing.kind === 'local'))) {
    throw new Error('A shared GPU lock is required for local evaluation')
  }
  if (parsed.judge && variants.some(variant => variant.model === parsed.judge?.model ||
    variant.provider + '/' + variant.model === parsed.judge?.provider + '/' + parsed.judge?.model)) {
    throw new Error('SELF_JUDGE: select distinct weights for the judge')
  }
  if (parsed.host.kind === 'llama.cpp') {
    const routes = new Set(parsed.host.routes.map(route => route.key))
    if (parsed.host.routes.length !== variants.length || routes.size !== keys.size || [...routes].some(key => !keys.has(key)) ||
        variants.some(variant => variant.pricing.kind !== 'local') || (parsed.judge && !parsed.judge.weights)) {
      throw new Error('Managed llama.cpp requires exactly one local weights route per variant and weights for its judge')
    }
  } else if (parsed.judge?.weights) {
    throw new Error('A DSH SDK host uses an externally managed judge')
  }
  return { ...parsed, variants }
}
