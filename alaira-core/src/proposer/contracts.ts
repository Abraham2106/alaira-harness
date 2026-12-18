/** Proposer contract shared by the loop and any host proposer: candidates, audit records, edit policy and sampling. */
import { createHash } from 'node:crypto'
import type { CandidateChangedFile, CandidateDiffDecision } from '../profile/index.ts'
import type { ModelTokenCost } from '../tasks/ports.ts'
import type { EditableSurface, EvidencePackage, FailurePhi } from './miner.ts'
import type { WorktreeChangedFile } from './worktree.ts'

export interface CandidateAuditRecord {
  readonly targetSignature: string
  readonly surface: EditableSurface
  readonly expectedEffect: string
  readonly regressionRisks: readonly string[]
}

export interface ProposerCandidate {
  readonly candidateIndex: number
  readonly worktreePath: string
  readonly delta: readonly CandidateChangedFile[]
  readonly patches: readonly { readonly relativePath: string; readonly content: string }[]
  readonly audit: CandidateAuditRecord
  readonly admission: CandidateDiffDecision
  /** Release the retained worktree once preflight/evaluation completes. */
  readonly cleanup?: () => Promise<void>
}

export interface ProposeCandidateOptions {
  /** Retain worktree on disk until caller invokes `candidate.cleanup()` (for tool preflight). */
  readonly retainWorktree?: boolean
}

export interface ScriptedProposerPatch {
  readonly relativePath: string
  readonly content: string
  readonly audit: CandidateAuditRecord
}

/** Host-projected edit policy; excludes integrity roots and protected file contents. */
export interface ProposerEditPolicy {
  readonly manifestId: string
  readonly manifestDigest: string
  readonly editablePaths: readonly string[]
  readonly fixedLoadout: {
    readonly prompts: readonly string[]
    readonly tools: readonly string[]
    readonly guards: readonly string[]
  }
  readonly budget: Readonly<{
    readonly maxFilesChanged: number
    readonly maxDiffBytes: number
    readonly maxFileBytes: number
  }>
}

export interface ProposerDriverContext {
  readonly editableFiles?: readonly EditableProposerFile[]
  readonly candidateIndex?: number
  readonly evidence: EvidencePackage
  readonly targetPhi?: FailurePhi
  readonly editPolicy: ProposerEditPolicy
}

export interface EditableProposerFile {
  readonly relativePath: string
  readonly digest: string
  readonly content: string
}

/**
 * Bounded projection. Filling it does not waive verification of later archive entries.
 * `accepts` is the evaluator's own artifact check: a file it would not evaluate is never shown as editable, so the
 * proposer cannot draft a change the evaluator would drop.
 */
export function createEditableProposerProjection(policy: ProposerEditPolicy, accepts?: (path: string, content: string) => boolean): {
  add(file: EditableProposerFile): void
  addVerifiedBytes(artifact: { readonly path: string; readonly digest: string }, content: Buffer): void
  finish(): readonly EditableProposerFile[]
} {
  const fixed = new Set([...policy.fixedLoadout.prompts, ...policy.fixedLoadout.tools, ...policy.fixedLoadout.guards])
  const roots = policy.editablePaths.map(root => root.replace(/\/$/, '') + '/')
  const selected: EditableProposerFile[] = []
  let bytes = 0
  const add = (file: EditableProposerFile) => {
    if (selected.length >= 8) return
    const path = file.relativePath
    const name = path.split('/').at(-1) ?? ''
    const size = Buffer.byteLength(file.content)
    if (!/^userland\/(prompts|skills)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(txt|md)$/.test(path)
      || path.split('/').some(part => part === '.' || part === '..')
      || !roots.some(root => path.startsWith(root))
      || fixed.has(path) || fixed.has(name) || fixed.has(name.replace(/\.(txt|md)$/, ''))
      || selected.some(row => row.relativePath === path)
      || accepts !== undefined && !accepts(path, file.content)
      || size > 4096 || bytes + size > 16384 || selected.length >= 8
      || createHash('sha256').update(file.content).digest('hex') !== file.digest) return
    selected.push(Object.freeze({ relativePath: path, digest: file.digest, content: file.content }))
    bytes += size
  }
  return {
    add,
    addVerifiedBytes(artifact, content) {
      if (selected.length < 8 && content.length <= 4096) {
        add({ relativePath: artifact.path, digest: artifact.digest, content: content.toString('utf8') })
      }
    },
    finish: () => Object.freeze([...selected]),
  }
}

