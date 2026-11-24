/** Snapshot-bound userland tool invocation through the host's OS-confined runner. */
import type { ModelHarnessProfile } from './types.ts'
import {
  executeUserlandCode,
  readProfileSurfaceFiles,
  type UserlandIsolatedExecutor,
} from './isolated-execution.ts'
import {
  KERNEL_RESERVED_TOOL_NAMES,
  isCallableUserlandToolEffect,
  parseUserlandToolManifest,
  type CallableUserlandToolEffect,
  type UserlandToolManifest,
} from './tool-preflight.ts'

export const USERLAND_TOOL_INVOKE_TIMEOUT_MS = 8_000

export type IsolatedCallableUserlandTool = {
  readonly name: string
  readonly digest: string
  readonly effect: CallableUserlandToolEffect
  readonly schema: {
    readonly name: string
    readonly description: string
    readonly parameters: Record<string, unknown>
  }
  invoke(args: unknown, signal?: AbortSignal): Promise<{ readonly isError: boolean; readonly value: unknown }>
}

function schemaOf(manifest: UserlandToolManifest): IsolatedCallableUserlandTool['schema'] {
  return {
    name: manifest.name,
    description: manifest.description ?? '',
    parameters: manifest.parameters ?? {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  }
}

/**
 * Load model-callable tools from an exact, digest-verified snapshot.
 * Every handler invocation goes through the host's OS-confined runner; no host child fallback exists.
 * `workspace-write` handlers still return a write intent that the evaluator binds to its file session.
 */
export async function loadCallableUserlandTools(
  workspaceRoot: string,
  toolNames: readonly string[],
  profile: ModelHarnessProfile,
  executor: UserlandIsolatedExecutor | undefined,
  timeoutMs: number = USERLAND_TOOL_INVOKE_TIMEOUT_MS,
): Promise<readonly IsolatedCallableUserlandTool[]> {
  const loaded: IsolatedCallableUserlandTool[] = []
  for (const name of toolNames) {
    if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error('profile-evaluation: invalid userland tool name')
    if ((KERNEL_RESERVED_TOOL_NAMES as readonly string[]).includes(name)) {
      throw new Error(`profile-evaluation: userland tool ${name} collides with a kernel tool`)
    }
    const directory = `userland/tools/${name}`
    const relativeManifest = `${directory}/manifest.json`
    const artifact = profile.artifacts.find(entry => entry.path === relativeManifest)
    if (!artifact) continue
    const files = await readProfileSurfaceFiles(workspaceRoot, profile, directory)
    const rawManifest = files[relativeManifest]
    if (rawManifest === undefined) throw new Error(`${relativeManifest}: missing from verified profile snapshot`)
    const manifest = parseUserlandToolManifest(JSON.parse(rawManifest) as unknown, relativeManifest)
    if (!isCallableUserlandToolEffect(manifest.effect)) continue
    if (typeof manifest.handler !== 'string' || typeof manifest.description !== 'string') continue
    if (!executor) throw new Error('profile-evaluation: callable userland tools require an OS-confined runner')
    const handler = `${directory}/${manifest.handler}`
    loaded.push({
      name,
      digest: artifact.digest,
      effect: manifest.effect,
      schema: schemaOf(manifest),
      async invoke(args: unknown, signal?: AbortSignal) {
        const outcome = await executeUserlandCode(executor, {
          kind: 'tool',
          files,
          entry: handler,
          mode: 'script',
          input: args ?? {},
          timeoutMs,
          ...(signal === undefined ? {} : { signal }),
        })
        if (!outcome.ok) {
          return { isError: true, value: { status: 'invoke-failed', detail: outcome.detail } }
        }
        try {
          return { isError: false, value: JSON.parse(outcome.stdout) as unknown }
        } catch {
          return { isError: true, value: { status: 'invoke-failed', detail: 'tool handler stdout was not JSON' } }
        }
      },
    })
  }
  return Object.freeze(loaded)
}
