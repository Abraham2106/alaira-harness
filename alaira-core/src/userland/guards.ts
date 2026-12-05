import { readFile, readdir, stat } from 'node:fs/promises'
import { join } from 'node:path'

/** Only hooks userland guards may register; kernel ToolPolicy remains authoritative. */
export const USERLAND_GUARD_HOOKS = ['agent/pre-step', 'tools/post-execute', 'agent/turn-stopping'] as const

export type UserlandGuardHook = (typeof USERLAND_GUARD_HOOKS)[number]

export const USERLAND_GUARD_TIMEOUT_MS = 8_000

export type UserlandGuardManifest = {
  readonly version: 1
  readonly name: string
  readonly hook: UserlandGuardHook
  /** Relative module path under the guard directory exporting `runGuard(payload)`. */
  readonly handler: string
}

export type KernelToolDecision =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly reason: string }
  | { readonly kind: 'ask'; readonly reason?: string }

export type UserlandToolMutation =
  | { readonly kind: 'allow' }
  | { readonly kind: 'deny'; readonly reason: string }

export class UserlandGuardRejectedError extends Error {
  readonly code = 'userland-guard-rejected' as const

  constructor(message: string) {
    super(message)
    this.name = 'UserlandGuardRejectedError'
  }
}

/**
 * Require an explicit decision at the isolated evaluation process boundary.
 * @param raw JSON decoded from exactly one complete result record.
 * @returns A validated allow or deny decision, never abstention.
 */
export function parseEvaluationGuardDecision(raw: unknown): UserlandToolMutation {
  if (raw !== null && typeof raw === 'object' && 'kind' in raw) {
    if (raw.kind === 'allow' && Object.keys(raw).length === 1) return { kind: 'allow' }
    if (raw.kind === 'deny' && Object.keys(raw).length === 2
      && 'reason' in raw && typeof raw.reason === 'string' && raw.reason.trim().length > 0) {
      return { kind: 'deny', reason: raw.reason }
    }
  }
  throw new UserlandGuardRejectedError('isolated guard returned an invalid decision')
}

/**
 * Validate a serialized version-one guard declaration.
 * @param raw Untrusted manifest JSON.
 * @param manifestPath Relative manifest path for diagnostics.
 * @returns The validated guard manifest.
 */
export function parseGuardManifest(raw: unknown, manifestPath: string): UserlandGuardManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${manifestPath}: expected guard object`)
  const record = raw as Record<string, unknown>
  if (record.version !== 1) throw new Error(`${manifestPath}: unsupported guard version`)
  if (typeof record.name !== 'string' || record.name.length < 1) throw new Error(`${manifestPath}: missing guard name`)
  if (typeof record.handler !== 'string' || record.handler.length < 1) throw new Error(`${manifestPath}: missing handler`)
  if (typeof record.hook !== 'string' || !USERLAND_GUARD_HOOKS.includes(record.hook as UserlandGuardHook)) {
    throw new Error(`${manifestPath}: hook must be one of ${USERLAND_GUARD_HOOKS.join(', ')}`)
  }
  return {
    version: 1,
    name: record.name,
    hook: record.hook as UserlandGuardHook,
    handler: record.handler,
  }
}

/**
 * Kernel ToolPolicy is final: userland cannot upgrade a kernel denial or ask into allow.
 */
export function mergeKernelAndUserlandToolDecision(
  kernel: KernelToolDecision,
  userland?: UserlandToolMutation,
): KernelToolDecision {
  if (kernel.kind !== 'allow') return kernel
  if (userland?.kind === 'deny') return userland
  return kernel
}

/** Invoke a userland guard handler with a deadline and wait for aborted sandbox cleanup. */
export async function invokeUserlandGuard<T>(
  handler: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number = USERLAND_GUARD_TIMEOUT_MS,
  parentSignal?: AbortSignal,
): Promise<T> {
  let timedOut = false
  const controller = new AbortController()
  const abortFromParent = () => controller.abort(parentSignal?.reason)
  if (parentSignal?.aborted) abortFromParent()
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort(new UserlandGuardRejectedError(`userland guard exceeded ${timeoutMs}ms`))
  }, timeoutMs)
  try {
    const result = await handler(controller.signal)
    if (timedOut) throw new UserlandGuardRejectedError(`userland guard exceeded ${timeoutMs}ms`)
    if (parentSignal?.aborted) throw new UserlandGuardRejectedError('userland guard was cancelled')
    return result
  } catch (error) {
    if (timedOut) throw new UserlandGuardRejectedError(`userland guard exceeded ${timeoutMs}ms`)
    if (parentSignal?.aborted) throw new UserlandGuardRejectedError('userland guard was cancelled')
    throw error
  } finally {
    if (timer) clearTimeout(timer)
    parentSignal?.removeEventListener('abort', abortFromParent)
  }
}

export type LoadedUserlandGuard = UserlandGuardManifest & { readonly directory: string }

export async function loadUserlandGuards(workspaceRoot: string): Promise<readonly LoadedUserlandGuard[]> {
  const guardsRoot = join(workspaceRoot, 'userland', 'guards')
  let entries: string[]
  try {
    entries = await readdir(guardsRoot)
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return []
    throw error
  }
  const loaded: LoadedUserlandGuard[] = []
  for (const entry of entries) {
    const directory = join(guardsRoot, entry)
    if (!(await stat(directory)).isDirectory()) continue
    const manifestPath = `userland/guards/${entry}/guard.json`
    const manifest = parseGuardManifest(
      JSON.parse(await readFile(join(directory, 'guard.json'), 'utf8')) as unknown,
      manifestPath,
    )
    if (manifest.name !== entry) throw new Error(`${manifestPath}: name does not match directory`)
    loaded.push({ ...manifest, directory })
  }
  return loaded.sort((left, right) => left.name.localeCompare(right.name))
}

export type UserlandGuardCordisHost = {
  on(
    event: 'agent/pre-step' | 'agent/turn-stopping',
    listener: (payload: unknown, next: () => Promise<unknown>) => Promise<unknown>,
  ): void
  on(event: 'tools/post-execute', listener: (payload: unknown, result: unknown, next: () => Promise<unknown>) => Promise<unknown>): void
}

/**
 * Register parsed userland guards on a Cordis-like host. Hooks run with a fixed timeout.
 * Post-execute handlers may only tighten decisions; they never override kernel denials.
 */
export function mountUserlandGuards(
  host: UserlandGuardCordisHost,
  workspaceRoot: string,
  handlers: Readonly<Record<string, (payload: unknown) => Promise<UserlandToolMutation | void>>>,
): void {
  void loadUserlandGuards(workspaceRoot).then((guards) => {
    for (const guard of guards) {
      const run = handlers[guard.name]
      if (!run) continue
      if (guard.hook === 'tools/post-execute') {
        host.on('tools/post-execute', async (_payload, _result, next) => {
          await invokeUserlandGuard(() => run(_payload))
          return next()
        })
      } else if (guard.hook === 'agent/pre-step') {
        host.on('agent/pre-step', async (payload, next) => {
          await invokeUserlandGuard(() => run(payload))
          return next()
        })
      } else {
        host.on('agent/turn-stopping', async (payload, next) => {
          await invokeUserlandGuard(() => run(payload))
          return next()
        })
      }
    }
  })
}
