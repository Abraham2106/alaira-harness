import type { ModelHarnessProfile } from './types.ts'
import {
  executeUserlandCode,
  readProfileSurfaceFiles,
  type UserlandIsolatedExecutor,
} from './isolated-execution.ts'

export type VerifierStance = 'supports' | 'disputes' | 'inconclusive'

export type VerifierOpinion = {
  readonly stance: VerifierStance
  readonly notes: string
}

export type UserlandVerifierManifest = {
  readonly version: 1
  readonly name: string
  /** Relative module under the verifier directory exporting `review(context)`. */
  readonly handler: string
}

const STANCES = new Set<VerifierStance>(['supports', 'disputes', 'inconclusive'])

const FORBIDDEN_PROJECTION_KEYS = new Set([
  'dsl', 'd_sl', 'sealed', 'partition:sealed',
  'heldout', 'held_out', 'held-out', 'partition:held-out',
])

function parseVerifierManifest(raw: unknown, manifestPath: string): UserlandVerifierManifest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error(`${manifestPath}: expected verifier object`)
  const record = raw as Record<string, unknown>
  if (record.version !== 1) throw new Error(`${manifestPath}: unsupported verifier version`)
  if (typeof record.name !== 'string' || record.name.length < 1) throw new Error(`${manifestPath}: missing verifier name`)
  if (typeof record.handler !== 'string' || record.handler.length < 1) throw new Error(`${manifestPath}: missing handler`)
  return { version: 1, name: record.name, handler: record.handler }
}

function assertNoSealedProjection(projectedContext: Record<string, unknown>): void {
  const seen = new Set<object>()
  const visit = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    if (seen.has(value)) throw new Error('verifier projection must be acyclic JSON data')
    seen.add(value)
    if (Array.isArray(value)) {
      value.forEach(visit)
      return
    }
    for (const [key, child] of Object.entries(value)) {
      const normalized = key.toLowerCase()
      if (FORBIDDEN_PROJECTION_KEYS.has(normalized)) {
        throw new Error(`verifier projection includes forbidden partition key ${key}`)
      }
      visit(child)
    }
  }
  visit(projectedContext)
}

function normalizeOpinion(raw: unknown): VerifierOpinion {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('verifier handler returned invalid opinion')
  const record = raw as Record<string, unknown>
  if (typeof record.stance !== 'string' || !STANCES.has(record.stance as VerifierStance)) {
    throw new Error('verifier handler returned invalid stance')
  }
  if (typeof record.notes !== 'string') throw new Error('verifier handler returned invalid notes')
  return { stance: record.stance as VerifierStance, notes: record.notes }
}

export type RunUserlandVerifierInput = {
  readonly workspaceRoot: string
  /** Exact candidate snapshot whose digests authorize the executable bundle. */
  readonly profile: ModelHarnessProfile
  /** Host-provided OS-confined execution capability. */
  readonly executor: UserlandIsolatedExecutor
  readonly signal?: AbortSignal
  readonly timeoutMs?: number
  /** Directory name under userland/verifiers/<name> */
  readonly verifierName: string
  /** Strictly bounded diagnostic context; must not include sealed partition material. */
  readonly projectedContext: Record<string, unknown>
}

/**
 * Run a userland verifier in the host's OS-confined runner and return an auxiliary opinion.
 * The wrapper has no VerificationMark authority and never receives held-out or sealed data.
 */
export async function runUserlandVerifierSubagent(input: RunUserlandVerifierInput): Promise<VerifierOpinion> {
  assertNoSealedProjection(input.projectedContext)
  if (!/^[A-Za-z0-9_-]+$/.test(input.verifierName)) throw new Error('invalid verifier directory name')
  const directory = `userland/verifiers/${input.verifierName}`
  const manifestPath = `userland/verifiers/${input.verifierName}/verifier.json`
  const files = await readProfileSurfaceFiles(input.workspaceRoot, input.profile, directory)
  const manifestText = files[manifestPath]
  if (manifestText === undefined) throw new Error(`${manifestPath}: not included in verified profile`)
  const manifest = parseVerifierManifest(JSON.parse(manifestText) as unknown, manifestPath)
  if (manifest.name !== input.verifierName) throw new Error(`${manifestPath}: name does not match directory`)
  const context = structuredClone(input.projectedContext)
  if (Buffer.byteLength(JSON.stringify(context), 'utf8') > 8 * 1024) {
    throw new Error('verifier context exceeded 8 KiB')
  }
  const result = await executeUserlandCode(input.executor, {
    kind: 'verifier',
    files,
    entry: `${directory}/${manifest.handler}`,
    mode: 'module',
    exportName: 'review',
    input: context,
    timeoutMs: input.timeoutMs ?? 8_000,
    ...(input.signal === undefined ? {} : { signal: input.signal }),
  })
  if (!result.ok) throw new Error(`verifier execution failed: ${result.detail}`)
  return normalizeOpinion(result.value)
}
