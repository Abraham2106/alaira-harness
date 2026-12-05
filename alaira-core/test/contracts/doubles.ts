/**
 * In-memory test doubles for the store ports (ADR-D5). Each implements its port completely and passes the same
 * contract suite as the durable implementation, so tests that use them exercise real port semantics.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluationResultPort, TaskEvaluatorPort } from '../../src/tasks/ports.ts'
import type { CandidateArtifact, TaskDefinition } from '../../src/tasks/types.ts'
import { evaluateTaskInVerifierChild } from '../../src/tasks/verifier-child-runner.ts'
import { JOURNAL_STEP_NAMES, type JournalResumeState, type JournalStepName, type JournalStepRecord, type JournalStore } from '../../src/stores/journal-store.ts'
import { SealedBudgetError, type SealedBudgetReceipt, type SealedBudgetStore } from '../../src/stores/sealed-budget-store.ts'
import type { EvidenceSettlement, EvidenceStore } from '../../src/stores/evidence-store.ts'
import type { CampaignEvidenceKey, CampaignEvidenceRow } from '../../src/tasks/campaign-evidence.ts'
import type { ActiveProfilePointer, PointerPublication, ProfileStore } from '../../src/stores/profile-store.ts'
import type { ActivePointerRecord, ModelHarnessProfile } from '../../src/userland/types.ts'
import type { Clock } from '../../src/stores/clock.ts'

const steps = new Set<string>(JOURNAL_STEP_NAMES)

export class MemoryJournal implements JournalStore {
  private readonly rows: JournalStepRecord[] = []
  private readonly promotions = new Map<string, number>()
  constructor(private readonly clock: Clock) {}

  appendStep(campaignId: string, roundNumber: number, step: JournalStepName, payload: Record<string, unknown> = {}): JournalStepRecord {
    if (!steps.has(step)) throw new Error('journal: unknown step')
    if (Object.hasOwn(payload, 'digest')) throw new Error('journal-payload: digest is reserved')
    const record = Object.freeze({
      sequence: this.rows.length + 1, campaignId, roundNumber, step, at: this.clock.now(),
      payload: Object.freeze({ ...payload }),
    })
    this.rows.push(record)
    return record
  }
  readSteps(): JournalStepRecord[] { return [...this.rows] }
  resumeState(campaignId: string): JournalResumeState | null {
    const last = this.rows.filter(row => row.campaignId === campaignId).at(-1)
    return last === undefined ? null : Object.freeze({
      campaignId, roundNumber: last.roundNumber, lastStep: last.step, lastPayload: last.payload,
      promotionKeys: this.listPromotionKeys(),
    })
  }
  promotionKey(campaignId: string, roundNumber: number, kind: string, artifactDigest: string): string {
    return createHash('sha256').update(JSON.stringify({ campaignId, roundNumber, kind, artifactDigest })).digest('hex')
  }
  hasPromotion(key: string): boolean { return this.promotions.has(key) }
  commitPromotion(key: string, roundNumber: number): void { if (!this.promotions.has(key)) this.promotions.set(key, roundNumber) }
  listPromotionKeys(): string[] { return [...this.promotions.keys()].sort() }
  lastRoundNumber(campaignId: string): number { return this.rows.filter(row => row.campaignId === campaignId).at(-1)?.roundNumber ?? 0 }
}

export class MemorySealedBudget implements SealedBudgetStore {
  private readonly reservations = new Map<string, { executionDigest: string, receipt?: string }>()
  constructor(private readonly policyDigest: string, private readonly maximum: number) {}
  reserve(checkpointId: string, executionDigest: string): void {
    if (this.reservations.has(checkpointId)) throw new SealedBudgetError('CONSUMED', 'sealed-budget: checkpoint already consumed')
    if (this.reservations.size >= this.maximum) throw new SealedBudgetError('EXHAUSTED', 'sealed-budget: checkpoint budget exhausted')
    this.reservations.set(checkpointId, { executionDigest })
  }
  settle(checkpointId: string, receipt: string): void {
    const row = this.reservations.get(checkpointId)
    if (row === undefined || row.receipt !== undefined) throw new Error('sealed-budget: no open reservation')
    row.receipt = receipt
  }
  read(checkpointId: string): SealedBudgetReceipt {
    const row = this.reservations.get(checkpointId)
    if (row?.receipt === undefined) throw new Error('sealed-receipt: query has no settled receipt')
    return { receipt: row.receipt, executionDigest: row.executionDigest, policyDigest: this.policyDigest }
  }
  close(): void {}
}

const evidenceId = (key: CampaignEvidenceKey) => JSON.stringify([key.evaluationId, key.partition, key.taskId, key.taskVersion, key.repetition, key.seed])

export class MemoryEvidence implements EvidenceStore {
  private readonly rows = new Map<string, CampaignEvidenceRow>()
  reserve(key: CampaignEvidenceKey): void {
    if (this.rows.has(evidenceId(key))) throw new Error('Evidence reservation rejected (duplicate or storage failure)')
    this.rows.set(evidenceId(key), { key, state: 'reserved', status: null, cost: null, usage: null })
  }
  settle(key: CampaignEvidenceKey, result: EvidenceSettlement): void {
    const row = this.rows.get(evidenceId(key))
    if (row?.state !== 'reserved') throw new Error('Evidence reservation missing or already settled')
    const { unit, total, modelCalls, complete } = result.cost
    this.rows.set(evidenceId(key), {
      key, state: result.failed ? 'failed' : 'completed', status: result.status, cost: { unit, total, modelCalls, complete },
      usage: result.usage === undefined ? null : { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens },
      ...(result.policyAudit === undefined ? {} : { policyAudit: { ...result.policyAudit } }),
    })
  }
  read(evaluationId: string): readonly CampaignEvidenceRow[] {
    return [...this.rows.values()].filter(row => row.key.evaluationId === evaluationId)
  }
}

export class MemoryProfiles implements ProfileStore {
  readonly profiles = new Map<string, ModelHarnessProfile>()
  async get(digest: string): Promise<ModelHarnessProfile> {
    const profile = this.profiles.get(digest)
    if (profile === undefined) throw new Error('profile: unknown digest')
    return profile
  }
  resolveByDigest(digest: string): Promise<ModelHarnessProfile> { return this.get(digest) }
}

export class MemoryPointer implements ActiveProfilePointer {
  active: ActivePointerRecord | null = null
  constructor(private readonly store: ProfileStore) {}
  readCurrent(): ActivePointerRecord | null { return this.active && { ...this.active } }
  async activate(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord> {
    await this.store.resolveByDigest(profileDigest)
    return this.publish(publication, previous => {
      const same = previous?.profileDigest === profileDigest
      const revertDigest = same ? previous.revertDigest : previous?.profileDigest
      const revertMarkDigest = same ? previous.revertMarkDigest : previous?.markDigest
      return {
        version: 1, profileDigest,
        ...(markDigest === undefined ? {} : { markDigest }),
        ...(revertDigest === undefined ? {} : { revertDigest }),
        ...(revertMarkDigest === undefined ? {} : { revertMarkDigest }),
      }
    })
  }
  async restore(profileDigest: string, markDigest?: string, publication?: PointerPublication): Promise<ActivePointerRecord> {
    await this.store.resolveByDigest(profileDigest)
    return this.publish(publication, () => ({ version: 1, profileDigest, ...(markDigest === undefined ? {} : { markDigest }) }))
  }
  private publish(
    publication: PointerPublication | undefined, derive: (current: ActivePointerRecord | null) => ActivePointerRecord,
  ): ActivePointerRecord {
    const reservation = publication?.ledger.holdCurrentTip(publication.expectedTip)
    try {
      if (publication?.expectedActive !== undefined && JSON.stringify(this.active) !== JSON.stringify(publication.expectedActive)) {
        throw new Error('pointer: active record changed before publication')
      }
      this.active = derive(this.active)
      return { ...this.active }
    } finally {
      reservation?.[Symbol.dispose]()
    }
  }
}

/**
 * Test-double task evaluator: the artifact comes from a script instead of an agent, but verification is the real
 * verifier child, cost is fully metered (or explicitly not), and failures carry their cost. Passes the shared
 * `TaskEvaluatorPort` contract, so campaigns that use it exercise real port semantics.
 */
