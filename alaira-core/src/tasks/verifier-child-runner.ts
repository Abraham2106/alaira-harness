/** Spawns an isolated Node child that runs `evaluateTask`; the parent never executes verifiers. */
import { fork, type ChildProcess } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { deepFreeze } from '../util.ts'
import type { TaskDefinition, TaskResult, TaskStatus } from './types.ts'

const STATUSES = new Set<TaskStatus>(['pass', 'fail', 'error', 'unsupported'])
const SENSITIVE_ENV = /token|key|secret|password/i
const DOCKER_ENV = /^(DOCKER_|ALAIRA_EVAL_DOCKER|ALAIRA_EVAL_IMAGE)/
const LOADER_ENV = /^(?:NODE_OPTIONS|NODE_PATH|NODE_V8_COVERAGE|NODE_COMPILE_CACHE(?:_PORTABLE)?|LD_PRELOAD|DYLD_INSERT_LIBRARIES)$/i

export interface VerifierChildRunnerOptions {
  readonly childModule?: string
  readonly timeoutMs?: number
  /** Trusted host clock; defaults to the monotonic clock. */
  readonly monotonicNow?: () => number
  /** When supplied, cancellation stops this owned child and waits for its close; absent uses only the deadline. */
  readonly signal?: AbortSignal
}

const defaultChildModule = fileURLToPath(new URL(
  new URL(import.meta.url).pathname.endsWith('.ts') ? './verifier-child.ts' : './verifier-child.js', import.meta.url,
))

/** TypeScript children run on Node's own type transform; compiled children need no flags. */
function childExecArgv(modulePath: string): string[] {
  return modulePath.endsWith('.ts') ? ['--experimental-transform-types', '--no-warnings'] : []
}

/** Environment safe for the verifier child: no secret-like names or Docker socket configuration. */
export function buildVerifierChildEnv(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const env: Record<string, string> = {}
  for (const [name, value] of Object.entries(source)) {
    if (value === undefined || SENSITIVE_ENV.test(name) || DOCKER_ENV.test(name) || LOADER_ENV.test(name)) continue
    env[name] = value
  }
  return env
}

function childFailure(definition: TaskDefinition, detail: string): TaskResult {
  return deepFreeze({
    taskId: definition.manifest.id,
    taskVersion: definition.manifest.version,
    manifestHash: definition.manifestHash,
    inputHash: definition.inputHash,
    artifactHash: null,
    evidenceKind: 'synthetic' as const,
    baseline: false as const,
    status: 'error' as const,
    detail,
    checks: Object.freeze([]),
    metric: structuredClone(definition.manifest.metric),
    metricValue: null,
  })
}

function parseResult(definition: TaskDefinition, value: unknown): TaskResult | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const candidate = value as Partial<TaskResult>
  if (candidate.taskId !== definition.manifest.id || candidate.taskVersion !== definition.manifest.version) return null
  if (candidate.manifestHash !== definition.manifestHash || candidate.inputHash !== definition.inputHash) return null
  if (candidate.evidenceKind !== 'synthetic' || candidate.baseline !== false) return null
  if (candidate.status === undefined || !STATUSES.has(candidate.status)) return null
  if (!Array.isArray(candidate.checks)) return null
  return candidate as TaskResult
}

function killChild(child: ChildProcess): NodeJS.Timeout | undefined {
  if (child.exitCode !== null || child.signalCode !== null) return
  child.kill()
  const escalation = setTimeout(() => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
  }, 2000)
  escalation.unref()
  return escalation
}

/**
 * Run deterministic verification in a child Node process.
 * Non-zero exit, timeout, cancellation, IPC failure or malformed payload fails closed with `error`.
 * A result is valid only after successful native close; failed cleanup remains awaited.
 */
export function evaluateTaskInVerifierChild(
  definition: TaskDefinition,
  artifact: unknown,
  options: VerifierChildRunnerOptions = {},
): Promise<TaskResult> {
  const modulePath = options.childModule ?? defaultChildModule
  const timeoutMs = options.timeoutMs ?? 60_000
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2_147_483_647) {
    return Promise.resolve(childFailure(definition, 'Verifier child deadline is invalid'))
  }
  const now = options.monotonicNow ?? (() => performance.now())
  const deadline = now() + timeoutMs
  if (options.signal?.aborted) return Promise.resolve(childFailure(definition, 'Verifier child cancelled'))
  return new Promise((resolve) => {
    let reply: { readonly kind: 'result' | 'failure'; readonly value: TaskResult } | undefined
    let escalation: NodeJS.Timeout | undefined
    const child = fork(modulePath, [], {
      env: buildVerifierChildEnv(),
      execArgv: childExecArgv(modulePath),
      stdio: ['pipe', 'pipe', 'pipe', 'ipc'],
      serialization: 'advanced',
    })
    child.stdout?.resume()
    child.stderr?.resume()
    const fail = (detail: string) => {
      if (reply?.kind === 'failure') return
      reply = { kind: 'failure', value: childFailure(definition, detail) }
      escalation = killChild(child)
    }
    const timer = setTimeout(() => { fail('Verifier child timed out') }, timeoutMs)
    timer.unref()
    const cancel = () => { fail('Verifier child cancelled') }
    options.signal?.addEventListener('abort', cancel, { once: true })
    child.on('error', () => { fail('Verifier child failed to start or communicate') })
    child.on('message', (message: unknown) => {
      if (reply?.kind === 'failure') return
      if (now() >= deadline) {
        fail('Verifier child timed out')
        return
      }
      if (reply !== undefined) {
        fail('Verifier child returned multiple replies')
        return
      }
      if (!message || typeof message !== 'object' || Array.isArray(message)) {
        fail('Verifier child returned malformed IPC')
        return
      }
      const typed = message as { type?: string; result?: unknown; detail?: string }
      if (typed.type === 'error') {
        fail(typeof typed.detail === 'string' ? typed.detail : 'Verifier child reported an error')
        return
      }
      if (typed.type !== 'result') {
        fail('Verifier child returned malformed IPC')
        return
      }
      const parsed = parseResult(definition, typed.result)
      if (!parsed) {
        fail('Verifier child returned malformed result')
        return
      }
      reply = { kind: 'result', value: parsed }
    })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      if (escalation !== undefined) clearTimeout(escalation)
      options.signal?.removeEventListener('abort', cancel)
      if (reply?.kind === 'failure') {
        resolve(reply.value)
        return
      }
      // A pending timer callback never extends the deadline, including after a valid reply.
      if (options.signal?.aborted || now() >= deadline) {
        resolve(childFailure(definition, options.signal?.aborted ? 'Verifier child cancelled' : 'Verifier child timed out'))
        return
      }
      if (reply?.kind === 'result' && code === 0) {
        resolve(reply.value)
        return
      }
      const reason = signal ? `Verifier child exited on signal ${signal}` : `Verifier child exited with code ${code ?? 'unknown'}`
      resolve(childFailure(definition, reason))
    })
    if (options.signal?.aborted) {
      cancel()
      return
    }
    try {
      child.send({ type: 'evaluate', task: definition, artifact }, (error) => {
        if (error) fail('Verifier child IPC send failed')
      })
    } catch {
      fail('Verifier child IPC send failed')
    }
  })
}
