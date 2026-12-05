/** Build bounded candidate invocations for a host-provided OS-confined runner. */
import { createHash } from 'node:crypto'
import { readFile, realpath } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, sep } from 'node:path'
import type { ModelHarnessProfile } from './types.ts'

export type UserlandExecutionKind = 'preflight' | 'tool' | 'guard' | 'verifier'

export type UserlandIsolatedResult = {
  readonly status: 'completed' | 'failed' | 'cancelled' | 'unsupported' | 'quarantined'
  readonly stdout: string
  readonly exitCode: number | null
  readonly cleanupConfirmed: boolean
}

/** Host-owned capability; implementations must enforce OS confinement and await cleanup. */
export type UserlandIsolatedExecutor = (input: {
  readonly kind: UserlandExecutionKind
  readonly script: string
  readonly timeoutMs: number
  readonly signal?: AbortSignal
}) => Promise<UserlandIsolatedResult>

export type UserlandCodeInvocation = {
  readonly kind: UserlandExecutionKind
  readonly files: Readonly<Record<string, string>>
  readonly entry: string
  readonly mode: 'script' | 'module'
  readonly input?: unknown
  readonly exportName?: string
  readonly resultProtocol?: 'guard-strict-v1'
  readonly timeoutMs: number
  readonly signal?: AbortSignal
}

export type UserlandCodeResult =
  | { readonly ok: true; readonly stdout: string; readonly value?: unknown }
  | { readonly ok: false; readonly detail: string }

const CONTAINER_ROOT = '/work'
const MAX_OUTPUT_BYTES = 16 * 1024
const MODULE_RESULT_PREFIX = '__ALAI_USERLAND_RESULT__:'
const SOURCE_EXTENSIONS = new Set(['.cjs', '.js', '.json', '.mjs', '.cts', '.ts', '.mts'])

const MODULE_WRAPPER = [
  "import { pathToFileURL } from 'node:url';",
  'const loaded = await import(pathToFileURL(process.env.ALAIRA_USERLAND_ENTRY).href);',
  'const action = loaded[process.env.ALAIRA_USERLAND_EXPORT];',
  "if (typeof action !== 'function') throw new Error('missing userland export');",
  "const input = JSON.parse(Buffer.from(process.env.ALAIRA_USERLAND_INPUT_B64, 'base64').toString('utf8'));",
  'const raw = await action(input);',
  'const value = raw === undefined ? null : raw;',
  "process.stdout.write('__ALAI_USERLAND_RESULT__:' + JSON.stringify(value) + '\\n');",
].join('\n')

function safeRelativePath(value: string): string {
  const parts = value.split('/')
  if (!value || value.includes('\\') || value.includes('\0') || isAbsolute(value)
    || parts.some(part => part === '' || part === '.' || part === '..')) {
    throw new Error('userland isolation: artifact path must be normalized and relative')
  }
  return value
}

function shellQuote(value: string): string {
  return `'${value.replaceAll("'", "'\\''")}'`
}

/** Read only code/data files that are members of the exact profile and stay under its root. */
export async function readProfileSurfaceFiles(
  workspaceRoot: string,
  profile: ModelHarnessProfile,
  directory: string,
): Promise<Readonly<Record<string, string>>> {
  const prefix = `${safeRelativePath(directory)}/`
  const root = await realpath(workspaceRoot)
  const files: Record<string, string> = {}
  for (const artifact of profile.artifacts) {
    const path = safeRelativePath(artifact.path)
    if (!path.startsWith(prefix) || !SOURCE_EXTENSIONS.has(extname(path))) continue
    const candidate = await realpath(join(root, ...path.split('/')))
    const fromRoot = relative(root, candidate)
    if (fromRoot === '..' || fromRoot.startsWith(`..${sep}`) || isAbsolute(fromRoot)) {
      throw new Error(`userland isolation: artifact escaped profile root: ${path}`)
    }
    const contents = await readFile(candidate)
    if (createHash('sha256').update(contents).digest('hex') !== artifact.digest) {
      throw new Error(`userland isolation: profile artifact digest mismatch: ${path}`)
    }
    files[path] = contents.toString('utf8')
  }
  return Object.freeze(files)
}

