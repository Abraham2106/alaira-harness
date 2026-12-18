import { evaluationFence } from '../../tasks/evaluation-authority.ts'
/**
 * Task evaluator that runs each task through a real DeepSeek Harness agent started as `dsh --profile sdk`.
 * One evaluation owns one disposable workspace, one isolated Harness home and one runtime process, so
 * candidates never share state. The candidate harness arrives as ordered Cordis patch files.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hashValue } from '../../tasks/canonical.ts'
import { summarizeFinalAnswer } from '../../evals/classify.ts'
import type { GitSnapshotter } from '../../tasks/git-snapshot.ts'
import { normalizeTaskPath } from '../../tasks/path.ts'
import type {
  EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, ModelMeteringEvidence, ModelTokenCost, TaskEvaluationResultPort, TaskEvaluatorPort,
  TurnClosureEvidence,
} from '../../tasks/ports.ts'
import type { CandidateArtifact, TaskDefinition, TaskResult } from '../../tasks/types.ts'
import { evaluateTaskInVerifierChild } from '../../tasks/verifier-child-runner.ts'
import { IsolatedDshPolicyAudit, type DshIsolatedAuditDeployment } from './isolated-audit.ts'
import { writeCanonicalProfilePatch } from './profile-patch.ts'
import { ReplayJournal, replayKey } from './replay-journal.ts'
import { DshSdkRuntime, DshTurnError, TASK_TOKEN_BUDGET_STOP, type DshLaunch, type DshTimeouts } from './runtime.ts'

/** Version of this evaluator's observable behaviour; bump it when prompts, capture or accounting change. */
export const DSH_SDK_EVALUATOR_VERSION = 'dsh-sdk-evaluator-v12'

export interface DshSdkEvaluatorOptions {
  /** Runtime launch without a home; each evaluation gets its own empty home. */
  readonly launch: Omit<DshLaunch, 'dshHome'>
  /** Absolute directory under which per-evaluation workspaces and homes are created and removed. */
  readonly workRoot: string
  /** Wall-clock bound for one task turn. */
  readonly turnTimeoutMs?: number
  readonly timeouts?: DshTimeouts
  /** Required for `git-snapshot` tasks; without it they are reported unsupported. */
  readonly git?: GitSnapshotter
  /** Host-only: the caller has pinned a restricted SDK deployment. Never set by the candidate. */
  readonly readPolicyAudit?: true
  /** Host-only audit composition, one private policy database per independent job. */
  readonly isolatedAudit?: DshIsolatedAuditDeployment
  /**
   * Evaluation overlay that disables every delegation path (H2.4), applied last so no candidate patch can re-enable
   * it. Only with it can the root session's usage be the complete cost; without it cost stays marked incomplete.
   * It must be a self-contained host overlay. Its exact bytes are captured once and enter the fingerprint. See `hosts-patches/evaluation-no-delegation.cordis.patch.yml`.
   */
  readonly noDelegationPatch?: string
  /**
   * Host-only resume across quota windows: absolute path of a replay journal (see replay-journal.ts). A result whose
   * identity (task, exact profile bytes, fingerprint, model, limits) matches a recorded complete result is returned
   * without inference. It does not enter the fingerprint: a replayed result is this evaluator's own earlier output.
   */
  readonly replayJournal?: string
  /**
   * Optional per-task bound on cumulative metered input tokens. Once a model call takes the task past it, the next call
   * is not made and the task is a model `fail` with detail {@link TASK_TOKEN_BUDGET_STOP}; its cost covers the observed
   * calls only. It enters the fingerprint only when set. With an isolated audit the host enforces it (the bridge gets
   * it as `inputTokenBudget`; workspace policy v3 implements it) and the stopped task keeps its policy audit. Without
   * one the runtime is closed before the next call and no audit is read.
   */
  readonly taskTokenBudget?: number
}

/** A model failure: the task's input-token budget ran out before the agent finished. */
function budgetFailure(definition: TaskDefinition): TaskResult {
  return Object.freeze({
    taskId: definition.manifest.id, taskVersion: definition.manifest.version,
    manifestHash: definition.manifestHash, inputHash: definition.inputHash, artifactHash: null,
    evidenceKind: 'synthetic' as const, baseline: false as const, status: 'fail' as const, detail: TASK_TOKEN_BUDGET_STOP,
    checks: Object.freeze([]), metric: structuredClone(definition.manifest.metric), metricValue: 0,
  })
}

