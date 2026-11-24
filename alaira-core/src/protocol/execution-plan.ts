import { createHash } from 'node:crypto'
import { conditionConfig, createC6ConditionConfig, preregistrationManifestDigest, type ExperimentalConditionConfig, type PreregistrationManifest } from './conditions.ts'

/** The amendment freezes choices absent from the historical manifest; its hash covers every field. */
export interface ExecutionAmendment {
  readonly version: 1
  readonly preregistrationSha256: string
  readonly campaign: 'pilot' | 'confirmatory'
  readonly proposerTemperature: number
  readonly evaluationSeeds: readonly string[]
  readonly models: { readonly local: ModelPin; readonly api: ModelPin; readonly externalProposer: ModelPin }
}
export interface ModelPin { readonly family: 'local' | 'api'; readonly driverId: string; readonly modelId: string; readonly fingerprint: string }
export interface ExecutionRun {
  readonly id: string
  readonly condition: ExperimentalConditionConfig
  readonly model: ModelPin
  readonly externalProposer?: ModelPin
  readonly proposerSeed?: string
  readonly proposerTemperature?: number
  readonly operatorSession?: string
  readonly profileNamespace: string
  readonly repetitions: number
  readonly evaluationSeeds: readonly string[]
  readonly partitions: Readonly<Record<'heldIn' | 'heldOut' | 'sealed', readonly string[]>>
  readonly host: { readonly enabled: boolean; readonly maxRounds: number; readonly tauPar: number; readonly candidateCount: number; readonly rho: number; readonly costBudget: number; readonly partitionSeed: string; readonly repetitions: number; readonly gateAblation: ExperimentalConditionConfig['gateAblation']; readonly proposerSeed?: string; readonly proposerTemperature?: number }
}
export interface ExecutionPlan {
  readonly version: 1
  readonly preregistrationSha256: string
  readonly amendmentSha256: string
  readonly manifestDigest: string
  readonly runs: readonly ExecutionRun[]
}
interface RegisteredCampaign { preregistrationManifest: PreregistrationManifest; preregistrationManifestDigest: string; tauPar: number; candidateCount: number; maxRounds: number; repetitions: number; costBudgetTokens: number; partitions?: ExecutionRun['partitions'] }
interface Registration { kind: string; status: string; proposerSeeds: string[]; conditions: Array<{ id: string; selfImprovingEnabled: boolean; gateAblation: ExperimentalConditionConfig['gateAblation']; dslCheckpointsEnabled: boolean; externalProposer: boolean; manualEngineerReference: boolean; lineageScope?: string; arms?: Array<{ lineageScope: string }>; operatorSessionsNamedNotExecuted?: string[] }>; modelFamilies: { local: { weightSha256: string } }; partitions: ExecutionRun['partitions']; pilot: RegisteredCampaign; confirmatory: RegisteredCampaign }
const hash = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex')
const validId = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_.:@/-]{1,200}$/.test(s)
const requireValue = (condition: unknown, message: string): void => { if (!condition) throw new Error(message) }

/** Build a deterministic plan only after model pins and sampling choices have been frozen in an amendment.
 * This does not launch models or prove that a planned operation was executed. */