/** Materialize only the supplied profile files in Docker's disposable `/work` tmpfs. */
export function buildUserlandExecutionScript(invocation: UserlandCodeInvocation): string {
  const entry = safeRelativePath(invocation.entry)
  if (!Object.hasOwn(invocation.files, entry)) throw new Error('userland isolation: entry is not in the profile bundle')
  const commands = ['set -eu']
  const files = Object.entries(invocation.files).sort(([left], [right]) => left.localeCompare(right))
  for (const [pathValue, contents] of files) {
    const path = safeRelativePath(pathValue)
    const absolute = `${CONTAINER_ROOT}/${path}`
    const directory = absolute.slice(0, absolute.lastIndexOf('/'))
    const encoded = Buffer.from(contents, 'utf8').toString('base64')
    commands.push(`mkdir -p ${shellQuote(directory)}`)
    commands.push(`printf '%s' ${shellQuote(encoded)} | base64 -d > ${shellQuote(absolute)}`)
  }

  const absoluteEntry = `${CONTAINER_ROOT}/${entry}`
  const node = ['node', '--permission', '--allow-fs-read=/work', '--allow-fs-write=/tmp', '--experimental-strip-types']
  const cleanEnv = ['HOME=/tmp', 'PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin']
  if (invocation.mode === 'script') {
    if (invocation.kind === 'preflight') cleanEnv.push('ALAIRA_USERLAND_TOOL_TEST=1')
    if (invocation.kind === 'tool') cleanEnv.push('ALAIRA_USERLAND_TOOL_INVOKE=1')
    const command = `env -i ${[...cleanEnv, ...node.map(value => value), absoluteEntry].map(shellQuote).join(' ')}`
    if (invocation.input === undefined) commands.push(command)
    else {
      const encodedInput = Buffer.from(JSON.stringify(invocation.input), 'utf8').toString('base64')
      commands.push(`printf '%s' ${shellQuote(encodedInput)} | base64 -d | ${command}`)
    }
  } else {
    if (typeof invocation.exportName !== 'string' || !/^[A-Za-z_$][\w$]*$/.test(invocation.exportName)) {
      throw new Error('userland isolation: invalid module export')
    }
    const encodedInput = Buffer.from(JSON.stringify(invocation.input ?? null), 'utf8').toString('base64')
    const env = [
      ...cleanEnv,
      `ALAIRA_USERLAND_ENTRY=${absoluteEntry}`,
      `ALAIRA_USERLAND_EXPORT=${invocation.exportName}`,
      `ALAIRA_USERLAND_INPUT_B64=${encodedInput}`,
    ]
    commands.push(`env -i ${[...env, ...node, '--input-type=module', '-e', MODULE_WRAPPER].map(shellQuote).join(' ')}`)
  }

  const script = `${commands.join('\n')}\n`
  if (Buffer.byteLength(script, 'utf8') > 65_536) {
    throw new Error('userland isolation: executable bundle exceeds the 64 KiB runner limit')
  }
  return script
}

/** Invoke one candidate surface and require a completed, cleaned-up container. */
export async function executeUserlandCode(
  executor: UserlandIsolatedExecutor | undefined,
  invocation: UserlandCodeInvocation,
): Promise<UserlandCodeResult> {
  if (!executor) return { ok: false, detail: 'OS-confined userland runner is not configured' }
  try {
    const script = buildUserlandExecutionScript(invocation)
    const result = await executor({
      kind: invocation.kind,
      script,
      timeoutMs: invocation.timeoutMs,
      ...(invocation.signal === undefined ? {} : { signal: invocation.signal }),
    })
    if (result.status !== 'completed' || result.exitCode !== 0 || !result.cleanupConfirmed) {
      return {
        ok: false,
        detail: `isolated execution ${result.status}; exit ${result.exitCode ?? 'unknown'}; cleanup ${result.cleanupConfirmed ? 'confirmed' : 'unconfirmed'}`,
      }
    }
    if (Buffer.byteLength(result.stdout, 'utf8') > MAX_OUTPUT_BYTES) {
      return { ok: false, detail: 'isolated execution output exceeded 16 KiB' }
    }
    if (invocation.mode === 'script') return { ok: true, stdout: result.stdout }

    const lines = result.stdout.split(/\r?\n/)
    const records = lines.filter(line => line.startsWith(MODULE_RESULT_PREFIX))
    if (invocation.resultProtocol === 'guard-strict-v1' && (records.length !== 1 || lines.at(-2) !== records[0] || lines.at(-1) !== '')) {
      return { ok: false, detail: 'isolated guard returned no unique, complete decision record' }
    }
    const resultLine = records.at(-1)
    if (!resultLine) return { ok: false, detail: 'isolated module returned no structured result' }
    try {
      return { ok: true, stdout: result.stdout, value: JSON.parse(resultLine.slice(MODULE_RESULT_PREFIX.length)) as unknown }
    } catch {
      return { ok: false, detail: 'isolated module returned invalid JSON' }
    }
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message : 'isolated execution failed' }
  }
}
