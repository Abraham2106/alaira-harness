import type { CandidateChangedFile, DiffBudget, SurfaceManifest } from './types.ts'

export const DEFAULT_DIFF_BUDGET: DiffBudget = {
  maxFilesChanged: 32,
  maxDiffBytes: 262_144,
  maxFileBytes: 65_536,
}

function positiveInt(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error(`${path}: expected positive integer`)
  return value
}

/** Parse presupuesto B from host config; missing fields use secure defaults. */
export function parseDiffBudget(value: unknown): DiffBudget {
  if (value === undefined) return { ...DEFAULT_DIFF_BUDGET }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('profile.budget: expected object')
  const record = value as Record<string, unknown>
  for (const key of Object.keys(record)) {
    if (key !== 'maxFilesChanged' && key !== 'maxDiffBytes' && key !== 'maxFileBytes') {
      throw new Error(`profile.budget.${key}: unsupported field`)
    }
  }
  return {
    maxFilesChanged: positiveInt(record.maxFilesChanged, 'profile.budget.maxFilesChanged'),
    maxDiffBytes: positiveInt(record.maxDiffBytes, 'profile.budget.maxDiffBytes'),
    maxFileBytes: positiveInt(record.maxFileBytes, 'profile.budget.maxFileBytes'),
  }
}

/** Enforce |δ| ≤ B on a batch of changed files (counts and byte totals). */
export function enforceDiffBudget(manifest: SurfaceManifest, changedFiles: readonly CandidateChangedFile[]): string | undefined {
  const { budget } = manifest
  if (changedFiles.length > budget.maxFilesChanged) {
    return `diff exceeds maxFilesChanged (${changedFiles.length} > ${budget.maxFilesChanged})`
  }
  let total = 0
  for (const file of changedFiles) {
    if (file.diffBytes > budget.maxFileBytes) {
      return `file diff exceeds maxFileBytes for ${file.relativePath}`
    }
    total += file.diffBytes
  }
  if (total > budget.maxDiffBytes) return `diff exceeds maxDiffBytes (${total} > ${budget.maxDiffBytes})`
  return undefined
}
