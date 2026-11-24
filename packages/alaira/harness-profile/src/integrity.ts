/**
 * Integrity pins for this DeepSeek Harness checkout. Generic verification lives in the Alaira core;
 * this module owns only the artifact list, its build-time digests and how this checkout is located.
 */
import { lstatSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { hashRegularFileSync } from '@alaira/core/profile/integrity'
import type { KernelIntegrityFile, KernelIntegritySpec } from './types.ts'

export {
  hashRegularFileSync,
  sha256File,
  sha256Utf8,
  verifyKernelIntegrity,
  verifyKernelIntegritySync,
} from '@alaira/core/profile/integrity'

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
  'packages/alaira/gate/lib/index.js': 'b3367f5b990598ab4beb0ed632b266363825efdfe7296d8af5a6d10f5a7318e6',
  'packages/alaira/experiment-ledger/lib/index.js': '07ca7ed0d56c10819d73f437916c73c3ee4e4e7c1c48fc488183e946b21d0427',
  'packages/alaira/tool-policy/lib/index.js': '3d363a035bd3be8a30de4916798533e831af338fe015936ea7cf15a85bdd8ed1',
  'packages/alaira/context-policy/lib/index.js': '55507ea2c37d0302962a151736fc732e6fdc1f6f589ab3fd146dc149b58271ad',
  'packages/alaira/proposer/lib/index.js': 'e3439ffd19d3ee32f5d0acf468b523eb686de8d486632669ce341a80ac58a52d',
  'packages/alaira/self-improving/lib/index.js': '26cd0cff45390dcec9942e59bd5189162f8ff12ba5363c137ff956665faaca06',
  'packages/alaira/task-suite/lib/index.js': 'efc7b5438727dcb9a71359ae2a78ee6580a758bc62ac50c62236e08a37bb39d9',
  'packages/alaira/userland/lib/index.js': '9d0303b5ec293988d462ab16920e30cddb67264d671100b67a2ec985e5279527',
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
