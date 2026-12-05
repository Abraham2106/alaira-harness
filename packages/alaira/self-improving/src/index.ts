/** Self-improving harness loop (Algorithm 1); disabled by default via Cordis config. */
import { isAbsolute, join } from 'node:path'
import { Context, Service } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { ExperimentLedger } from '@deepseek-ai/dsh-alaira-experiment-ledger'
import {
  ActiveHarnessPointer,
  ModelHarnessProfileStore,
  identityKey,
  pointerPath,
} from '@deepseek-ai/dsh-alaira-userland'
import type { SelfImprovingConfig } from './loop.ts'
import { SelfImprovingDisabledError } from './loop.ts'
import {
  projectSelfImprovingLineageExport,
  projectSelfImprovingLineagePanel,
  serializeSelfImprovingLineageJsonl,
  type SelfImprovingLineageJsonl,
  type SelfImprovingLineagePanel,
} from './lineage-panel.ts'
import {
  startSelfImprovingCampaignFromHost,
  runBaselineFromHost,
  runSealedCheckpointFromHost,
  applySealedRegressionFromHost,
  type SelfImprovingHarnessHostConfig,
} from './host-start.ts'
import {
  CampaignAlreadyRunningError,
  CampaignModeDeniedError,
  type CampaignControlStatus,
  type CampaignStartReceipt,
} from './campaign-control.ts'

export {
  DEFAULT_SELF_IMPROVING_ENABLED,
  SelfImprovingDisabledError,
  getActiveProfile,
  getMarks,
  listRounds,
  recordHostileAction,
  resumeAfterCrash,
  runSelfImprovingCampaign,
  type ActiveProfileLineageView,
  type MarkLineageView,
  type RoundLineageView,
  type SelfImprovingCampaignDeps,
  type SelfImprovingCampaignHooks,
  type SelfImprovingConfig,
  type SelfImprovingRunResult,
  type SelfImprovingRoundSummary,
  type SelfImprovingStopReason,
} from './loop.ts'
export {
  buildSelfImprovingCampaignDeps,
  startSelfImprovingCampaignFromHost,
  runBaselineFromHost,
  type BaselineReceipt,
  runSealedCheckpointFromHost,
  applySealedRegressionFromHost,
  type BuiltSelfImprovingHost,
  type SelfImprovingHarnessHostConfig,
  type SelfImprovingHostSeam,
} from './host-start.ts'
export type { SealedRegressionCheck, SealedRegressionDecision } from './sealed-regression.ts'
export {
  SelfImprovingJournal,
  journalGenesisDigest,
  type JournalResumeState,
  type JournalStepName,
  type JournalStepRecord,
} from './journal.ts'
export {
  mergeAcceptedCandidates,
  selectBestSingleCandidate,
  type MergeBuildResult,
  type MergeCandidateContribution,
  type MergePatch,
} from './merge.ts'
export {
  CampaignAlreadyRunningError,
  CampaignModeDeniedError,
  type CampaignControlStatus,
  type CampaignStartReceipt,
} from './campaign-control.ts'
export {
  assertSelfImprovingLineageExportSanitized,
  assertSelfImprovingLineagePanelSanitized,
  LINEAGE_PANEL_FORBIDDEN_SUBSTRINGS,
  projectSelfImprovingLineageExport,
  projectSelfImprovingLineagePanel,
  serializeSelfImprovingLineageJsonl,
  type LineageExportLine,
  type SelfImprovingLineageJsonl,
  type SelfImprovingLineagePanel,
} from './lineage-panel.ts'

export const DEFAULT_SELF_IMPROVING_CONFIG = Object.freeze({
  enabled: false,
  maxRounds: 32,
  tauPar: 3,
  candidateCount: 4,
  rho: 0.1,
} satisfies SelfImprovingConfig)

declare module '@deepseek-ai/cordis' {
  interface Context { alairaSelfImproving: SelfImprovingHarness }
}

function absoluteExecutable(value: string): string {
  if (!isAbsolute(value)) throw new Error('self-improving-config: executable path must be absolute')
  return value
}

/** Cordis host row; start() fails closed when config.enabled is false. */
export class SelfImprovingHarness extends Service {
  static readonly inject = ['alairaHarnessProfile', 'alairaAudit', 'alairaDrivers'] as const

