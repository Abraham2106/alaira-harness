/**
 * Task evaluator that runs each task through a real DeepSeek Harness agent started as `dsh --profile sdk`.
 * One evaluation owns one disposable workspace, one isolated Harness home and one runtime process, so
 * candidates never share state. The candidate harness arrives as ordered Cordis patch files.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { hashValue } from '../../tasks/canonical.ts'
import type { GitSnapshotter } from '../../tasks/git-snapshot.ts'
import { normalizeTaskPath } from '../../tasks/path.ts'
import type {
  EvaluationAuthorityPort, EvaluationRequestPort, ModelDriverPort, ModelMeteringEvidence, ModelTokenCost, TaskEvaluationResultPort, TaskEvaluatorPort,
} from '../../tasks/ports.ts'
import type { CandidateArtifact, TaskDefinition } from '../../tasks/types.ts'
import { evaluateTaskInVerifierChild } from '../../tasks/verifier-child-runner.ts'
import { DshSdkRuntime, type DshLaunch, type DshTimeouts } from './runtime.ts'

/** Version of this evaluator's observable behaviour; bump it when prompts, capture or accounting change. */
export const DSH_SDK_EVALUATOR_VERSION = 'dsh-sdk-evaluator-v6'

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
  /**
   * Evaluation overlay that disables every delegation path (H2.4), applied last so no candidate patch can re-enable
   * it. Only with it can the root session's usage be the complete cost; without it cost stays marked incomplete.
   * Its content digest enters the fingerprint. See `hosts-patches/evaluation-no-delegation.cordis.patch.yml`.
   */
  readonly noDelegationPatch?: string
}

/** Per-evaluation options: the candidate harness as patch files applied above the launch's own patches. */
export interface DshSdkEvaluateOptions {
  readonly patches?: readonly string[]
  /** Host-only copy of the output, captured once before verification. */
  readonly onArtifact?: (artifact: CandidateArtifact) => void
}