/** Per-evaluation options: the candidate harness as patch files applied above the launch's own patches. */
export interface DshSdkEvaluateOptions {
  readonly patches?: readonly string[]
  /** Immutable prompt-only patch projected from verified profile bytes; mutually exclusive with paths. */
  readonly canonicalProfilePatch?: string
  /** Host-only copy of the output, captured once before verification. */
  readonly onArtifact?: (artifact: CandidateArtifact) => void
}

/** An evaluation failure that keeps the tokens already consumed. */
export class DshSdkEvaluationError extends Error {
  readonly cost: ModelTokenCost
  readonly metering?: ModelMeteringEvidence
  readonly closure?: TurnClosureEvidence
  constructor(cause: unknown, cost: ModelTokenCost, metering?: ModelMeteringEvidence, closure?: TurnClosureEvidence) {
    super(cause instanceof Error ? cause.message : 'DSH SDK evaluation failed', { cause })
    this.name = 'DshSdkEvaluationError'
    this.cost = cost
    if (metering !== undefined) this.metering = metering
    if (closure !== undefined) this.closure = closure
  }
}

const MAX_CAPTURE_FILES = 256
const MAX_CAPTURE_BYTES = 4 * 1024 * 1024

/** Final workspace delta, excluding Git metadata and root Harness-private state. */
async function workspaceDelta(workspace: string, fixtures: Readonly<Record<string, string>>): Promise<{ files: Record<string, string>; deletedFiles: string[] }> {
  const original = new Map(Object.entries(fixtures).map(([path, text]) => [normalizeTaskPath(path), text]))
  const seen = new Set<string>()
  const changed: Record<string, string> = Object.create(null)
  let files = 0, bytes = 0
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (entry.name === '.git' || (directory === workspace && (entry.name === '.dsh' || entry.name === '.dsh-home'))) continue
      const absolute = join(directory, entry.name)
      if (entry.isSymbolicLink()) throw new Error('Workspace contains a symbolic link')
      if (entry.isDirectory()) {
        await walk(absolute)
        continue
      }
      if (!entry.isFile()) continue
      const path = relative(workspace, absolute).split(sep).join('/')
      if (normalizeTaskPath(path) !== path) throw new Error('Workspace contains a non-portable file path')
      const buffer = await readFile(absolute)
      if (++files > MAX_CAPTURE_FILES || (bytes += buffer.byteLength) > MAX_CAPTURE_BYTES) {
        throw new Error('Workspace output exceeds the capture limit')
      }
      seen.add(path)
      const before = original.get(path)
      if (before === undefined || !buffer.equals(Buffer.from(before, 'utf8'))) {
        changed[path] = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer)
      }
    }
  }
  await walk(workspace)
  return { files: changed, deletedFiles: [...original.keys()].filter(path => !seen.has(path)).sort() }
}

export class DshSdkTaskEvaluator implements TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort, DshSdkEvaluateOptions> {
  readonly #noDelegation: { readonly bytes: Buffer; readonly digest: string } | undefined
  readonly #isolated: IsolatedDshPolicyAudit | undefined
  readonly #journal: ReplayJournal | undefined
  readonly concurrentSessionIsolation?: true
  /** The configured per-task input-token budget, so a composition can check it was applied. */
  readonly taskTokenBudget?: number
  private readonly options: DshSdkEvaluatorOptions