  static Config = z.transform(
    z.object({
      enabled: z.boolean().default(false),
      evaluationSessionId: z.string().pattern(/^[A-Za-z0-9_-]{1,200}$/),
      executionMode: z.union([z.const('campaign'), z.const('sealed'), z.const('baseline')]).default('campaign'),
      baselineEvidencePath: z.transform(z.string(), absoluteExecutable),
      baselineTemperature: z.number().min(0).max(2),
      baselineMaxTokens: z.number().step(1).min(1).max(Number.MAX_SAFE_INTEGER),
      baselineSeed: z.number().step(1).min(0).max(0xffffffff),
      maxRounds: z.number().step(1).min(1).default(32),
      tauPar: z.number().step(1).min(1).default(3),
      candidateCount: z.number().step(1).min(1).default(4),
      rho: z.number().min(0).default(0.1),
      costBudget: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER),
      proposerSeed: z.string().pattern(/^[A-Za-z0-9_.-]{1,200}$/),
      proposerTemperature: z.number().min(0).max(2),
      journalPath: z.string(),
      ledgerPath: z.string(),
      ledgerMaxRecords: z.number().step(1).min(1).default(4096),
      gitRoot: z.string(),
      profilesDirectory: z.string(),
      driverId: z.string(),
      campaignId: z.string(),
      catalogDirectory: z.string(),
      strictLinuxGuards: z.boolean(),
      evaluationGitExecutable: z.transform(z.string(), absoluteExecutable),
      evaluationDocker: z.union([z.const(undefined), z.object({
        executable: z.transform(z.string(), absoluteExecutable).required(),
        image: z.string().pattern(/^sha256:[a-f0-9]{64}$/).required(),
      }).required()]),
      gateAblation: z.object({
        C1: z.boolean(), C4: z.boolean(), skipR2Only: z.boolean(), skipR3Only: z.boolean(),
      }),
      sealedEvaluation: z.union([z.const(undefined), z.object({
        statePath: z.transform(z.string(), absoluteExecutable).required(),
        nSl: z.number().step(1).min(0).max(Number.MAX_SAFE_INTEGER).required(),
        checkpoints: z.array(z.object({
          id: z.string().pattern(/^[A-Za-z0-9_.-]{1,200}$/).required(),
          taskRefDigest: z.string().pattern(/^[a-f0-9]{64}$/).required(),
          profileDigest: z.string().pattern(/^[a-f0-9]{64}$/).required(),
        }).required()).required(),
        regressionChecks: z.array(z.object({
          id: z.string().pattern(/^[A-Za-z0-9_.-]{1,200}$/).required(),
          baselineCheckpointId: z.string().pattern(/^[A-Za-z0-9_.-]{1,200}$/).required(),
          candidateCheckpointId: z.string().pattern(/^[A-Za-z0-9_.-]{1,200}$/).required(),
        }).required()),
      }).required()]),
      partitionSeed: z.string().default('alaira-self-improving-v1'),
      repetitions: z.number().step(1).min(1).default(1),
      markActor: z.string().default('kernel-host-self-improving'),
      identityDriverId: z.string().default('self-improving-host'),
      identityModelId: z.string().default('self-improving-model'),
    }),
    value => ({
      ...value,
      ...(value.costBudget !== undefined ? { costBudget: value.costBudget } : {}),
      ...(value.gitRoot ? { gitRoot: value.gitRoot } : {}),
      ...(value.profilesDirectory ? { profilesDirectory: value.profilesDirectory } : {}),
      ...(value.driverId ? { driverId: value.driverId } : {}),
      ...(value.campaignId ? { campaignId: value.campaignId } : {}),
      ...(value.catalogDirectory ? { catalogDirectory: value.catalogDirectory } : {}),
    }),
    true,
  )

  private readonly parsed: SelfImprovingConfig
  private readonly hostConfig: SelfImprovingHarnessHostConfig
  private campaignRunning = false
  constructor(ctx: Context, config: SelfImprovingHarnessHostConfig) {
    super(ctx, 'alairaSelfImproving')
    this.parsed = {
      enabled: config.enabled,
      maxRounds: config.maxRounds,
      tauPar: config.tauPar,
      candidateCount: config.candidateCount,
      rho: config.rho,
      ...(config.proposerSeed === undefined ? {} : { proposerSeed: config.proposerSeed }),
      ...(config.proposerTemperature === undefined ? {} : { proposerTemperature: config.proposerTemperature }),
      ...(config.costBudget !== undefined ? { costBudget: config.costBudget } : {}),
    }
    this.hostConfig = { ...config, enabled: this.parsed.enabled }
  }

  get config(): SelfImprovingConfig {
    return this.parsed
  }

  /** Run Algorithm 1 when `enabled` is true; otherwise fail closed without evaluation. */
  async start(sessionId?: string): Promise<Awaited<ReturnType<typeof startSelfImprovingCampaignFromHost>>> {
    if (!this.parsed.enabled) throw new SelfImprovingDisabledError()
    return startSelfImprovingCampaignFromHost(this.ctx, {
      ...this.hostConfig,
      ...(sessionId === undefined ? {} : { evaluationSessionId: sessionId }),
    })
  }

  /** Local UI status: flag, mode, campaign id, in-process running bit. No partition payloads. */
  readCampaignStatus(): Promise<CampaignControlStatus> {
    if (!this.parsed.enabled) throw new SelfImprovingDisabledError()
    return Promise.resolve({
      enabled: true,
      executionMode: this.hostConfig.executionMode ?? 'campaign',
      campaignId: this.hostConfig.campaignId ?? '',
      running: this.campaignRunning,
    })
  }

  /**
   * Start an ordinary campaign from the local UI.
   * Sealed hosts and a second overlapping start fail closed. This is not a G4 protocol run.
   */
  async startCampaignFromUi(sessionId?: string): Promise<CampaignStartReceipt> {
    if (!this.parsed.enabled) throw new SelfImprovingDisabledError()
    if ((this.hostConfig.executionMode ?? 'campaign') !== 'campaign') throw new CampaignModeDeniedError()
    if (this.campaignRunning) throw new CampaignAlreadyRunningError()
    this.campaignRunning = true
    try {
      const result = await this.start(sessionId)
      return {
        campaignId: result.campaignId,
        roundsCompleted: result.roundsCompleted,
        stopReason: result.stopReason,
      }
    }
    finally {
      this.campaignRunning = false
    }
  }

  /** Baseline-only operation, separated from optimization and sealed checkpoints. */
  async startBaselineFromUi(sessionId?: string): Promise<Awaited<ReturnType<typeof runBaselineFromHost>>> {
    if (!this.parsed.enabled) throw new SelfImprovingDisabledError()
    if (this.hostConfig.executionMode !== 'baseline') throw new CampaignModeDeniedError()
    if (this.campaignRunning) throw new CampaignAlreadyRunningError()
    this.campaignRunning = true
    try { return await runBaselineFromHost(this.ctx, this.hostConfig, sessionId) }
    finally { this.campaignRunning = false }
  }

  /**
   * Execute one preregistered query only in a dedicated, opt-in sealed evaluation host.
   * @param checkpointId Exact registered id; its profile is host-selected, never changed by this call.
   * @returns Content-free independent receipt. Consumed or interrupted queries refuse replay.
   */
  async runSealedCheckpoint(checkpointId: string): Promise<Awaited<ReturnType<typeof runSealedCheckpointFromHost>>> {
    return runSealedCheckpointFromHost(this.ctx, this.hostConfig, checkpointId)
  }

  /**
   * Apply a registered sealed comparison using persisted observations, without another query.
   * @param checkId Exact independent comparison registered before its queries.
   * @returns Keep or recoverable rollback with sealed consumption recorded in the ledger.
   */
  async applySealedRegression(checkId: string): Promise<Awaited<ReturnType<typeof applySealedRegressionFromHost>>> {
    return applySealedRegressionFromHost(this.ctx, this.hostConfig, checkId)
  }

  /** Read-only lineage for local UI; fail closed when the feature flag is off. */
  async readLineagePanel(): Promise<SelfImprovingLineagePanel> {
    if (!this.parsed.enabled) throw new SelfImprovingDisabledError()
    const gitRoot = this.hostConfig.gitRoot ?? process.env.DSH_WORKSPACE_ROOT ?? process.cwd()
    const profilesDirectory = this.hostConfig.profilesDirectory ?? join(gitRoot, 'alaira', 'profiles')
    const ledger = await ExperimentLedger.open(this.hostConfig.ledgerPath, this.hostConfig.ledgerMaxRecords)
    try {
      const store = await ModelHarnessProfileStore.open(profilesDirectory, gitRoot)
      const pointer = await ActiveHarnessPointer.open(
        pointerPath(profilesDirectory, identityKey({
          driverId: this.hostConfig.identityDriverId,
          modelId: this.hostConfig.identityModelId,
        })),
        store,
      )
      return projectSelfImprovingLineagePanel(ledger, pointer)
    }
    finally {
      ledger.close()
    }
  }

  /** Sanitized JSONL of ledger decisions; fail closed when the feature flag is off. */
  async exportLineageJsonl(): Promise<SelfImprovingLineageJsonl> {
    if (!this.parsed.enabled) throw new SelfImprovingDisabledError()
    const ledger = await ExperimentLedger.open(this.hostConfig.ledgerPath, this.hostConfig.ledgerMaxRecords)
    try {
      return serializeSelfImprovingLineageJsonl(projectSelfImprovingLineageExport(ledger))
    }
    finally {
      ledger.close()
    }
  }
}

export default SelfImprovingHarness