/** An evaluation failure that keeps the tokens already consumed. */
export class DshSdkEvaluationError extends Error {
  readonly cost: ModelTokenCost
  readonly metering?: ModelMeteringEvidence
  constructor(cause: unknown, cost: ModelTokenCost, metering?: ModelMeteringEvidence) {
    super(cause instanceof Error ? cause.message : 'DSH SDK evaluation failed', { cause })
    this.name = 'DshSdkEvaluationError'
    this.cost = cost
    if (metering !== undefined) this.metering = metering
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
  private readonly noDelegationDigest: string | undefined

  constructor(private readonly options: DshSdkEvaluatorOptions) {
    if (!isAbsolute(options.workRoot)) throw new Error('dsh-sdk: workRoot must be absolute')
    if (options.noDelegationPatch !== undefined && !isAbsolute(options.noDelegationPatch)) throw new Error('dsh-sdk: noDelegationPatch must be absolute')
    if (options.readPolicyAudit && options.noDelegationPatch === undefined) throw new Error('dsh-sdk: audited mode requires no delegation')
    this.noDelegationDigest = options.noDelegationPatch === undefined ? undefined
      : createHash('sha256').update(readFileSync(options.noDelegationPatch)).digest('hex')
  }

  /** Digest of everything that defines how this evaluator behaves, excluding the candidate patches. */
  fingerprint(): string {
    const { launch, turnTimeoutMs, git } = this.options
    return hashValue({
      version: DSH_SDK_EVALUATOR_VERSION,
      dshBin: launch.dshBin,
      profile: launch.profile ?? 'sdk',
      nodeArgs: [...(launch.nodeArgs ?? [])],
      basePatches: [...(launch.patches ?? [])],
      noDelegation: this.noDelegationDigest ?? null,
      turnTimeoutMs: turnTimeoutMs ?? null,
      git: git?.executionIdentity ?? null,
      ...(this.options.readPolicyAudit ? { readPolicyAudit: true } : {}),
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
    const { manifest } = definition
    const instructions = manifest.input.instructions
    if (definition.unsupportedReason !== null || instructions === undefined
      || !['text', 'files', 'git-snapshot'].includes(manifest.modality)) {
      throw new Error('dsh-sdk: task is unsupported or has no executor instructions')
    }
    if (this.options.readPolicyAudit && manifest.modality !== 'text') throw new Error('dsh-sdk: audited mode supports only text tasks')
    authority.signal.throwIfAborted()
    if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority is unavailable')
    const git = manifest.modality === 'git-snapshot' ? this.options.git : undefined
    if (manifest.modality === 'git-snapshot' && (!git || !await git.available(authority.signal))) {
      return { cost: zero, verification: await evaluateTaskInVerifierChild({ ...definition, unsupportedReason: 'runtime:git-unavailable' }, {}) }
    }

    await mkdir(this.options.workRoot, { recursive: true })
    const root = await mkdtemp(join(this.options.workRoot, 'eval-'))
    const workspace = join(root, 'workspace'), home = join(root, 'home')
    let cost: ModelTokenCost = { unit: 'tokens', total: 0, modelCalls: 0, complete: false }
    let metering: ModelMeteringEvidence | undefined
    let runtime: DshSdkRuntime | undefined
    const timeout = AbortSignal.timeout(this.options.turnTimeoutMs ?? 600_000)
    const signal = AbortSignal.any([authority.signal, timeout])
    try {
      await mkdir(workspace)
      await mkdir(home)
      for (const [path, text] of Object.entries(manifest.input.fixtures)) {
        const target = join(workspace, ...normalizeTaskPath(path).split('/'))
        await mkdir(dirname(target), { recursive: true })
        await writeFile(target, text, 'utf8')
      }
      runtime = await DshSdkRuntime.start(
        { ...this.options.launch, dshHome: home, patches: [
          ...(this.options.launch.patches ?? []), ...(options?.patches ?? []),
          ...(this.options.noDelegationPatch === undefined ? [] : [this.options.noDelegationPatch]),
        ] },
        workspace,
        { provider: request.provider, model: request.model, ...(request.maxTokens === undefined ? {} : { maxTokens: request.maxTokens }) },
        this.options.timeouts,
      )
      const turn = await runtime.prompt(instructions, signal, (total, modelCalls, observed) => {
        metering = observed
        cost = { unit: 'tokens', total, modelCalls, complete: false }
      })
      const total = turn.inputTokens + turn.outputTokens
      // Root-session usage excludes delegated work, which the SDK does not fully report; it is the whole cost only
      // when delegation is disabled by the evaluation overlay and every model call reported usage.
      cost = { unit: 'tokens', total, modelCalls: turn.modelCalls, complete: this.options.noDelegationPatch !== undefined && turn.usageComplete }
      if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority was revoked')
      const policyAudit = this.options.readPolicyAudit ? await runtime.readEvaluationAudit(turn.sessionId, signal) : undefined
      if (!authority.alive()) throw new Error('dsh-sdk: evaluation authority was revoked')
      await runtime.close()
      runtime = undefined
      let artifact: CandidateArtifact
      if (manifest.modality === 'text') artifact = { text: turn.finalResponse }
      else {
        const { files, deletedFiles } = await workspaceDelta(workspace, manifest.input.fixtures)
        // The snapshotter overlays writes on the original fixtures; a deletion must
        // not be silently restored into a snapshot that can pass verification.
        if (git && deletedFiles.length) throw new Error('dsh-sdk: git-snapshot removed a fixture')
        artifact = git ? { git: await git.capture(manifest.input.fixtures, files, manifest.limits, authority.signal) }
          : { files, ...(deletedFiles.length ? { deletedFiles } : {}) }
      }
      options?.onArtifact?.(structuredClone(artifact))
      const verification = await evaluateTaskInVerifierChild(definition, artifact)
      // Report a token split only when every model call reported it; otherwise the zeros would be invented.
      return { cost, metering: turn.metering, verification, ...(policyAudit ? { policyAudit } : {}), ...(turn.usageComplete ? { usage: { inputTokens: turn.inputTokens, outputTokens: turn.outputTokens } } : {}) }
    } catch (error) {
      throw new DshSdkEvaluationError(error, cost, metering)
    } finally {
      await runtime?.close().catch(() => undefined)
      await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    }
  }
}

/** SHA-256 of a patch file's bytes, for binding a candidate profile to its evaluation record. */
export async function patchDigest(path: string): Promise<string> {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}