export class ScriptedTaskEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, { readonly patches?: readonly string[] }> {
  constructor(private readonly script: {
    readonly label: string
    readonly respond: (definition: TaskDefinition, patches: readonly string[]) => CandidateArtifact
    readonly metered?: boolean
    readonly crash?: boolean
  }) {}
  fingerprint(): string { return createHash('sha256').update(`scripted-evaluator:${this.script.label}`).digest('hex') }
  async evaluate(definition: TaskDefinition, _driver: ModelDriverPort, _request: EvaluationRequestPort, authority: EvaluationAuthorityPort,
    options?: { readonly patches?: readonly string[] }): Promise<TaskEvaluationResultPort> {
    authority.signal.throwIfAborted()
    const metered = this.script.metered !== false
    const usage = { inputTokens: 20, outputTokens: 6 }
    const cost = { unit: 'tokens' as const, total: metered ? 26 : 0, modelCalls: 1, complete: metered }
    if (this.script.crash) throw Object.assign(new Error('scripted runtime crashed'), { cost: { ...cost, complete: false } })
    const verification = await evaluateTaskInVerifierChild(definition, this.script.respond(definition, options?.patches ?? []))
    return { cost, verification, ...(metered ? { usage } : {}) }
  }
}

/** True when an alaira-profile-v0 patch file contains `marker` in any profile file. */
export function profileContains(patches: readonly string[], marker: string): boolean {
  return patches.some(path => {
    try {
      const profile = JSON.parse(readFileSync(path, 'utf8')) as { format?: string, files?: Record<string, string> }
      return profile.format === 'alaira-profile-v0' && Object.values(profile.files ?? {}).some(text => text.includes(marker))
    } catch { return false }
  })
}
