/** Deterministic held-in, held-out and sealed splits over a frozen task catalog. */
import { deepFreeze } from '@deepseek-ai/dsh-util-values'
import { hashValue } from './canonical.ts'
import type { TaskCatalog } from './catalog.ts'
import type { TaskDefinition, TaskModality } from './types.ts'

/** Default fraction of each modality bucket assigned to each partition (must sum to 1). */
export const DEFAULT_PARTITION_RATIOS = Object.freeze({
  heldIn: 0.5,
  heldOut: 0.25,
  sealed: 0.25,
})

/** Partition name used in split hashes and visibility policy. */
export type PartitionName = 'heldIn' | 'heldOut' | 'sealed'

/** Content-free task reference stored in an immutable split. */
export interface TaskPartitionRef {
  readonly id: string
  readonly version: string
  readonly modality: TaskModality
  readonly manifestHash: string
}

/** One partition bucket with a digest over its ordered membership. */
export interface TaskPartitionSet {
  readonly name: PartitionName
  readonly hash: string
  readonly tasks: readonly TaskPartitionRef[]
}

/** Full Din / Dho / Dsl split derived from catalog, seed and modality stratification. */
export interface TaskPartitionSplit {
  readonly catalogHash: string
  readonly seed: string
  readonly seedHash: string
  readonly ratios: Readonly<{ heldIn: number; heldOut: number; sealed: number }>
  readonly heldIn: TaskPartitionSet
  readonly heldOut: TaskPartitionSet
  readonly sealed: TaskPartitionSet
  /** SHA-256 over heldIn, heldOut and sealed partition hashes. */
  readonly splitsHash: string
}

/** Caller-supplied seed and optional ratio overrides. */
export interface PartitionSplitOptions {
  readonly seed: string
  readonly ratios?: Readonly<{ heldIn: number; heldOut: number; sealed: number }>
}

/** Stable error for partition and visibility failures. */
export class PartitionSuiteError extends Error {
  readonly code: 'INVALID_RATIOS' | 'VISIBILITY_DENIED' | 'PARTITION_NOT_FOUND'
  constructor(code: PartitionSuiteError['code'], message: string) {
    super(message)
    this.name = 'PartitionSuiteError'
    this.code = code
  }
}

function normalizeRatios(
  ratios: Readonly<{ heldIn: number; heldOut: number; sealed: number }>,
): Readonly<{ heldIn: number; heldOut: number; sealed: number }> {
  const sum = ratios.heldIn + ratios.heldOut + ratios.sealed
  if (!Number.isFinite(sum) || sum <= 0) throw new PartitionSuiteError('INVALID_RATIOS', 'Partition ratios must sum to a positive finite number')
  for (const value of [ratios.heldIn, ratios.heldOut, ratios.sealed]) {
    if (!Number.isFinite(value) || value < 0) throw new PartitionSuiteError('INVALID_RATIOS', 'Partition ratios must be finite and non-negative')
  }
  return Object.freeze({ heldIn: ratios.heldIn / sum, heldOut: ratios.heldOut / sum, sealed: ratios.sealed / sum })
}

function refOf(definition: TaskDefinition): TaskPartitionRef {
  return Object.freeze({
    id: definition.manifest.id,
    version: definition.manifest.version,
    modality: definition.manifest.modality,
    manifestHash: definition.manifestHash,
  })
}

function allocateCounts(
  total: number,
  ratios: Readonly<{ heldIn: number; heldOut: number; sealed: number }>,
): readonly [number, number, number] {
  if (total === 0) return [0, 0, 0]
  const weights = [ratios.heldIn, ratios.heldOut, ratios.sealed]
  const raw = weights.map(weight => total * weight)
  const floors = raw.map(value => Math.floor(value))
  let remaining = total - floors.reduce((sum, value) => sum + value, 0)
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index)
  const counts = [...floors]
  for (const { index } of order) {
    if (remaining === 0) break
    counts[index] = (counts[index] ?? 0) + 1
    remaining--
  }
  return [counts[0] ?? 0, counts[1] ?? 0, counts[2] ?? 0]
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6D2B79F5) >>> 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function rngForBucket(catalogHash: string, seed: string, modality: TaskModality): () => number {
  const digest = hashValue({ kind: 'partition-shuffle', catalogHash, seed, modality })
  const seed32 = Number.parseInt(digest.slice(0, 8), 16) >>> 0
  return mulberry32(seed32)
}

function shuffleStable<T>(items: readonly T[], next: () => number): T[] {
  const copy = [...items]
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = Math.floor(next() * (index + 1))
    const current = copy[index]
    const other = copy[swap]
    if (current === undefined || other === undefined) continue
    copy[index] = other
    copy[swap] = current
  }
  return copy
}

