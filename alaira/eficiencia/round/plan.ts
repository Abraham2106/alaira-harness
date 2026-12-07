/**
 * Round specification and its frozen plan. A spec names one harness change and one partition; the plan pins
 * everything a comparison depends on, and its digest is the identity under which receipts are valid. A plan is frozen
 * on disk at first use; any later difference is refused (a changed plan needs a new round id).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodePlan } from './evidence.mjs'
import { digest } from '../egress/request.ts'
import { parseHarnessComponents, type HarnessComponents } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'

export type Arm = 'base' | 'candidate'
export const ARMS: readonly Arm[] = ['base', 'candidate']
export type Partition = 'heldIn' | 'heldOut'

export interface RoundSpec {
  readonly id: string
  readonly change: HarnessComponents
  readonly baseComponents: HarnessComponents
  readonly partition: Partition
  readonly repetition: number
  readonly diagnosticTasks?: readonly string[]
  readonly developmentRounds?: readonly [string, string]
}

export class RoundSpecError extends Error {}

export function parseRoundSpec(value: unknown): RoundSpec {
  const v = value as Record<string, unknown>
  if (v === null || typeof v !== 'object') throw new RoundSpecError('spec must be an object')
  if (typeof v.id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(v.id)) throw new RoundSpecError('id must match [a-z0-9-]{1,40}')
  if (v.partition !== 'heldIn' && v.partition !== 'heldOut') throw new RoundSpecError('partition must be heldIn or heldOut (sealed never runs)')
  const baseComponents = parseHarnessComponents(v.baseComponents ?? {})
  const change = parseHarnessComponents(v.change, baseComponents)
  if (Object.keys(change).length !== 1) throw new RoundSpecError('exactly one harness change per round')
  const repetition = v.repetition ?? 1
  if (!Number.isSafeInteger(repetition) || (repetition as number) < 1) throw new RoundSpecError('repetition must be a positive integer')
  const selection = v.diagnosticTasks
  if (selection !== undefined && (v.partition !== 'heldIn' || !Array.isArray(selection) || selection.length === 0 ||
      new Set(selection).size !== selection.length || !selection.every(id => typeof id === 'string' && /^[a-z0-9-]{1,80}$/.test(id)))) {
    throw new RoundSpecError('diagnosticTasks must be a nonempty unique list of development task IDs')
  }
  const dev = v.developmentRounds
  if (v.partition === 'heldOut' && (!Array.isArray(dev) || dev.length !== 2 || new Set(dev).size !== 2 ||
      !dev.every(id => typeof id === 'string' && /^[a-z0-9-]{1,40}$/.test(id)))) {
    throw new RoundSpecError('held-out requires two distinct development rounds')
  }
  return { id: v.id, partition: v.partition, change, baseComponents, repetition: repetition as number,
    ...(selection === undefined ? {} : { diagnosticTasks: selection as string[] }),
    ...(v.partition === 'heldOut' ? { developmentRounds: dev as [string, string] } : {}) }
}

/** Diagnostics preserve parent ordering and may never include tasks outside development. */
export function selectRoundTasks(spec: RoundSpec, partitionTasks: readonly string[]): string[] {
  if (spec.diagnosticTasks === undefined) return [...partitionTasks]
  const subset = new Set(spec.diagnosticTasks)
  const selected = partitionTasks.filter(id => subset.has(id))
  if (spec.partition !== 'heldIn' || selected.length !== subset.size || selected.length >= partitionTasks.length) {
    throw new RoundSpecError('diagnostics require a strict subset of held-in tasks')
  }
  return selected
}

/** Everything the comparison depends on. Field values are digests or literals, never secrets or bodies. */
export interface PlanBody {
  readonly version: 3
  readonly round: string
  readonly partition: Partition
  readonly repetition: number
  readonly tasks: readonly string[]
  readonly model: string
  readonly maxOutput: number | null
  readonly taskTokenBudget: number | null
  readonly change: HarnessComponents
  readonly baseComponents: HarnessComponents
  readonly pins: Readonly<Record<string, string>>
  readonly developmentRounds?: readonly [string, string]
  readonly rehearsal?: true
}

export interface FrozenPlan extends PlanBody { readonly digest: string, readonly frozenAt: string }

export function planDigest(body: PlanBody): string { return digest(JSON.stringify(body)) }

export class PlanChangedError extends Error {}

/** Freeze the plan in `dir/plan.json`, or verify it equals the plan frozen there before. */
export function freezePlan(dir: string, body: PlanBody): FrozenPlan {
  mkdirSync(dir, { recursive: true })
  const plan: FrozenPlan = { ...body, digest: planDigest(body), frozenAt: new Date().toISOString() }
  const path = join(dir, 'plan.json')
  if (existsSync(path)) {
    const frozen = decodePlan(JSON.parse(readFileSync(path, 'utf8')), body.round) as FrozenPlan
    if (frozen.digest !== plan.digest) throw new PlanChangedError('plan changed after freezing; use a new round id')
    return frozen
  } else writeFileSync(path, JSON.stringify(plan, null, 2))
  return plan
}
