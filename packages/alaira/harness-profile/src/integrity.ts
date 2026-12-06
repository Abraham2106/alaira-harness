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
  'apps/cli/lib/bin.js': 'd35e3bd512c438ff509e4b0d0a39fc63d07076d340ea9d6a2a848c3a7c7e74ce',
  'packages/bundle/base/cordis.patch.yml': 'd215aaf2964bea8a0f1f894311430653c635e5fe745d17e48cdff2ea2a5b07d1',
  'packages/bundle/web-app/cordis.patch.yml': 'ac2cd190ca2f0704b10de647f4f0ed21f84f12ad2e80cd4a163d340443f04369',
  'packages/alaira/kernel-contracts/lib/index.js': '140262c2299859ad2c80f5a82be226e7482f3f8720ea1d7b19d418973a055e4e',
  'packages/alaira/gate/lib/index.js': '4e7263a46c2db6ffcf62f7000b0e40e4594aff93cd41d624c5842a12290779b3',
  'packages/alaira/experiment-ledger/lib/index.js': '9d1824178bd9591c32d8973d0c39348d28d1487986732979615bf90e25ff82fd',
  'packages/alaira/tool-policy/lib/index.js': '53584033adb1472b473064a0e7ae9b827743fb984c10825d1e3b6f5e410b6d71',
  'packages/alaira/context-policy/lib/index.js': '55507ea2c37d0302962a151736fc732e6fdc1f6f589ab3fd146dc149b58271ad',
  'packages/alaira/proposer/lib/index.js': 'e4ee454ca526a9a8b81c1bdbe205e43618be7338ecdade7b81e0512aed22d171',
  'packages/alaira/self-improving/lib/index.js': '5a5c69ed0be0870c83f6c28685433bcb574a49abee526377bbedf1385e563fb0',
  'packages/alaira/task-suite/lib/index.js': 'ce25ed73ab482db9e8813026f9204852c6c9aca94a5e291daec363dd232fa252',
  'packages/alaira/userland/lib/index.js': '9d518a364a1deb5a1e4736f4196342fe74db3195e4a2533b441825ca146f473b',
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
