/** Explicit model, agent or fixture proposer with worktree-isolated candidates. */
import { createHash } from 'node:crypto'
import type { AgentDriver, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { ModelTokenMeter, type ModelTokenCost } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { SurfaceManifest } from '@deepseek-ai/dsh-alaira-harness-profile'
import { admitCandidateDiff } from '@deepseek-ai/dsh-alaira-harness-profile'
import type { EditableSurface, EvidencePackage } from './miner.ts'
import {
  ProposerAdapterError,
  projectEditableFiles,
  type CandidateAuditRecord,
  type EditableProposerFile,
  type ProposeCandidateOptions,
  type ProposerCandidate,
  type ProposerDriverContext,
  type ProposerEditPolicy,
  type ScriptedProposerPatch,
} from '@alaira/core/proposer/contracts'

export {
  ProposerAdapterError,
  mapWorktreeDelta,
  projectEditableFiles,
  type CandidateAuditRecord,
  type EditableProposerFile,
  type ProposeCandidateOptions,
  type ProposerCandidate,
  type ProposerDriverContext,
  type ProposerEditPolicy,
  type ProposerSession,
  type ScriptedProposerPatch,
} from '@alaira/core/proposer/contracts'
import {
  assertWorktreeSigmaClean,
  createCandidateWorktree,
  extractWorktreeDelta,
  writeUserlandFile,
  type CandidateWorktreeHandle,
} from './worktree.ts'

export type ProposerModelHook = (
  driver: ModelDriver,
  context: ProposerDriverContext,
) => Promise<readonly ScriptedProposerPatch[]>

export type ProposerAgentHook = (
  driver: AgentDriver,
  context: ProposerDriverContext,
) => Promise<readonly ScriptedProposerPatch[]>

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
