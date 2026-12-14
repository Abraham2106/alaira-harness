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
  'packages/bundle/base/cordis.patch.yml': '27ea50b21f4f73d93e300ae232903e52c932e0025ecbe877fbd9ffe5e97a8563',
  'packages/bundle/web-app/cordis.patch.yml': '587f31948744da7339ee2de9f7a745654b36bb6b961cde7362a341d63a955228',
  'packages/alaira/kernel-contracts/lib/index.js': '140262c2299859ad2c80f5a82be226e7482f3f8720ea1d7b19d418973a055e4e',
  'packages/alaira/gate/lib/index.js': '4e7263a46c2db6ffcf62f7000b0e40e4594aff93cd41d624c5842a12290779b3',
  'packages/alaira/experiment-ledger/lib/index.js': '9d1824178bd9591c32d8973d0c39348d28d1487986732979615bf90e25ff82fd',
  'packages/alaira/tool-policy/lib/index.js': '53584033adb1472b473064a0e7ae9b827743fb984c10825d1e3b6f5e410b6d71',
  'packages/alaira/context-policy/lib/index.js': '55507ea2c37d0302962a151736fc732e6fdc1f6f589ab3fd146dc149b58271ad',
  'packages/alaira/proposer/lib/index.js': 'e61c363b2753e0ee28062e980e243c5af8b4dba4f723e3ae22e1194421ce11e2',
  'packages/alaira/self-improving/lib/index.js': '17bb7ea8f8635fe595d07df5bfb29a3c8901908c52c533f48c247aa75cd75576',
  'packages/alaira/task-suite/lib/index.js': '89bfc4dfc67298a009d51317f971233c9a0de7bcc68c13c69020d9aadfda1273',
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
