import { mkdir, mkdtemp, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { expect, it } from 'vitest'
import HarnessProfileAdmission, {
  admitCandidateDiff,
  buildSurfaceManifest,
  loadHarnessProfile,
  sha256Utf8,
  verifyKernelIntegritySync,
} from '../src/index.ts'

const profileInput = {
  version: 1 as const,
  id: 'wp31-fixture',
  surfaces: [
    'userland/prompts',
    'userland/skills',
    'userland/tools',
    'userland/guards',
    'userland/verifiers',
    'userland/profiles',
  ],
  fixed: { prompts: [] as string[], tools: [] as string[], guards: [] as string[] },
  budget: { maxFilesChanged: 2, maxDiffBytes: 128, maxFileBytes: 96 },
}

async function seedWorktree(root: string): Promise<void> {
  await mkdir(path.join(root, 'userland', 'prompts'), { recursive: true })
  await mkdir(path.join(root, 'kernel'), { recursive: true })
  await writeFile(path.join(root, 'userland', 'prompts', 'system.txt'), 'baseline\n', 'utf8')
  await writeFile(path.join(root, 'kernel', 'gate.ts'), 'export {}\n', 'utf8')
}

it('admitCandidateDiff allows userland/prompts deltas within B and verifies startup integrity', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'alaira-wp31-'))
  await seedWorktree(root)
  const manifest = buildSurfaceManifest(loadHarnessProfile(profileInput))
  expect(manifest.digest).toMatch(/^[a-f0-9]{64}$/)

  const integrityProfile = loadHarnessProfile({
    ...profileInput,
    integrity: { files: [{ path: 'kernel/gate.ts', digest: sha256Utf8('export {}\n') }] },
    integrityRoot: root,
  })
  verifyKernelIntegritySync(root, integrityProfile.integrity!)
  new HarnessProfileAdmission(new Context(), integrityProfile)

  const decision = await admitCandidateDiff(manifest, root, [
    { relativePath: 'userland/prompts/system.txt', diffBytes: 48 },
  ])
  expect(decision).toEqual({ decision: 'allow' })
})

it('admitCandidateDiff rejects budget overflow, symlink escape, and kernel or partition touches', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'alaira-wp31-'))
  await seedWorktree(root)
  const manifest = buildSurfaceManifest(loadHarnessProfile(profileInput))

  const overBudget = await admitCandidateDiff(manifest, root, [
    { relativePath: 'userland/prompts/system.txt', diffBytes: 80 },
    { relativePath: 'userland/prompts/extra.txt', diffBytes: 80 },
  ])
  expect(overBudget).toEqual({ decision: 'deny', reason: expect.stringContaining('maxDiffBytes') })

  const outside = path.join(tmpdir(), 'alaira-wp31-outside.txt')
  await writeFile(outside, 'secret', 'utf8')
  const linkParent = path.join(root, 'userland', 'prompts')
  await symlink(outside, path.join(linkParent, 'escape.txt'))
  const symlinkDecision = await admitCandidateDiff(manifest, root, [
    { relativePath: 'userland/prompts/escape.txt', diffBytes: 8 },
  ])
  if (symlinkDecision.decision !== 'deny') {
    expect(symlinkDecision.decision).toBe('deny')
    return
  }
  expect(symlinkDecision.reason).toMatch(/symlink/)

  expect(await admitCandidateDiff(manifest, root, [
    { relativePath: 'kernel/gate.ts', diffBytes: 4 },
  ])).toEqual({
    decision: 'deny',
    reason: 'forbidden kernel or partition path',
    path: 'kernel/gate.ts',
  })

  expect(await admitCandidateDiff(manifest, root, [
    { relativePath: 'partitions/held-in.json', diffBytes: 4 },
  ])).toEqual({
    decision: 'deny',
    reason: 'forbidden kernel or partition path',
    path: 'partitions/held-in.json',
  })
})
