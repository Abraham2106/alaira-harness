import type { ExecutionPlan, ExecutionRun } from './execution-plan.ts'

export interface TaskObservation { readonly partition: 'heldIn' | 'heldOut' | 'sealed'; readonly taskId: string; readonly repetition: number; readonly evaluationSeed: string; readonly passed: boolean }
export interface StudyReceipt {
  readonly kind: 'unverified-observations'
  readonly planAmendmentSha256: string
  readonly runId: string
  readonly profileNamespace: string
  readonly modelFingerprint: string
  readonly proposerSeed?: string
  readonly journalSha256: string
  readonly observations: readonly TaskObservation[]
  readonly totalTokens: number | null
}
const sha = /^[a-f0-9]{64}$/
const observationKey = (o: TaskObservation) => JSON.stringify([o.partition, o.taskId, o.repetition, o.evaluationSeed])
/** Structural admission only: the caller must authenticate the journal and task evidence independently. */
export function validateStudyReceipt(plan: ExecutionPlan, receipt: StudyReceipt): ExecutionRun {
  const run = plan.runs.find(r => r.id === receipt.runId)
  if (!run || receipt.kind !== 'unverified-observations' || receipt.planAmendmentSha256 !== plan.amendmentSha256 || receipt.profileNamespace !== run.profileNamespace || receipt.modelFingerprint !== run.model.fingerprint || receipt.proposerSeed !== run.proposerSeed || !sha.test(receipt.journalSha256)) throw new Error('Receipt identity mismatch')
  if (receipt.totalTokens !== null && (!Number.isSafeInteger(receipt.totalTokens) || receipt.totalTokens < 0)) throw new Error('Invalid total cost')
  const expected = new Set<string>()
  for (const partition of ['heldIn','heldOut','sealed'] as const) for (const taskId of run.partitions[partition]) for (let repetition = 1; repetition <= run.repetitions; repetition++) for (const evaluationSeed of run.evaluationSeeds) expected.add(observationKey({ partition, taskId, repetition, evaluationSeed, passed: false }))
  if (!Array.isArray(receipt.observations) || receipt.observations.length !== expected.size) throw new Error('Incomplete observations')
  for (const observation of receipt.observations) {
    const key = observationKey(observation)
    if (typeof observation.passed !== 'boolean' || !expected.delete(key)) throw new Error('Unexpected or duplicate observation')
  }
  return run
}
/** Pairs only exactly matching task, partition, repetition and evaluation-seed keys. */
export function pairStudyReceipts(
  plan: ExecutionPlan,
  baseline: StudyReceipt,
  treatment: StudyReceipt,
): readonly { key: string; baseline: boolean; treatment: boolean }[] {
  validateStudyReceipt(plan, baseline)
  validateStudyReceipt(plan, treatment)
  const reference = new Map(baseline.observations.map(o => [observationKey(o), o.passed]))
  return treatment.observations.map((o) => {
    const key = observationKey(o)
    const value = reference.get(key)
    if (value === undefined) throw new Error('Unpaired observation')
    return { key, baseline: value, treatment: o.passed }
  })
}
