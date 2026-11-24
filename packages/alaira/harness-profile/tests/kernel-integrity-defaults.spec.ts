import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it } from 'vitest'
import {
  DEFAULT_KERNEL_INTEGRITY_PATHS,
  DEFAULT_KERNEL_INTEGRITY_DIGESTS,
  buildDefaultKernelIntegritySpec,
  resolveHarnessIntegrityRoot,
  sha256File,
  sha256Utf8,
  verifyKernelIntegritySync,
} from '../src/index.ts'

it('uses build-time pins for this repository and detects stale pins', async () => {
  const root = resolveHarnessIntegrityRoot(process.cwd())
  expect(root).not.toBeNull()
  const spec = buildDefaultKernelIntegritySpec(root!)
  expect(spec?.files.map(file => [file.path, file.digest])).toEqual(
    DEFAULT_KERNEL_INTEGRITY_PATHS.map(relative => [relative, DEFAULT_KERNEL_INTEGRITY_DIGESTS[relative]]),
  )
  const actual = await Promise.all(DEFAULT_KERNEL_INTEGRITY_PATHS.map(relative =>
    sha256File(path.join(root!, ...relative.split('/'))),
  ))
  expect(actual).toEqual(spec?.files.map(file => file.digest))
  verifyKernelIntegritySync(root!, spec!)
})

it('skips default integrity when harness marker is absent', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'alaira-i1-absent-'))
  expect(resolveHarnessIntegrityRoot(root)).toBeNull()
  expect(buildDefaultKernelIntegritySpec(root)).toBeUndefined()
})

it('builds and verifies default integrity paths in a harness worktree', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'alaira-i1-harness-'))
  for (const relative of DEFAULT_KERNEL_INTEGRITY_PATHS) {
    const absolute = path.join(root, ...relative.split('/'))
    await mkdir(path.dirname(absolute), { recursive: true })
    await writeFile(absolute, `fixture:${relative}\n`)
  }
  expect(resolveHarnessIntegrityRoot(root)).toBe(root)
  const spec = buildDefaultKernelIntegritySpec(root)
  expect(spec?.files).toHaveLength(DEFAULT_KERNEL_INTEGRITY_PATHS.length)
  verifyKernelIntegritySync(root, spec!)
  const gatePath = DEFAULT_KERNEL_INTEGRITY_PATHS[0]!
  const tampered = path.join(root, ...gatePath.split('/'))
  await writeFile(tampered, 'tampered\n')
  expect(() => verifyKernelIntegritySync(root, spec!)).toThrow('kernel integrity mismatch')
  expect(sha256Utf8('tampered\n')).not.toBe(spec!.files.find(row => row.path === gatePath)?.digest)
})