export function buildExecutionPlan(preregistrationBytes: Uint8Array, amendmentBytes: Uint8Array): ExecutionPlan {
  const prereg = JSON.parse(Buffer.from(preregistrationBytes).toString('utf8')) as Registration
  const amendment = JSON.parse(Buffer.from(amendmentBytes).toString('utf8')) as ExecutionAmendment
  const preregistrationSha256 = hash(preregistrationBytes)
  requireValue(prereg.kind === 'g4-preregistration' && prereg.status === 'PREREGISTERED_NOT_EXECUTED', 'Unsupported preregistration')
  requireValue(amendment.version === 1 && amendment.preregistrationSha256 === preregistrationSha256, 'Amendment does not bind the historical preregistration bytes')
  requireValue(amendment.campaign === 'pilot' || amendment.campaign === 'confirmatory', 'Unknown campaign')
  const campaign = prereg[amendment.campaign]
  requireValue(preregistrationManifestDigest(campaign.preregistrationManifest) === campaign.preregistrationManifestDigest, 'Manifest digest mismatch')
  requireValue(Number.isFinite(amendment.proposerTemperature) && amendment.proposerTemperature > 0, 'Positive proposer temperature required')
  requireValue(Array.isArray(prereg.proposerSeeds) && prereg.proposerSeeds.length >= 3 && new Set(prereg.proposerSeeds).size === prereg.proposerSeeds.length && prereg.proposerSeeds.every(validId), 'At least three distinct proposer seeds required')
  requireValue(Array.isArray(amendment.evaluationSeeds) && amendment.evaluationSeeds.length > 0 && amendment.evaluationSeeds.every(validId) && new Set(amendment.evaluationSeeds).size === amendment.evaluationSeeds.length, 'Distinct evaluation seeds required')
  for (const pin of [amendment.models?.local, amendment.models?.api, amendment.models?.externalProposer]) {
    requireValue(pin && validId(pin.driverId) && validId(pin.modelId) && /^[a-f0-9]{64}$/.test(pin.fingerprint), 'Invalid model pin')
  }
  const { local, api, externalProposer } = amendment.models
  requireValue(local.family === 'local' && api.family === 'api' && externalProposer.family === 'api', 'Local and API model families required')
  requireValue(local.fingerprint === prereg.modelFamilies.local.weightSha256 && api.driverId === 'openrouter' && externalProposer.driverId === 'openrouter', 'Model pins violate preregistration')
  requireValue(!api.modelId.toLowerCase().includes('deepseek') && !externalProposer.modelId.toLowerCase().includes('deepseek') && api.modelId.endsWith(':free') && externalProposer.modelId.endsWith(':free'), 'API pins must be non-DeepSeek free models')
  requireValue(new Set([local.fingerprint, api.fingerprint, externalProposer.fingerprint]).size === 3 && api.modelId !== externalProposer.modelId, 'Model pins must identify distinct models')
  const partitions = campaign.partitions ?? prereg.partitions
  const allTasks = [...partitions.heldIn, ...partitions.heldOut, ...partitions.sealed]
  const sizes = campaign.preregistrationManifest.partitionSizes
  requireValue(allTasks.every(validId) && new Set(allTasks).size === allTasks.length && partitions.heldIn.length === sizes.nIn && partitions.heldOut.length === sizes.nHo && partitions.sealed.length === sizes.nSl, 'Partition identities or sizes invalid')
  requireValue(['C0','C1','C2','C3','C4','C5','C6','C7'].every(id => prereg.conditions.filter(c => c.id === id).length === 1), 'Missing or duplicate condition')
  for (const declared of prereg.conditions) {
    const config = declared.id === 'C6' ? createC6ConditionConfig('per-model-profile') : conditionConfig(declared.id as Exclude<ExperimentalConditionConfig['id'], 'C6'>)
    requireValue(config && declared.selfImprovingEnabled === config.selfImprovingEnabled && declared.dslCheckpointsEnabled === config.dslCheckpointsEnabled && declared.externalProposer === config.externalProposer && declared.manualEngineerReference === config.manualEngineerReference && JSON.stringify(declared.gateAblation) === JSON.stringify(config.gateAblation) && (declared.id === 'C6' ? declared.arms?.length === 2 && new Set(declared.arms.map(a => a.lineageScope)).size === 2 && declared.arms.some(a => a.lineageScope === 'shared-across-drivers') && declared.arms.some(a => a.lineageScope === 'per-model-profile') : declared.lineageScope === config.lineageScope), 'Declared condition differs from executable protocol')
  }
  const sessions = prereg.conditions.find(c => c.id === 'C7')?.operatorSessionsNamedNotExecuted
  requireValue(Array.isArray(sessions) && sessions.length >= 3 && sessions.every(validId) && new Set(sessions).size === sessions.length, 'Manual sessions missing')
  const runs: ExecutionRun[] = []
  const add = (condition: ExperimentalConditionConfig, model: ModelPin, seed?: string, operatorSession?: string) => {
    const discriminator = seed ?? operatorSession ?? 'baseline'
    const key = [condition.id, condition.lineageScope, model.family, discriminator].join('|')
    // C6 shared arm deliberately shares lineage between drivers, but never between seeds or arms.
    const profileKey = condition.id === 'C6' && condition.lineageScope === 'shared-across-drivers' ? [condition.id, condition.lineageScope, discriminator].join('|') : key
    const id = hash(key).slice(0, 24)
    const proposerSampling = seed ? { proposerSeed: seed, proposerTemperature: amendment.proposerTemperature } : {}
    runs.push({
      id,
      condition,
      model,
      ...(condition.externalProposer ? { externalProposer } : {}),
      ...proposerSampling,
      ...(operatorSession ? { operatorSession } : {}),
      profileNamespace: hash(profileKey),
      repetitions: campaign.repetitions,
      evaluationSeeds: amendment.evaluationSeeds,
      partitions,
      host: {
        enabled: condition.selfImprovingEnabled,
        maxRounds: campaign.maxRounds,
        tauPar: campaign.tauPar,
        candidateCount: campaign.candidateCount,
        rho: campaign.preregistrationManifest.rho,
        costBudget: campaign.costBudgetTokens,
        partitionSeed: campaign.preregistrationManifest.seed,
        repetitions: campaign.repetitions,
        gateAblation: condition.gateAblation,
        ...proposerSampling,
      },
    })
  }
  for (const model of [local, api]) {
    add(conditionConfig('C0'), model)
    for (const id of ['C1','C2','C3','C4','C5'] as const) for (const seed of prereg.proposerSeeds) add(conditionConfig(id), model, seed)
    for (const scope of ['shared-across-drivers','per-model-profile'] as const) for (const seed of prereg.proposerSeeds) add(createC6ConditionConfig(scope), model, seed)
  }
  for (const session of sessions ?? []) add(conditionConfig('C7'), local, undefined, session)
  return {
    version: 1,
    preregistrationSha256,
    amendmentSha256: hash(amendmentBytes),
    manifestDigest: campaign.preregistrationManifestDigest,
    runs,
  }
}
