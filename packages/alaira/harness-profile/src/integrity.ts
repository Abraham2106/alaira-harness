import { createHash } from 'node:crypto'
import { open, lstat, realpath } from 'node:fs/promises'
import { lstatSync, openSync, readSync, closeSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { assertRelativePosixPrefix } from './posix-path.ts'
import type { KernelIntegrityFile, KernelIntegritySpec } from './types.ts'

/** Runtime artifacts and the Web composition pinned by the local host's startup verifier. */
export const DEFAULT_KERNEL_INTEGRITY_PATHS = [
  'apps/cli/lib/bin.js',
  'packages/bundle/base/cordis.patch.yml',
  'packages/bundle/web-app/cordis.patch.yml',
  'packages/alaira/kernel-contracts/lib/index.js',
  'packages/alaira/gate/lib/index.js',
  'packages/alaira/experiment-ledger/lib/index.js',
  'packages/alaira/tool-policy/lib/index.js',
  'packages/alaira/context-policy/lib/index.js',
  'packages/alaira/proposer/lib/index.js',
  'packages/alaira/self-improving/lib/index.js',
  'packages/alaira/task-suite/lib/index.js',
  'packages/alaira/userland/lib/index.js',
] as const

/** Build-time pins for protected runtime artifacts in this checkout. */
export const DEFAULT_KERNEL_INTEGRITY_DIGESTS = Object.freeze({
  'apps/cli/lib/bin.js': '36f86742e0c3cc1c3b2dbaa6582ee00b0c37bc4f5a190f7531b5303bf3efb6d9',
  'packages/bundle/base/cordis.patch.yml': '026fa70d7746609549ea7607f5b60c76fd19476e13549729dc1171f0a1d96cc8',
  'packages/bundle/web-app/cordis.patch.yml': '70fac59529fbda0d6afc92741c89303d55d214ef4f13fd4efa90a45186b3c344',
  'packages/alaira/kernel-contracts/lib/index.js': '140262c2299859ad2c80f5a82be226e7482f3f8720ea1d7b19d418973a055e4e',
  'packages/alaira/gate/lib/index.js': '76871db71588937b3bd7861c47d33a2610bf984639208b00f0c9b25b7e716b4e',
  'packages/alaira/experiment-ledger/lib/index.js': 'c880816a549b77b9aea961b2de723a788675cf96083f873c483978beddf7ebc3',
  'packages/alaira/tool-policy/lib/index.js': '3d363a035bd3be8a30de4916798533e831af338fe015936ea7cf15a85bdd8ed1',
  'packages/alaira/context-policy/lib/index.js': '55507ea2c37d0302962a151736fc732e6fdc1f6f589ab3fd146dc149b58271ad',
  'packages/alaira/proposer/lib/index.js': '390e0def19366af83d3dbf33e592d573cfb537439abfefbf4d88c9d72780cec4',
  'packages/alaira/self-improving/lib/index.js': '80f245314e4e1961f8e94f88b4775db4fd58840833854275d2a782f2aaa12f29',
  'packages/alaira/task-suite/lib/index.js': '1cd637ccf51a2a8c2853908c18d1572a382cfe7e9fbc644273bfb48b72ac30ef',
  'packages/alaira/userland/lib/index.js': 'b0593e4e22ad1cdeb86eae46572d7eb389545d98952b11ee5b641e380ebb1328',
} satisfies Record<(typeof DEFAULT_KERNEL_INTEGRITY_PATHS)[number], string>)

const HARNESS_MARKER = 'packages/alaira/gate/lib/index.js'

function isRegularFileSync(absolute: string): boolean {
  try {
    const stat = lstatSync(absolute)
    return stat.isFile() && !stat.isSymbolicLink()
  } catch {
    return false
  }
}

/** Resolve the integrity root containing {@link HARNESS_MARKER}, or null for non-harness workspaces. */
export function resolveHarnessIntegrityRoot(start: string): string | null {
  let current = path.resolve(start)
  const { root } = path.parse(current)
  while (true) {
    const marker = path.join(current, ...HARNESS_MARKER.split('/'))
    if (isRegularFileSync(marker)) return current
    if (current === root) break
    current = path.dirname(current)
  }
  return null
}

/** Use pinned digests in this checkout; fixture roots use observed bytes, and non-harness roots have no default spec. */
export function buildDefaultKernelIntegritySpec(root: string): KernelIntegritySpec | undefined {
  const harnessRoot = resolveHarnessIntegrityRoot(root)
  if (!harnessRoot) return undefined
  const packageRoot = resolveHarnessIntegrityRoot(path.dirname(fileURLToPath(import.meta.url)))
  if (packageRoot === harnessRoot) {
    return buildPinnedKernelIntegritySpec(harnessRoot)
  }
  const files: KernelIntegrityFile[] = []
  for (const relative of DEFAULT_KERNEL_INTEGRITY_PATHS) {
    const absolute = path.join(harnessRoot, ...relative.split('/'))
    if (!isRegularFileSync(absolute)) continue
    files.push({ path: relative, digest: hashRegularFileSync(absolute) })
  }
  if (files.length === 0) return undefined
  return { files }
}

/** Build the host-pinned artifact list for an explicitly selected harness checkout. */
export function buildPinnedKernelIntegritySpec(root: string): KernelIntegritySpec | undefined {
  const harnessRoot = resolveHarnessIntegrityRoot(root)
  if (!harnessRoot) return undefined
  return {
    files: DEFAULT_KERNEL_INTEGRITY_PATHS.map(relative => ({
      path: relative,
      digest: DEFAULT_KERNEL_INTEGRITY_DIGESTS[relative],
    })),
  }
}

function digestFile(contents: Buffer): string {
  return createHash('sha256').update(contents).digest('hex')
}

async function hashRegularFile(filePath: string): Promise<string> {
  const stat = await lstat(filePath)
  if (stat.isSymbolicLink()) throw new Error(`integrity path is a symlink: ${filePath}`)
  if (!stat.isFile()) throw new Error(`integrity path is not a regular file: ${filePath}`)
  const handle = await open(filePath, 'r')
  try {
    const buf = Buffer.alloc(stat.size)
    const { bytesRead } = await handle.read(buf, 0, stat.size, 0)
    if (bytesRead !== stat.size) throw new Error(`integrity read truncated: ${filePath}`)
    return digestFile(buf)
  }
  finally {
    await handle.close()
  }
}

/**
 * Verify declared kernel/manifest files at startup (Invariante I1). Fails closed on any mismatch.
 * @param root Directory containing integrity paths (relative posix).
 * @param spec Declared file digests from the host manifest.
 */
export async function verifyKernelIntegrity(root: string, spec: KernelIntegritySpec): Promise<void> {
  const rootReal = await resolveExistingRoot(root)
  for (const entry of spec.files) {
    assertRelativePosixPrefix(entry.path, `integrity.files.${entry.path}`)
    if (!/^[a-f0-9]{64}$/.test(entry.digest)) throw new Error(`integrity.files.${entry.path}: invalid digest`)
    const absolute = path.join(rootReal, ...entry.path.split('/'))
    const actual = await hashRegularFile(absolute)
    if (actual !== entry.digest) throw new Error(`kernel integrity mismatch: ${entry.path}`)
  }
}

function hashRegularFileSync(filePath: string): string {
  const stat = lstatSync(filePath)
  if (stat.isSymbolicLink()) throw new Error(`integrity path is a symlink: ${filePath}`)
  if (!stat.isFile()) throw new Error(`integrity path is not a regular file: ${filePath}`)
  const handle = openSync(filePath, 'r')
  try {
    const buf = Buffer.alloc(stat.size)
    const bytesRead = readSync(handle, buf, 0, stat.size, 0)
    if (bytesRead !== stat.size) throw new Error(`integrity read truncated: ${filePath}`)
    return digestFile(buf)
  }
  finally {
    closeSync(handle)
  }
}

/** Synchronous startup gate used by the Cordis service constructor. */
export function verifyKernelIntegritySync(root: string, spec: KernelIntegritySpec): void {
  const rootStat = lstatSync(root)
  if (rootStat.isSymbolicLink()) throw new Error('integrity root must not be a symlink')
  const rootReal = realpathSync(root)
  for (const entry of spec.files) {
    assertRelativePosixPrefix(entry.path, `integrity.files.${entry.path}`)
    if (!/^[a-f0-9]{64}$/.test(entry.digest)) throw new Error(`integrity.files.${entry.path}: invalid digest`)
    const absolute = path.join(rootReal, ...entry.path.split('/'))
    const actual = hashRegularFileSync(absolute)
    if (actual !== entry.digest) throw new Error(`kernel integrity mismatch: ${entry.path}`)
  }
}

async function resolveExistingRoot(root: string): Promise<string> {
  const stat = await lstat(root)
  if (stat.isSymbolicLink()) throw new Error('integrity root must not be a symlink')
  return realpath(root)
}

/** Hash a file for tests and host manifest authoring. */
export async function sha256File(filePath: string): Promise<string> {
  return hashRegularFile(filePath)
}

/** Convenience for small fixture bytes in tests. */
export function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}
