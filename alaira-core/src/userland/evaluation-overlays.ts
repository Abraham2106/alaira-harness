/** Isolated evaluation overlays: prompts and skills reach the model; tools, guards and verifiers are consumed fail-closed. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ModelHarnessProfile } from './types.ts'
import { loadUserlandOverlays, type ToolPolicyClasses } from './loader.ts'
import { assertUserlandToolsPreflight } from './tool-preflight.ts'
import { loadCallableUserlandTools, type IsolatedCallableUserlandTool } from './tool-invoke.ts'
import {
  executeUserlandCode,
  readProfileSurfaceFiles,
  type UserlandIsolatedExecutor,
} from './isolated-execution.ts'
import {
  invokeUserlandGuard,
  UserlandGuardRejectedError,
  parseEvaluationGuardDecision,
  parseGuardManifest,
  type UserlandToolMutation,
  USERLAND_GUARD_TIMEOUT_MS,
} from './guards.ts'
import { runUserlandVerifierSubagent, type VerifierOpinion } from './verifier-subagent.ts'

/** Userland prefixes the isolated evaluator may consume. */
export const EVALUATION_SURFACE_PREFIXES = Object.freeze({
  prompt: 'userland/prompts/',
  skill: 'userland/skills/',
  tool: 'userland/tools/',
  guard: 'userland/guards/',
  verifier: 'userland/verifiers/',
} as const)

export type EvaluationOverlaySurface = keyof typeof EVALUATION_SURFACE_PREFIXES

/** Guard or verifier denied an isolated evaluation without touching partition payloads. */
export class UserlandVerifierDisputedError extends Error {
  readonly code = 'userland-verifier-disputed' as const

  constructor(message: string) {
    super(message)
    this.name = 'UserlandVerifierDisputedError'
  }
}

export type IsolatedEvaluationOverlay = {
  /** Prompt and skill text joined for the evaluation system message. */
  readonly systemText: string
  /** Surfaces present on this snapshot. */
  readonly surfaces: readonly EvaluationOverlaySurface[]
  /** Digests of loaded skill manifests. */
  readonly skillDigests: readonly string[]
  /** Tool directory names that passed preflight. */
  readonly toolNames: readonly string[]
  /** Preflighted snapshot tools the model may call (read-only or session-bound workspace-write). */
  readonly callableTools: readonly IsolatedCallableUserlandTool[]
  /** Guard directory names bound to this snapshot. */
  readonly guardNames: readonly string[]
  /** Verifier directory names bound to this snapshot. */
  readonly verifierNames: readonly string[]
  /** Drop overlay registrations. */
  readonly dispose: () => void
  /** Run declared pre-step guards on overlay identity only. */
  assertPreStep(): Promise<void>
  /**
   * Ask declared verifiers for an auxiliary opinion.
   * @param profileDigest Evaluated snapshot digest; never a partition payload.
   */
  consultVerifiers(profileDigest: string): Promise<readonly VerifierOpinion[]>
}

export type OpenIsolatedEvaluationOverlaysInput = {
  readonly workspaceRoot: string
  readonly profile: ModelHarnessProfile
  readonly policyClasses: ToolPolicyClasses
  readonly toolPreflightTimeoutMs?: number
  /** Host-owned OS-confined execution capability for every candidate code surface. */
  readonly executor?: UserlandIsolatedExecutor
  /** Require explicit framed guard decisions on Linux; omitted preserves existing guard semantics. */
  readonly strictLinuxGuards?: boolean
  readonly signal?: AbortSignal
}

/**
 * Classify a userland artifact path for isolated evaluation.
 * @param path Relative posix artifact path.
 * @returns Surface name, or null when the executor must fail closed.
 */
export function evaluationSurfaceOf(path: string): EvaluationOverlaySurface | null {
  for (const [surface, prefix] of Object.entries(EVALUATION_SURFACE_PREFIXES) as [EvaluationOverlaySurface, string][]) {
    if (path.startsWith(prefix)) return surface
  }
  return null
}

