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
  'apps/cli/lib/bin.js': '9559b435616f1363a0766f87120c8b772c4a43950abf8ee40e81bbac7fa151d1',
  'packages/bundle/base/cordis.patch.yml': '30fba1013f8ff6feeeb344f6f08c17d446099e8acddebeb273a3be3ff0204963',
  'packages/bundle/web-app/cordis.patch.yml': 'c85787c65d0fffd8f378439e8a39c9e658023c431d83f9b17082052a98629366',
  'packages/alaira/kernel-contracts/lib/index.js': 'addde610940765dbab1b05a900e670cf70fc0a687c0d1dca2f6abe46e24ff254',
  'packages/alaira/gate/lib/index.js': 'c5949eaa3d8a60dc61467d67c925434aa7a34d5b85d6366105fcdf6a80c7e953',
  'packages/alaira/experiment-ledger/lib/index.js': '9d1824178bd9591c32d8973d0c39348d28d1487986732979615bf90e25ff82fd',
  'packages/alaira/tool-policy/lib/index.js': '53584033adb1472b473064a0e7ae9b827743fb984c10825d1e3b6f5e410b6d71',
  'packages/alaira/context-policy/lib/index.js': '55507ea2c37d0302962a151736fc732e6fdc1f6f589ab3fd146dc149b58271ad',
  'packages/alaira/proposer/lib/index.js': '0b3918a3e59f015dc4c97487c30aa098d4394247255f4ced6cd7721d544a9ad6',
  'packages/alaira/self-improving/lib/index.js': 'ca4f8a266b4a7f1a24c8b8b8de7c5e2596a5cdb24ea11e3220d80717e6a6f1d5',
  'packages/alaira/task-suite/lib/index.js': 'e7bb6a43896a72cb736674144bc84b96a4d19e06121081019e8e02dab27a60fd',
  'packages/alaira/userland/lib/index.js': '605562e78bb22963fd7832cbd562a2ecec3f734fde9c3aa0a192d84bc281b650',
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