function partitionHash(name: PartitionName, seedHash: string, tasks: readonly TaskPartitionRef[]): string {
  return hashValue({
    partition: name,
    seedHash,
    tasks: tasks.map(task => ({
      id: task.id,
      version: task.version,
      modality: task.modality,
      manifestHash: task.manifestHash,
    })),
  })
}

function buildSet(name: PartitionName, seedHash: string, tasks: readonly TaskPartitionRef[]): TaskPartitionSet {
  const frozen = Object.freeze(tasks.map(task => Object.freeze({ ...task })))
  return deepFreeze(Object.freeze({
    name,
    hash: partitionHash(name, seedHash, frozen),
    tasks: frozen,
  }))
}

/**
 * Split a catalog into held-in, held-out and sealed sets with immutable digests.
 * @param catalog Frozen task catalog.
 * @param options Deterministic seed and optional ratio overrides.
 * @returns Stratified split with per-partition and combined hashes.
 */
export function splitTaskCatalog(catalog: TaskCatalog, options: PartitionSplitOptions): TaskPartitionSplit {
  const ratios = normalizeRatios(options.ratios ?? DEFAULT_PARTITION_RATIOS)
  const seedHash = hashValue({ kind: 'partition-seed', seed: options.seed, catalogHash: catalog.hash })
  const byModality = new Map<TaskModality, TaskDefinition[]>()
  for (const definition of catalog.list()) {
    const bucket = byModality.get(definition.manifest.modality) ?? []
    bucket.push(definition)
    byModality.set(definition.manifest.modality, bucket)
  }
  const heldIn: TaskPartitionRef[] = []
  const heldOut: TaskPartitionRef[] = []
  const sealed: TaskPartitionRef[] = []
  for (const modality of [...byModality.keys()].sort()) {
    const group = byModality.get(modality)
    if (group === undefined) continue
    const ordered = [...group].sort((left, right) => {
      const id = left.manifest.id.localeCompare(right.manifest.id)
      return id === 0 ? left.manifest.version.localeCompare(right.manifest.version) : id
    })
    const shuffled = shuffleStable(ordered, rngForBucket(catalog.hash, options.seed, modality))
    const [inCount, hoCount, slCount] = allocateCounts(shuffled.length, ratios)
    for (const definition of shuffled.slice(0, inCount)) heldIn.push(refOf(definition))
    for (const definition of shuffled.slice(inCount, inCount + hoCount)) heldOut.push(refOf(definition))
    for (const definition of shuffled.slice(inCount + hoCount, inCount + hoCount + slCount)) sealed.push(refOf(definition))
  }
  const sortRefs = (left: TaskPartitionRef, right: TaskPartitionRef): number => {
    const id = left.id.localeCompare(right.id)
    return id === 0 ? left.version.localeCompare(right.version) : id
  }
  heldIn.sort(sortRefs)
  heldOut.sort(sortRefs)
  sealed.sort(sortRefs)
  const heldInSet = buildSet('heldIn', seedHash, heldIn)
  const heldOutSet = buildSet('heldOut', seedHash, heldOut)
  const sealedSet = buildSet('sealed', seedHash, sealed)
  const splitsHash = hashValue({
    catalogHash: catalog.hash,
    seedHash,
    ratios,
    heldIn: heldInSet.hash,
    heldOut: heldOutSet.hash,
    sealed: sealedSet.hash,
  })
  return deepFreeze(Object.freeze({
    catalogHash: catalog.hash,
    seed: options.seed,
    seedHash,
    ratios,
    heldIn: heldInSet,
    heldOut: heldOutSet,
    sealed: sealedSet,
    splitsHash,
  }))
}

/**
 * Resolve a partition reference to a catalog definition for kernel-only evaluation.
 * @param catalog Catalog that produced the split.
 * @param ref Content-free partition member.
 */
export function resolvePartitionTask(catalog: TaskCatalog, ref: TaskPartitionRef): TaskDefinition {
  const definition = catalog.get(ref.id, ref.version)
  if (definition.manifestHash !== ref.manifestHash) {
    throw new PartitionSuiteError('PARTITION_NOT_FOUND', `Partition member hash mismatch for ${ref.id}@${ref.version}`)
  }
  return definition
}

/**
 * Reject proposer reads of held-out or sealed task identifiers or bodies.
 * @param split Frozen split.
 * @param partition Partition a proposer attempted to read.
 */
export function assertProposerPartitionBoundary(_split: TaskPartitionSplit, partition: PartitionName): void {
  if (partition === 'heldIn') return
  throw new PartitionSuiteError('VISIBILITY_DENIED', `Proposer cannot read ${partition} partition data`)
}