function componentName(path: string, prefix: string, label: string): string {
  const rest = path.slice(prefix.length)
  const name = rest.split('/')[0]
  if (!name || rest === name) throw new Error(`profile-evaluation: invalid ${label} overlay path ${path}`)
  return name
}

function unique(names: readonly string[]): string[] {
  return [...new Set(names)].sort()
}

/**
 * Load digest-bound overlays for one isolated snapshot.
 * Skills join the system text. All executable surfaces run through the host's OS-confined runner.
 * process/network/admin tools stay off the model list. Verifiers have no mark authority.
 * @param input Snapshot root, profile and host tool policy.
 */
export async function openIsolatedEvaluationOverlays(
  input: OpenIsolatedEvaluationOverlaysInput,
): Promise<IsolatedEvaluationOverlay> {
  if (input.strictLinuxGuards && process.platform !== 'linux') {
    throw new Error('profile-evaluation: strict guard protocol requires Linux')
  }
  const surfaces = new Set<EvaluationOverlaySurface>()
  const skillDirs = new Set<string>()
  const toolNames: string[] = []
  const guardNames: string[] = []
  const verifierNames: string[] = []
  for (const artifact of input.profile.artifacts) {
    const surface = evaluationSurfaceOf(artifact.path)
    if (surface === null) throw new Error(`profile-evaluation: executor does not load surface ${artifact.path}`)
    surfaces.add(surface)
    if (surface === 'skill') skillDirs.add(componentName(artifact.path, EVALUATION_SURFACE_PREFIXES.skill, 'skill'))
    if (surface === 'tool' && artifact.path.endsWith('/manifest.json')) {
      toolNames.push(componentName(artifact.path, EVALUATION_SURFACE_PREFIXES.tool, 'tool'))
    }
    if (surface === 'guard' && artifact.path.endsWith('/guard.json')) {
      guardNames.push(componentName(artifact.path, EVALUATION_SURFACE_PREFIXES.guard, 'guard'))
    }
    if (surface === 'verifier' && artifact.path.endsWith('/verifier.json')) {
      verifierNames.push(componentName(artifact.path, EVALUATION_SURFACE_PREFIXES.verifier, 'verifier'))
    }
  }

  if (surfaces.has('tool') && toolNames.length === 0) {
    throw new Error('profile-evaluation: invalid tool overlay path')
  }
  if (surfaces.has('guard') && guardNames.length === 0) {
    throw new Error('profile-evaluation: invalid guard overlay path')
  }
  if (surfaces.has('verifier') && verifierNames.length === 0) {
    throw new Error('profile-evaluation: invalid verifier overlay path')
  }
  if ((guardNames.length > 0 || verifierNames.length > 0) && !input.executor) {
    throw new Error('profile-evaluation: executable userland surfaces require an OS-confined runner')
  }
  const tools = unique(toolNames)
  if (tools.length > 0) {
    await assertUserlandToolsPreflight(input.workspaceRoot, {
      tools,
      profile: input.profile,
      ...(input.executor === undefined ? {} : { executor: input.executor }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      timeoutMs: input.toolPreflightTimeoutMs ?? 30_000,
    })
  }
  const callableTools = tools.length === 0
    ? []
    : await loadCallableUserlandTools(
      input.workspaceRoot,
      tools,
      input.profile,
      input.executor,
      input.toolPreflightTimeoutMs ?? 8_000,
    )
  const policyClasses = {
    ...input.policyClasses,
    ...Object.fromEntries(callableTools.map(tool => [tool.name, tool.effect])),
  }
  const overlays = await loadUserlandOverlays({}, input.profile, input.workspaceRoot, policyClasses)
  const texts: string[] = []
  for (const artifact of input.profile.artifacts) {
    if (!artifact.path.startsWith(EVALUATION_SURFACE_PREFIXES.prompt)) continue
    texts.push(await readFile(join(input.workspaceRoot, ...artifact.path.split('/')), 'utf8'))
  }
  for (const skill of overlays.skills) {
    const directory = componentName(skill.path, EVALUATION_SURFACE_PREFIXES.skill, 'skill')
    texts.push(`Skill overlay ${skill.name}: ${skill.description}`)
    for (const artifact of input.profile.artifacts) {
      if (!artifact.path.startsWith(`${EVALUATION_SURFACE_PREFIXES.skill}${directory}/`)) continue
      if (artifact.path.endsWith('/skill.json')) continue
      if (!artifact.path.endsWith('.md') && !artifact.path.endsWith('.txt')) continue
      texts.push(await readFile(join(input.workspaceRoot, ...artifact.path.split('/')), 'utf8'))
    }
  }
  for (const directory of skillDirs) {
    const declared = overlays.skills.some(skill => skill.path.startsWith(`${EVALUATION_SURFACE_PREFIXES.skill}${directory}/`))
    if (!declared) throw new Error(`profile-evaluation: invalid skill overlay path userland/skills/${directory}`)
  }

  const overlay: IsolatedEvaluationOverlay = {
    systemText: texts.join('\n\n'),
    surfaces: [...surfaces].sort(),
    skillDigests: overlays.skills.map(skill => skill.digest),
    toolNames: tools,
    callableTools,
    guardNames: unique(guardNames),
    verifierNames: unique(verifierNames),
    dispose: () => { overlays.dispose() },
    async assertPreStep() {
      for (const name of overlay.guardNames) {
        const directory = `userland/guards/${name}`
        const manifestPath = `userland/guards/${name}/guard.json`
        const files = await readProfileSurfaceFiles(input.workspaceRoot, input.profile, directory)
        const manifestText = files[manifestPath]
        if (manifestText === undefined) throw new Error(`${manifestPath}: not included in verified profile`)
        const manifest = input.strictLinuxGuards
          ? parseGuardManifest(JSON.parse(manifestText), manifestPath)
          : JSON.parse(manifestText) as { readonly name?: string; readonly handler?: string; readonly hook?: string }
        if (manifest.name !== name || typeof manifest.handler !== 'string') {
          throw new Error(`${manifestPath}: invalid guard overlay`)
        }
        if (manifest.hook !== 'agent/pre-step') {
          throw new Error(`${manifestPath}: isolated evaluation only consumes agent/pre-step guards`)
        }
        const entry = `${directory}/${manifest.handler}`
        const decision = await invokeUserlandGuard(async (signal) => {
          const result = await executeUserlandCode(input.executor, {
            kind: 'guard',
            files,
            entry,
            mode: 'module',
            exportName: 'runGuard',
            ...(input.strictLinuxGuards ? { resultProtocol: 'guard-strict-v1' as const } : {}),
            input: {
              profileDigest: input.profile.digest,
              surfaces: overlay.surfaces,
              skillDigests: overlay.skillDigests,
            },
            timeoutMs: USERLAND_GUARD_TIMEOUT_MS,
            signal,
          })
          if (!result.ok) throw new UserlandGuardRejectedError(result.detail)
          return input.strictLinuxGuards
            ? parseEvaluationGuardDecision(result.value)
            : result.value as UserlandToolMutation | undefined
        }, USERLAND_GUARD_TIMEOUT_MS, input.signal)
        if (decision?.kind === 'deny') {
          throw new UserlandGuardRejectedError(decision.reason)
        }
      }
    },
    async consultVerifiers(profileDigest: string) {
      const opinions: VerifierOpinion[] = []
      for (const name of overlay.verifierNames) {
        const executor = input.executor
        if (!executor) throw new Error('profile-evaluation: verifiers require an isolated executor')
        const opinion = await runUserlandVerifierSubagent({
          workspaceRoot: input.workspaceRoot,
          verifierName: name,
          projectedContext: { profileDigest, surfaces: overlay.surfaces },
          profile: input.profile,
          executor,
          ...(input.signal === undefined ? {} : { signal: input.signal }),
        })
        if (opinion.stance === 'disputes') {
          throw new UserlandVerifierDisputedError(`userland verifier ${name} disputed the isolated evaluation`)
        }
        opinions.push(opinion)
      }
      return opinions
    },
  }
  return overlay
}
