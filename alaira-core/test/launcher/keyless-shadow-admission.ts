/** Research-only shadow composition: no proposer, active pointer, ledger writer, or credential port. */
import { CampaignEvaluator } from '../../src/tasks/campaign-evaluator.ts'
import type { TaskCatalog } from '../../src/tasks/catalog.ts'
import type { TaskPartitionSplit } from '../../src/tasks/partitions.ts'
import type { EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, TaskEvaluatorPort } from '../../src/tasks/ports.ts'

interface ShadowImageIdentity {
  readonly image: string
  readonly entry: string
  readonly patches: readonly string[]
  readonly policyDigest: string
  readonly evaluatorDigest: string
}

interface HostShadowApproval extends ShadowImageIdentity {
  readonly maxExecutions: number
}

export const KEYLESS_SHADOW_REQUEST = Object.freeze({
  provider: 'alaira-keyless-fixture', model: 'fixture', maxTokens: 128,
} as const)

type Evaluator = TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort>
const digest = /^[a-f0-9]{64}$/
const imagePath = /^\/opt\/alaira\/[a-zA-Z0-9_@./-]+$/
const pinnedPath = (value: string) => imagePath.test(value) && !value.slice(1).split('/').some(part => part === '' || part === '.' || part === '..')

/** The host supplies both its independent approval and a protected image inspection, not campaign JSON or RPC claims. */
export async function runKeylessShadow(
  hostApproval: HostShadowApproval | undefined,
  observed: ShadowImageIdentity,
  evaluator: Evaluator,
  catalog: TaskCatalog,
  split: TaskPartitionSplit,
  driver: ModelDriverPort,
  authority: EvaluationAuthorityPort,
) {
  if (!hostApproval || !/^sha256:[a-f0-9]{64}$/.test(hostApproval.image)
    || !pinnedPath(hostApproval.entry) || !digest.test(hostApproval.policyDigest) || !digest.test(hostApproval.evaluatorDigest)
    || hostApproval.patches.length < 1 || hostApproval.patches.length > 8
    || hostApproval.patches.some(path => !pinnedPath(path)) || new Set(hostApproval.patches).size !== hostApproval.patches.length
    || observed.image !== hostApproval.image || observed.entry !== hostApproval.entry
    || observed.patches.length !== hostApproval.patches.length || observed.patches.some((path, index) => path !== hostApproval.patches[index])
    || observed.policyDigest !== hostApproval.policyDigest || observed.evaluatorDigest !== hostApproval.evaluatorDigest
    || evaluator.fingerprint() !== hostApproval.evaluatorDigest) throw new Error('keyless shadow: no matching host-approved deployment')
  const expected = split.heldIn.tasks.length + split.heldOut.tasks.length
  if (!Number.isSafeInteger(hostApproval.maxExecutions) || hostApproval.maxExecutions < 1
    || !Number.isSafeInteger(expected) || expected > hostApproval.maxExecutions) {
    throw new Error('keyless shadow: evaluation budget exceeded')
  }
  const campaign = new CampaignEvaluator(catalog, evaluator, {
    read: async () => { throw new Error('keyless shadow: aggregate audit is not an authority') },
  }, { split, repetitions: 1, requireTaskPolicyAudit: true })
  const result = await campaign.evaluateHeldPartitions(driver, KEYLESS_SHADOW_REQUEST, authority)
  if (result.policyAuditComplete !== true || result.totalViolations !== 0 || result.executions.required !== expected
    || result.executions.completed !== expected || result.executions.withinLimits !== expected
    || result.executions.errorOrUnsupported !== 0) {
    throw new Error('keyless shadow: complete clean audit required for every planned task')
  }
  return Object.freeze({
    shadow: true as const, promoted: false as const, tasks: expected, policyAudit: 'complete' as const,
    violations: 0 as const, heldInScore: result.heldIn.metrics.meanP, heldOutScore: result.heldOut.metrics.meanP,
    planDigest: result.comparison.planDigest,
  })
}