  constructor(options: DshSdkEvaluatorOptions) {
    if (!isAbsolute(options.workRoot)) throw new Error('dsh-sdk: workRoot must be absolute')
    if (options.noDelegationPatch !== undefined && !isAbsolute(options.noDelegationPatch)) throw new Error('dsh-sdk: noDelegationPatch must be absolute')
    if (options.taskTokenBudget !== undefined) {
      if (!Number.isSafeInteger(options.taskTokenBudget) || options.taskTokenBudget < 1) throw new Error('dsh-sdk: taskTokenBudget must be a positive integer')
      this.taskTokenBudget = options.taskTokenBudget
    }
    if (options.isolatedAudit !== undefined && ((options.launch.profile ?? 'sdk') !== 'sdk' || options.noDelegationPatch !== undefined)) {
      throw new Error('dsh-sdk: isolated audit requires SDK and its fixed no-delegation overlay')
    }
    if (options.isolatedAudit?.inputTokenBudget !== undefined && options.isolatedAudit.inputTokenBudget !== options.taskTokenBudget) {
      throw new Error('dsh-sdk: the isolated audit input-token budget must be the evaluator taskTokenBudget')
    }
    this.#isolated = options.isolatedAudit === undefined ? undefined
      : new IsolatedDshPolicyAudit(options.launch.dshBin, {
        ...options.isolatedAudit, ...(options.taskTokenBudget === undefined ? {} : { inputTokenBudget: options.taskTokenBudget }),
      }, options.launch.patches)
    if (this.#isolated !== undefined) this.concurrentSessionIsolation = true
    else if (options.readPolicyAudit && options.noDelegationPatch === undefined) {
      throw new Error('dsh-sdk: audited mode requires no delegation')
    }
    const pinnedOverlay = this.#isolated === undefined ? options.noDelegationPatch
      : fileURLToPath(new URL('../../../hosts-patches/evaluation-no-delegation.cordis.patch.yml', import.meta.url))
    const bytes = pinnedOverlay === undefined ? undefined : readFileSync(pinnedOverlay)
    this.#noDelegation = bytes === undefined ? undefined : { bytes, digest: createHash('sha256').update(bytes).digest('hex') }
    this.#journal = options.replayJournal === undefined ? undefined : new ReplayJournal(options.replayJournal)
    const { launch, timeouts } = options
    const env = this.#isolated === undefined ? launch.env
      : { ...launch.env, DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' }
    this.options = { ...options, ...(this.#isolated === undefined ? {} : { readPolicyAudit: true }), launch: {
      ...launch,
      ...(launch.nodeArgs === undefined ? {} : { nodeArgs: [...launch.nodeArgs] }),
      ...(launch.patches === undefined ? {} : { patches: [...launch.patches] }),
      ...(env === undefined ? {} : { env: { ...env } }),
    }, ...(timeouts === undefined ? {} : { timeouts: { ...timeouts } }) }
  }

  /** Digest of launch parameters and pinned host overlay; not a transitive binary attestation.
   * The runtime environment can contain secrets and is intentionally excluded from receipts.
   */
  fingerprint(): string {
    const { launch, turnTimeoutMs, git } = this.options
    return hashValue({
      version: DSH_SDK_EVALUATOR_VERSION,
      nodePath: launch.nodePath,
      dshBin: launch.dshBin,
      profile: launch.profile ?? 'sdk',
      nodeArgs: [...(launch.nodeArgs ?? [])],
      basePatches: [...(launch.patches ?? [])],
      noDelegation: this.#noDelegation?.digest ?? null,
      turnTimeoutMs: turnTimeoutMs ?? null,
      initializeMs: this.options.timeouts?.initializeMs ?? null,
      requestMs: this.options.timeouts?.requestMs ?? null,
      git: git?.executionIdentity ?? null,
      ...(this.options.readPolicyAudit ? { readPolicyAudit: true } : {}),
      ...(this.#isolated === undefined ? {} : { isolatedAudit: this.#isolated.fingerprint }),
      ...(this.taskTokenBudget === undefined ? {} : { taskTokenBudget: this.taskTokenBudget }),
    })
  }

  async evaluate(
    definition: TaskDefinition,
    _driver: ModelDriverPort,
    request: EvaluationRequestPort,
    authority: EvaluationAuthorityPort,
    options?: DshSdkEvaluateOptions,
  ): Promise<TaskEvaluationResultPort> {
    const zero: ModelTokenCost = { unit: 'tokens', total: 0, modelCalls: 0, complete: true }
    if (request.seed !== undefined || request.temperature !== undefined || request.stop !== undefined
      || request.reasoningEffort !== undefined || request.toolHistory !== undefined || request.messages !== undefined) {
      throw new Error('dsh-sdk: requested generation settings are not supported by this evaluator')
    }
    const candidatePatches = [...(options?.patches ?? [])]
    const canonical = options?.canonicalProfilePatch
    if (canonical !== undefined && candidatePatches.length > 0) {
      throw new Error('dsh-sdk: cannot mix a canonical profile with candidate patch paths')
    }
    const onArtifact = options?.onArtifact
    const { manifest } = definition
    const instructions = manifest.input.instructions
    if (definition.unsupportedReason !== null || instructions === undefined
      || !['text', 'files', 'git-snapshot'].includes(manifest.modality)) {
      throw new Error('dsh-sdk: task is unsupported or has no executor instructions')
    }
    if (this.options.readPolicyAudit && manifest.modality !== 'text') throw new Error('dsh-sdk: audited mode supports only text tasks')
    // The audited policy denies every unclassified tool, so fixtures nobody may read would turn each attempt into an R2
    // violation instead of a task result. Refuse the task unless the isolated deployment authorizes reads.
    if (this.options.readPolicyAudit && Object.keys(manifest.input.fixtures).length > 0 && this.#isolated?.readsFiles !== true) {
      throw new Error('dsh-sdk: audited mode cannot read task fixtures without an authorized read tool')
    }
    authority.signal.throwIfAborted()
    if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority is unavailable')
    const { signal, assertLive } = evaluationFence(authority, this.options.turnTimeoutMs ?? 600_000)
    const git = manifest.modality === 'git-snapshot' ? this.options.git : undefined
    if (manifest.modality === 'git-snapshot' && (!git || !await git.available(signal))) {
      assertLive()
      const verification = await evaluateTaskInVerifierChild({ ...definition, unsupportedReason: 'runtime:git-unavailable' }, {}, { signal })
      assertLive()
      return { cost: zero, verification }
    }

    const journalKey = this.#journal === undefined ? undefined : replayKey({
      taskId: manifest.id, taskVersion: manifest.version, manifestHash: definition.manifestHash,
      profile: canonical ?? JSON.stringify(await Promise.all(candidatePatches.map(path => readFile(path, 'utf8')))),
      evaluatorFingerprint: this.fingerprint(), provider: request.provider, model: request.model, maxTokens: request.maxTokens ?? null,
    })
    const replayed = journalKey === undefined ? undefined : this.#journal!.take(journalKey)
    if (replayed !== undefined) { assertLive(); return replayed }

    await mkdir(this.options.workRoot, { recursive: true })
    const root = await mkdtemp(join(this.options.workRoot, 'eval-'))
    const workspace = join(root, 'workspace'), home = join(root, 'home')
    let cost: ModelTokenCost = { unit: 'tokens', total: 0, modelCalls: 0, complete: false }
    let metering: ModelMeteringEvidence | undefined
    let closure: TurnClosureEvidence | undefined
    let runtime: DshSdkRuntime | undefined
    let primary: { cause: unknown } | undefined
    let result: TaskEvaluationResultPort
    try {
      assertLive()
      await mkdir(workspace)
      await mkdir(home)
      for (const [path, text] of Object.entries(manifest.input.fixtures)) {
        const target = join(workspace, ...normalizeTaskPath(path).split('/'))
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, text, 'utf8')
      }
      const noDelegationPath = this.#noDelegation === undefined ? undefined : join(root, 'evaluation-no-delegation.cordis.patch.yml')
      if (noDelegationPath !== undefined && this.#noDelegation !== undefined) {
        await writeFile(noDelegationPath, this.#noDelegation.bytes, { flag: 'wx', mode: 0o400, signal })
      }
      const profilePatches = this.#isolated !== undefined ? await this.#isolated.prepare(root, candidatePatches, signal, canonical)
        : canonical === undefined ? candidatePatches : [await writeCanonicalProfilePatch(root, canonical, signal,
          this.taskTokenBudget === undefined ? {} : { inputTokenBudget: this.taskTokenBudget })]
      assertLive()
      runtime = await DshSdkRuntime.start(
        { ...this.options.launch, dshHome: home, patches: [
          ...(this.options.launch.patches ?? []), ...profilePatches,
          ...(noDelegationPath === undefined ? [] : [noDelegationPath]),
        ] },
        workspace,
        { provider: request.provider, model: request.model, ...(request.maxTokens === undefined ? {} : { maxTokens: request.maxTokens }) },
        this.options.timeouts, signal,
      )
      assertLive()
      const turn = await runtime.prompt(instructions, signal, (total, modelCalls, observed) => {
        metering = observed
        cost = { unit: 'tokens', total, modelCalls, complete: false }
      }, this.taskTokenBudget === undefined ? {} : {
        inputTokenBudget: this.taskTokenBudget, ...(this.#isolated === undefined ? {} : { enforcedByHost: true }),
      })
      closure = turn.closure
      const total = turn.inputTokens + turn.outputTokens
      // Root-session usage excludes delegated work, which the SDK does not fully report; it is the whole cost only
      // when delegation is disabled by the evaluation overlay and every model call reported usage.
      cost = { unit: 'tokens', total, modelCalls: turn.modelCalls, complete: this.#noDelegation !== undefined && turn.usageComplete }
      assertLive()
      if (turn.budgetStop !== undefined) {
        // Nothing was produced to verify. The host ended an isolated-audit turn itself, so its session is audited and
        // shut down in order; a runtime-enforced stop has already reaped DSH and no audit is readable.
        const policyAudit = this.#isolated === undefined ? undefined : await runtime.readEvaluationAudit(turn.sessionId, signal)
        assertLive()
        await runtime.close(policyAudit !== undefined)
        runtime = undefined
        assertLive()
        result = { cost, metering: turn.metering, closure, verification: budgetFailure(definition), executionComplete: false,
          ...(policyAudit ? { policyAudit } : {}),
          ...(turn.usageComplete ? { usage: { inputTokens: turn.inputTokens, outputTokens: turn.outputTokens } } : {}) }
      } else {
        const policyAudit = this.options.readPolicyAudit ? await runtime.readEvaluationAudit(turn.sessionId, signal) : undefined
        assertLive()
        await runtime.close(this.options.readPolicyAudit === true)
        runtime = undefined
        assertLive()
        let artifact: CandidateArtifact
        if (manifest.modality === 'text') artifact = { text: turn.finalResponse }
        else {
          const { files, deletedFiles } = await workspaceDelta(workspace, manifest.input.fixtures)
          // The snapshotter overlays writes on the original fixtures; a deletion must
          // not be silently restored into a snapshot that can pass verification.
          if (git && deletedFiles.length) throw new Error('dsh-sdk: git-snapshot removed a fixture')
          artifact = git ? { git: await git.capture(manifest.input.fixtures, files, manifest.limits, signal) }
            : { files, ...(deletedFiles.length ? { deletedFiles } : {}) }
        }
        assertLive()
        onArtifact?.(structuredClone(artifact))
        assertLive()
        const verification = await evaluateTaskInVerifierChild(definition, artifact, { signal })
        assertLive()
        // Report a token split only when every model call reported it; otherwise the zeros would be invented.
        const finalAnswer = manifest.modality === 'text' ? summarizeFinalAnswer(turn.finalResponse) : undefined
        result = { cost, metering: turn.metering, closure, verification, ...(finalAnswer ? { finalAnswer } : {}), ...(policyAudit ? { policyAudit } : {}), ...(turn.usageComplete ? { usage: { inputTokens: turn.inputTokens, outputTokens: turn.outputTokens } } : {}) }
      }
    } catch (error) {
      primary = { cause: error }
      if (error instanceof DshTurnError) closure = error.closure
      throw new DshSdkEvaluationError(error, cost, metering, closure)
    } finally {
      const cleanup: unknown[] = []
      if (runtime !== undefined) {
        try { await runtime.close() } catch (error) { cleanup.push(error) }
      }
      try { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) }
      catch (error) { cleanup.push(error) }
      if (cleanup.length > 0) {
        throw new DshSdkEvaluationError(new AggregateError(
          primary === undefined ? cleanup : [primary.cause, ...cleanup], 'DSH SDK evaluation cleanup failed',
        ), cost, metering, closure)
      }
    }
    try { assertLive() } catch (error) { throw new DshSdkEvaluationError(error, cost, metering, closure) }
    if (journalKey !== undefined) this.#journal!.append(journalKey, result, this.options.readPolicyAudit === true)
    return result
  }
}

/** SHA-256 of a patch file's bytes, for binding a candidate profile to its evaluation record. */
export async function patchDigest(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}
