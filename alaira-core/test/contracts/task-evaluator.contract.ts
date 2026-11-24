/**
 * Shared contract for `TaskEvaluatorPort` (ADR-D5, docs/proyecto/03 §2). Every evaluator — in-core SDK evaluators and
 * host evaluators such as DSH's `ModelTaskEvaluator` — runs these clauses through a small harness that scripts the
 * runtime behind it.
 */
import { expect, it } from '../harness.ts'
import { isCostBearingError, type EvaluationAuthorityPort, type EvaluationRequestPort, type ModelDriverPort, type TaskEvaluatorPort } from '../../src/tasks/ports.ts'
import type { TaskDefinition } from '../../src/tasks/types.ts'

/** Runtime behaviours the harness must be able to script. */
export type EvaluatorScenario =
  | 'text-correct' | 'text-wrong' | 'unmetered'
  | 'files-written' | 'files-idle'
  | 'crash-after-spend'

export interface TaskEvaluatorHarness<D extends ModelDriverPort, R extends EvaluationRequestPort> {
  readonly textTask: TaskDefinition
  readonly fileTask: TaskDefinition
  readonly driver: D
  readonly request: R
  authority(): EvaluationAuthorityPort
  /** A fresh evaluator whose runtime behaves as `scenario`; `leftovers` lists workspace entries it left behind. */
  make(scenario: EvaluatorScenario): Promise<{ evaluator: TaskEvaluatorPort<D, R>, leftovers(): Promise<readonly string[]> }>
  /** Two evaluators with the same behaviour-relevant configuration, and one that differs. */
  fingerprintTriple(): Promise<readonly [TaskEvaluatorPort<D, R>, TaskEvaluatorPort<D, R>, TaskEvaluatorPort<D, R>]>
}

export function taskEvaluatorContract<D extends ModelDriverPort, R extends EvaluationRequestPort>(
  name: string, harness: TaskEvaluatorHarness<D, R>,
): void {
  const run = async (scenario: EvaluatorScenario, task: TaskDefinition) => {
    const { evaluator, leftovers } = await harness.make(scenario)
    const outcome = await evaluator.evaluate(task, harness.driver, harness.request, harness.authority())
      .then(result => ({ result }), (error: unknown) => ({ error }))
    return { ...outcome, leftovers: await leftovers() }
  }

  it(`TaskEvaluatorPort contract: ${name} passes only when its own verifier accepts the captured artifact`, async () => {
    const correct = await run('text-correct', harness.textTask)
    expect('result' in correct && correct.result.verification.status).toBe('pass')
    const wrong = await run('text-wrong', harness.textTask)
    expect('result' in wrong && wrong.result.verification.status).toBe('fail')
    const written = await run('files-written', harness.fileTask)
    expect('result' in written && written.result.verification.status).toBe('pass')
    const idle = await run('files-idle', harness.fileTask)
    expect('result' in idle && idle.result.verification.status).toBe('fail')
  })

  it(`TaskEvaluatorPort contract: ${name} never invents a token count`, async () => {
    const unmetered = await run('unmetered', harness.textTask)
    if (!('result' in unmetered)) throw new Error('unmetered run failed')
    expect(unmetered.result.cost.complete).toBe(false)
    expect(unmetered.result.usage).toBe(undefined)
    const metered = await run('text-correct', harness.textTask)
    if (!('result' in metered)) throw new Error('metered run failed')
    expect(Number.isSafeInteger(metered.result.cost.total) && metered.result.cost.total >= 0).toBe(true)
    if (metered.result.usage) {
      expect(metered.result.cost.total).toBe(metered.result.usage.inputTokens + metered.result.usage.outputTokens)
    }
  })

  it(`TaskEvaluatorPort contract: ${name} keeps the cost of a failure and cleans its workspace`, async () => {
    const crashed = await run('crash-after-spend', harness.textTask)
    if (!('error' in crashed)) throw new Error('crash scenario did not fail')
    expect(isCostBearingError(crashed.error)).toBe(true)
    expect(crashed.leftovers).toEqual([])
    const passed = await run('files-written', harness.fileTask)
    expect(passed.leftovers).toEqual([])
  })

  it(`TaskEvaluatorPort contract: ${name} fingerprint is stable and follows behaviour-relevant configuration`, async () => {
    const [first, same, different] = await harness.fingerprintTriple()
    expect(first.fingerprint()).toMatch(/^[a-f0-9]{64}$/)
    expect(first.fingerprint()).toBe(same.fingerprint())
    expect(first.fingerprint()).not.toBe(different.fingerprint())
  })
}
