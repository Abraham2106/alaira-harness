/**
 * Proposer container (ADR-D11): a proposer runs in a Docker container that mounts only its prepared root, read-only,
 * plus the empty output folder. No network, no capabilities, an unprivileged user, a read-only image filesystem and
 * bounded resources. What comes back is the draft file in `out/`, parsed strictly by `proposer/draft.ts`.
 */
import { spawn } from 'node:child_process'
import { readdir, readFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { PROPOSER_OUTPUT_DIR, type PreparedProposerRoot } from './root.ts'

export interface ProposerContainerConfig {
  /** Absolute Docker CLI path. */
  readonly executable: string
  /** Locally present image pinned by digest. */
  readonly image: string
}

export interface ProposerContainerResult {
  readonly exitCode: number | null
  readonly interruption: 'deadline' | 'cancelled' | 'output-limit' | null
  /** Bounded stdout, for diagnostics only; never parsed as a draft. */
  readonly stdout: string
  /** Files the proposer wrote to `out/`, by name. */
  readonly output: Readonly<Record<string, string>>
}

/** Mount point of the proposer root inside the container. */
export const PROPOSER_MOUNT = '/proposer'
const MAX_OUTPUT_BYTES = 256 * 1024

function endpoint(): string {
  return process.platform === 'win32' ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock'
}

/** Docker arguments for one proposer run; exposed so tests can assert the confinement flags. */
export function proposerContainerArgs(config: ProposerContainerConfig, prepared: PreparedProposerRoot, command: readonly string[]): string[] {
  if (!isAbsolute(config.executable) || !/^sha256:[a-f0-9]{64}$/.test(config.image)) {
    throw new Error('proposer-container: absolute executable and image pinned by sha256 required')
  }
  if (command.length === 0 || command.some(part => part.includes('\0'))) throw new Error('proposer-container: invalid command')
  return [
    'run', '--rm', '-i', '--network=none', '--read-only', '--cap-drop=ALL', '--security-opt=no-new-privileges:true',
    '--user=65534:65534', '--pids-limit=64', '--memory=256m', '--memory-swap=256m', '--cpus=1',
    '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=16m,mode=1777',
    '--mount', `type=bind,source=${prepared.root},target=${PROPOSER_MOUNT},readonly`,
    '--mount', `type=bind,source=${prepared.outputDir},target=${PROPOSER_MOUNT}/${PROPOSER_OUTPUT_DIR}`,
    '--workdir', PROPOSER_MOUNT, '--env', `PROPOSER_ROOT=${PROPOSER_MOUNT}`,
    config.image, ...command,
  ]
}

/** Run `command` in the proposer container and collect `out/`. */
export async function runProposerContainer(
  config: ProposerContainerConfig, prepared: PreparedProposerRoot, command: readonly string[],
  options: { readonly timeoutMs: number, readonly signal?: AbortSignal },
): Promise<ProposerContainerResult> {
  const args = proposerContainerArgs(config, prepared, command)
  const { exitCode, interruption, stdout } = await new Promise<Omit<ProposerContainerResult, 'output'>>((resolve) => {
    const child = spawn(config.executable, ['--host', endpoint(), ...args], {
      windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}) },
    })
    let out = '', bytes = 0, stopped: ProposerContainerResult['interruption'] = null
    const stop = (reason: NonNullable<ProposerContainerResult['interruption']>) => { if (stopped) return; stopped = reason; child.kill() }
    const timer = setTimeout(() => stop('deadline'), options.timeoutMs)
    const abort = () => stop('cancelled')
    options.signal?.addEventListener('abort', abort, { once: true })
    child.stdout.on('data', (data: Buffer) => { bytes += data.length; if (bytes > MAX_OUTPUT_BYTES) stop('output-limit'); else out += data.toString('utf8') })
    child.stderr.on('data', (data: Buffer) => { bytes += data.length; if (bytes > MAX_OUTPUT_BYTES) stop('output-limit') })
    child.on('close', (code) => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', abort)
      resolve({ exitCode: code, interruption: stopped, stdout: out })
    })
  })
  const output: Record<string, string> = {}
  let total = 0
  for (const entry of await readdir(prepared.outputDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    const text = await readFile(join(prepared.outputDir, entry.name), 'utf8')
    total += Buffer.byteLength(text)
    if (total > MAX_OUTPUT_BYTES) throw new Error('proposer-container: output folder over limit')
    output[entry.name] = text
  }
  return Object.freeze({ exitCode, interruption, stdout, output: Object.freeze(output) })
}
