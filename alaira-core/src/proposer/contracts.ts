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

/**
 * One declared file change: the full new `content`, or with `delete` the removal of the file. A deletion carries empty
 * content, so byte accounting and digests that predate deletions read it unchanged.
 */
export interface ProfilePatch {
  readonly relativePath: string
  readonly content: string
  readonly delete?: true
}

export interface ProposerCandidate {
  readonly candidateIndex: number
  readonly worktreePath: string
  readonly delta: readonly CandidateChangedFile[]
  readonly patches: readonly ProfilePatch[]
  readonly audit: CandidateAuditRecord
  readonly admission: CandidateDiffDecision
  /** Release the retained worktree once preflight/evaluation completes. */
  readonly cleanup?: () => Promise<void>
}

export interface ProposeCandidateOptions {
  /** Retain worktree on disk until caller invokes `candidate.cleanup()` (for tool preflight). */
  readonly retainWorktree?: boolean
}

export interface ScriptedProposerPatch extends ProfilePatch {
  readonly audit: CandidateAuditRecord
}

/**
 * One slot of a scripted proposer's file: a patch, or `{"abstain":true}` to keep the profile, as a model proposer
 * does with `{"patches":[]}` under prompt v2. A slot missing from the file stays a fault (`NO_PATCHES`).
 */
export type ScriptedProposerSlot = ScriptedProposerPatch | { readonly abstain: true }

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
  /** The profile opted into skills: a proposer may also create `userland/skills/<name>/SKILL.md`. */
  readonly skillSurface?: true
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

/** Harness components a profile may carry beside its prompts; the same path the DSH host reads. */
export const HARNESS_COMPONENTS_FILE = 'userland/harness/components.json'
/** A skill file a proposer may create or delete; the same pattern the DSH host projects as a runtime skill. */
export const PROPOSER_SKILL_FILE = /^userland\/skills\/[a-z0-9]+(?:-[a-z0-9]+)*\/SKILL\.md$/
const PROFILE_TEXT_FILE = /^userland\/(prompts|skills)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(txt|md)$/
const MAX_PROJECTED_FILES = 8
const MAX_PROJECTED_FILE_BYTES = 4096
const MAX_PROJECTED_BYTES = 16384

/** Whether the policy lets a proposer touch `path` at all: file kind, editable roots and fixed loadout. Content aside. */
export function proposerPathFilter(policy: ProposerEditPolicy): (path: string) => boolean {
  const fixed = new Set([...policy.fixedLoadout.prompts, ...policy.fixedLoadout.tools, ...policy.fixedLoadout.guards])
  const roots = policy.editablePaths.map(root => root.replace(/\/$/, '') + '/')
  return path => {
    const name = path.split('/').at(-1) ?? ''
    return (PROFILE_TEXT_FILE.test(path) || path === HARNESS_COMPONENTS_FILE)
      && !path.split('/').some(part => part === '.' || part === '..')
      && roots.some(root => path.startsWith(root))
      && !fixed.has(path) && !fixed.has(name) && !fixed.has(name.replace(/\.(txt|md)$/, ''))
  }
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
  const allowed = proposerPathFilter(policy)
  const selected: EditableProposerFile[] = []
  let harness: EditableProposerFile | undefined
  let bytes = 0
  const add = (file: EditableProposerFile) => {
    if (selected.length >= MAX_PROJECTED_FILES) return
    const path = file.relativePath
    const size = Buffer.byteLength(file.content)
    if (!allowed(path)
      || selected.some(row => row.relativePath === path) || harness?.relativePath === path
      || accepts !== undefined && !accepts(path, file.content)
      || size > MAX_PROJECTED_FILE_BYTES
      || createHash('sha256').update(file.content).digest('hex') !== file.digest) return
    const projected = Object.freeze({ relativePath: path, digest: file.digest, content: file.content })
    // The components file is offered only after prompts and skills, so it never displaces one of them.
    if (path === HARNESS_COMPONENTS_FILE) { harness = projected; return }
    if (bytes + size > MAX_PROJECTED_BYTES) return
    selected.push(projected)
    bytes += size
  }
  return {
    add,
    addVerifiedBytes(artifact, content) {
      if (selected.length < MAX_PROJECTED_FILES && content.length <= MAX_PROJECTED_FILE_BYTES) {
        add({ relativePath: artifact.path, digest: artifact.digest, content: content.toString('utf8') })
      }
    },
    finish: () => Object.freeze(harness !== undefined && selected.length < MAX_PROJECTED_FILES
      && bytes + Buffer.byteLength(harness.content) <= MAX_PROJECTED_BYTES ? [...selected, harness] : [...selected]),
  }
}

export function projectEditableFiles(files: readonly EditableProposerFile[], policy: ProposerEditPolicy, accepts?: (path: string, content: string) => boolean): readonly EditableProposerFile[] {
  const projection = createEditableProposerProjection(policy, accepts)
  for (const file of files) projection.add(file)
  return projection.finish()
}

export class ProposerAdapterError extends Error {
  /** `ABSTAINED`: the proposer chose to change nothing, which is an outcome and not a violation. */
  readonly code: 'AUDIT_INVALID' | 'NO_PATCHES' | 'ADMISSION_DENIED' | 'NOT_CONFIGURED' | 'ABSTAINED'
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

/**
 * Bind Git-observed paths to the declared text and account UTF-8 bytes, not numstat lines. A deletion declares no text:
 * it counts as one changed file and zero bytes, so removing a large skill is never harder than keeping it.
 */
export function mapDeclaredPatchBytes(
  observed: readonly Pick<WorktreeChangedFile, 'relativePath'>[],
  patches: readonly ProfilePatch[],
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
