/** Explicit model, agent or fixture proposer with worktree-isolated candidates. */
import { createHash } from 'node:crypto'
import type { AgentDriver, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { ModelTokenMeter, type ModelTokenCost } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { CandidateChangedFile, CandidateDiffDecision, SurfaceManifest } from '@deepseek-ai/dsh-alaira-harness-profile'
import { admitCandidateDiff } from '@deepseek-ai/dsh-alaira-harness-profile'
import type { EditableSurface, EvidencePackage, FailurePhi } from './miner.ts'
import {
  assertWorktreeSigmaClean,
  createCandidateWorktree,
  extractWorktreeDelta,
  writeUserlandFile,
  type CandidateWorktreeHandle,
  type WorktreeChangedFile,
} from './worktree.ts'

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

/** Bounded source projection, independent of held-out evidence and protected code. */
export function projectEditableFiles(files: readonly EditableProposerFile[], policy: ProposerEditPolicy): readonly EditableProposerFile[] {
  const fixed = new Set([...policy.fixedLoadout.prompts, ...policy.fixedLoadout.tools, ...policy.fixedLoadout.guards])
  const selected: EditableProposerFile[] = []
  let bytes = 0
  for (const file of files) {
    const path = file.relativePath
    const name = path.split('/').at(-1) ?? ''
    const size = Buffer.byteLength(file.content)
    if (!/^userland\/(prompts|skills)\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+\.(txt|md)$/.test(path)
      || path.split('/').some(part => part === '.' || part === '..')
      || !policy.editablePaths.some(root => path.startsWith(root.replace(/\/$/, '') + '/'))
      || fixed.has(path) || fixed.has(name) || fixed.has(name.replace(/\.(txt|md)$/, ''))
      || selected.some(row => row.relativePath === path)
      || size > 4096 || bytes + size > 16384 || selected.length >= 8
      || createHash('sha256').update(file.content).digest('hex') !== file.digest) continue
    selected.push(Object.freeze({ relativePath: path, digest: file.digest, content: file.content }))
    bytes += size
  }
  return Object.freeze(selected)
}

export type ProposerModelHook = (
  driver: ModelDriver,
  context: ProposerDriverContext,
) => Promise<readonly ScriptedProposerPatch[]>

export type ProposerAgentHook = (
  driver: AgentDriver,
  context: ProposerDriverContext,
) => Promise<readonly ScriptedProposerPatch[]>

export class ProposerAdapterError extends Error {
  readonly code: 'AUDIT_INVALID' | 'NO_PATCHES' | 'ADMISSION_DENIED' | 'NOT_CONFIGURED'
  constructor(code: ProposerAdapterError['code'], message: string) {
    super(message)
    this.name = 'ProposerAdapterError'
    this.code = code
  }
}

const SURFACES: ReadonlySet<EditableSurface> = new Set([
  'prompt', 'skill', 'tool', 'guard', 'verifier', 'profile',
])

function validateAuditRecord(record: CandidateAuditRecord): void {
  if (typeof record.targetSignature !== 'string' || record.targetSignature.length === 0) {
    throw new ProposerAdapterError('AUDIT_INVALID', 'targetSignature is required')
  }
  if (!SURFACES.has(record.surface)) {
    throw new ProposerAdapterError('AUDIT_INVALID', `invalid surface: ${record.surface}`)
  }
  if (typeof record.expectedEffect !== 'string' || record.expectedEffect.length === 0) {
    throw new ProposerAdapterError('AUDIT_INVALID', 'expectedEffect is required')
  }
  if (!Array.isArray(record.regressionRisks)) {
    throw new ProposerAdapterError('AUDIT_INVALID', 'regressionRisks must be an array')
  }
}

function projectEditPolicy(manifest: SurfaceManifest): ProposerEditPolicy {
  return Object.freeze({
    manifestId: manifest.id,
    manifestDigest: manifest.digest,
    editablePaths: Object.freeze([...manifest.surfaces].sort()),
    fixedLoadout: Object.freeze({
      prompts: Object.freeze([...manifest.fixed.prompts].sort()),
      tools: Object.freeze([...manifest.fixed.tools].sort()),
      guards: Object.freeze([...manifest.fixed.guards].sort()),
    }),
    budget: Object.freeze({ ...manifest.budget }),
  })
}

export interface ProposerAdapterOptions {
  readonly editableFiles?: readonly EditableProposerFile[]
  readonly manifest: SurfaceManifest
  readonly gitRoot: string
  readonly roundId: string
  readonly evidence: EvidencePackage
  readonly scriptedPatches?: readonly ScriptedProposerPatch[]
  readonly modelDriver?: ModelDriver
  readonly agentDriver?: AgentDriver
  readonly modelHook?: ProposerModelHook
  readonly agentHook?: ProposerAgentHook
}

/** One candidate proposal in an ephemeral worktree with R4 pre-admission when available. */
export class ProposerAdapter {
  private readonly tokenMeter = new ModelTokenMeter()
  private agentCostUnavailable = false
  /** Cumulative tokens consumed, including rejected patches and failed model calls. */
  get cost(): ModelTokenCost {
    const cost = this.tokenMeter.snapshot()
    return this.agentCostUnavailable ? { ...cost, complete: false } : cost
  }
  private readonly manifest: SurfaceManifest
  private readonly editPolicy: ProposerEditPolicy
  private readonly editableFiles: readonly EditableProposerFile[]
  private readonly gitRoot: string
  private readonly roundId: string
  private readonly evidence: EvidencePackage
  private readonly scriptedPatches: readonly ScriptedProposerPatch[] | undefined
  private readonly modelDriver: ModelDriver | undefined
  private readonly agentDriver: AgentDriver | undefined
  private readonly modelHook: ProposerModelHook | undefined
  private readonly agentHook: ProposerAgentHook | undefined
  private active: CandidateWorktreeHandle | undefined

  constructor(options: ProposerAdapterOptions) {
    this.manifest = options.manifest
    this.editPolicy = projectEditPolicy(options.manifest)
    this.editableFiles = projectEditableFiles(options.editableFiles ?? [], this.editPolicy)
    this.gitRoot = options.gitRoot
    this.roundId = options.roundId
    this.evidence = options.evidence
    this.scriptedPatches = options.scriptedPatches
    this.modelDriver = options.modelDriver
    this.agentDriver = options.agentDriver
    this.modelHook = options.modelHook
    this.agentHook = options.agentHook
  }

  async proposeCandidate(candidateIndex: number, options?: ProposeCandidateOptions): Promise<ProposerCandidate> {
    if (this.active) await this.active.cancel()
    const worktree = await createCandidateWorktree({
      gitRoot: this.gitRoot,
      roundId: this.roundId,
      candidateIndex,
      profile: this.manifest,
    })
    this.active = worktree
    try {
      const targetPhi = this.evidence.groups[0]?.phi
      const context: ProposerDriverContext = {
        candidateIndex,
        evidence: this.evidence,
        editPolicy: this.editPolicy,
        editableFiles: this.editableFiles,
        ...(targetPhi !== undefined ? { targetPhi } : {}),
      }
      const patches = await this.resolvePatches(context)
      const firstPatch = patches[0]
      if (!firstPatch) {
        throw new ProposerAdapterError('NO_PATCHES', 'Proposer produced no edits')
      }
      if (patches.every(patch => this.editableFiles.some(file => file.relativePath === patch.relativePath
        && file.digest === createHash('sha256').update(patch.content).digest('hex')))) {
        throw new ProposerAdapterError('NO_PATCHES', 'Proposer repeated the evaluated base source without edits')
      }
      for (const patch of patches) {
        validateAuditRecord(patch.audit)
        await writeUserlandFile(worktree.worktreePath, patch.relativePath, patch.content, this.manifest)
      }
      await assertWorktreeSigmaClean(worktree.worktreePath, this.manifest)
      const delta = await extractWorktreeDelta(worktree.worktreePath)
      if (delta.length === 0) throw new ProposerAdapterError('NO_PATCHES', 'Proposer produced no worktree changes')
      const admission = await admitCandidateDiff(this.manifest, worktree.worktreePath, delta)
      if (admission.decision === 'deny') {
        throw new ProposerAdapterError('ADMISSION_DENIED', admission.reason)
      }
      const patchBodies = Object.freeze(
        patches.map(patch => Object.freeze({ relativePath: patch.relativePath, content: patch.content })),
      )
      if (options?.retainWorktree) {
        let cleaned = false
        const cleanup = async () => {
          if (cleaned) return
          cleaned = true
          await worktree.finish()
          if (this.active === worktree) this.active = undefined
        }
        return Object.freeze({
          candidateIndex,
          worktreePath: worktree.worktreePath,
          delta,
          patches: patchBodies,
          audit: Object.freeze({ ...firstPatch.audit, regressionRisks: [...firstPatch.audit.regressionRisks] }),
          admission,
          cleanup,
        })
      }
      const result: ProposerCandidate = Object.freeze({
        candidateIndex,
        worktreePath: worktree.worktreePath,
        delta,
        patches: patchBodies,
        audit: Object.freeze({ ...firstPatch.audit, regressionRisks: [...firstPatch.audit.regressionRisks] }),
        admission,
      })
      await worktree.finish()
      this.active = undefined
      return result
    }
    catch (error) {
      await worktree.cancel()
      this.active = undefined
      throw error
    }
  }

  async cancel(): Promise<void> {
    if (!this.active) return
    await this.active.cancel()
    this.active = undefined
  }

  private async resolvePatches(context: ProposerDriverContext): Promise<readonly ScriptedProposerPatch[]> {
    if (this.scriptedPatches && this.scriptedPatches.length > 0) return this.scriptedPatches
    if (this.agentDriver && this.agentHook) {
      this.agentCostUnavailable = true
      return this.agentHook(this.agentDriver, context)
    }
    if (this.modelDriver && this.modelHook) {
      const driver = this.modelDriver
      const measured: ModelDriver = {
        metadata: driver.metadata,
        stream: request => this.tokenMeter.stream(driver, request),
        listModels: (...args) => driver.listModels(...args),
        resolveModel: (...args) => driver.resolveModel(...args),
        dispose: () => driver.dispose(),
      }
      return this.modelHook(measured, context)
    }
    throw new ProposerAdapterError('NOT_CONFIGURED', 'Configure a model driver and hook, an agent driver and hook, or explicit fixture patches')
  }
}

/** Loop-facing proposer surface; campaign tests may stub this without constructing {@link ProposerAdapter}. */
export type ProposerSession = Pick<ProposerAdapter, 'proposeCandidate' | 'cancel'> & {
  readonly cost: ModelTokenCost
}

export function mapWorktreeDelta(delta: readonly WorktreeChangedFile[]): CandidateChangedFile[] {
  return delta.map(entry => ({ relativePath: entry.relativePath, diffBytes: entry.diffBytes }))
}