export function projectEditableFiles(files: readonly EditableProposerFile[], policy: ProposerEditPolicy, accepts?: (path: string, content: string) => boolean): readonly EditableProposerFile[] {
  const projection = createEditableProposerProjection(policy, accepts)
  for (const file of files) projection.add(file)
  return projection.finish()
}

export class ProposerAdapterError extends Error {
  readonly code: 'AUDIT_INVALID' | 'NO_PATCHES' | 'ADMISSION_DENIED' | 'NOT_CONFIGURED'
  constructor(code: ProposerAdapterError['code'], message: string) {
    super(message)
    this.name = 'ProposerAdapterError'
    this.code = code
  }
}

/** Loop-facing proposer session; a host adapter implements it over its own model or agent drivers. */
export interface ProposerSession {
  proposeCandidate(candidateIndex: number, options?: ProposeCandidateOptions): Promise<ProposerCandidate>
  cancel(): Promise<void>
  readonly cost: ModelTokenCost
}

export function assertProposerSampling(seed: string | undefined, temperature: number | undefined): void {
  if (temperature !== undefined && (!Number.isFinite(temperature) || temperature < 0 || temperature > 2)) {
    throw new ProposerAdapterError('NOT_CONFIGURED', 'Proposer temperature must be between 0 and 2')
  }
  if (seed !== undefined && (!/^[A-Za-z0-9_.-]{1,200}$/.test(seed) || temperature === undefined || temperature <= 0)) {
    throw new ProposerAdapterError('NOT_CONFIGURED', 'Seeded proposals require a seed label and an explicit positive temperature')
  }
}

/** Versioned, campaign-id-independent schedule; excludes llama.cpp's random-seed sentinel. */
export function deriveProposerSeed(seed: string, roundNumber: number, candidateIndex: number): number {
  if (!/^[A-Za-z0-9_.-]{1,200}$/.test(seed) || !Number.isSafeInteger(roundNumber) || roundNumber < 1
    || !Number.isSafeInteger(candidateIndex) || candidateIndex < 1) throw new Error('Invalid proposer seed coordinates')
  return createHash('sha256').update(JSON.stringify(['alaira-proposer-seed-v1', seed, roundNumber, candidateIndex]))
    .digest().readUInt32BE(0) % 0xffffffff
}

/** Bind Git-observed paths to the declared text and account UTF-8 bytes, not numstat lines. */
export function mapDeclaredPatchBytes(
  observed: readonly Pick<WorktreeChangedFile, 'relativePath'>[],
  patches: readonly { readonly relativePath: string; readonly content: string }[],
): CandidateChangedFile[] {
  const byPath = new Map<string, number>()
  for (const { relativePath, content } of patches) {
    if (byPath.has(relativePath)) throw new ProposerAdapterError('ADMISSION_DENIED', 'Duplicate declared patch path')
    byPath.set(relativePath, Buffer.byteLength(content, 'utf8'))
  }
  if (observed.some(({ relativePath }) => !byPath.has(relativePath))) {
    throw new ProposerAdapterError('ADMISSION_DENIED', 'Observed change was not part of the declared patch')
  }
  return [...byPath].map(([relativePath, diffBytes]) => ({ relativePath, diffBytes }))
}

export function mapWorktreeDelta(delta: readonly WorktreeChangedFile[]): CandidateChangedFile[] {
  return delta.map(entry => ({ relativePath: entry.relativePath, diffBytes: entry.diffBytes }))
}
