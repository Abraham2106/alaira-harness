/** ADR-D11: proposer root is disjoint from the evaluator root and never holds reserved content (canary test). */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import type { EditableProposerFile, ProposerEditPolicy } from '../../src/proposer/contracts.ts'
import type { EvidencePackage } from '../../src/proposer/miner.ts'
import { assertCanaryAbsent, assertDisjointRoots, findCanary, prepareProposerRoot } from '../../src/proposer/root.ts'

async function temp(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  return dir
}

const policy: ProposerEditPolicy = {
  manifestId: 'm', manifestDigest: '0'.repeat(64), editablePaths: ['userland/prompts/'],
  fixedLoadout: { prompts: [], tools: [], guards: [] },
  budget: { maxFilesChanged: 4, maxDiffBytes: 4096, maxFileBytes: 4096 },
}

const file = (relativePath: string, content: string): EditableProposerFile => ({
  relativePath, content, digest: createHash('sha256').update(content).digest('hex'),
})

const evidence = (instruction: string): EvidencePackage => ({
  heldInTaskInstructions: [{ taskId: 'din-1', taskVersion: '1', instruction }],
  groups: [],
})

async function evaluatorRootWithCanary(base: string, canary: string): Promise<string> {
  const root = join(base, 'evaluator')
  for (const partition of ['held-out', 'sealed']) {
    await mkdir(join(root, 'tasks', partition), { recursive: true })
    await writeFile(join(root, 'tasks', partition, 'task.json'), JSON.stringify({ instruction: `solve ${canary}` }))
  }
  await writeFile(join(root, 'ledger.sqlite'), `ledger ${canary}`)
  return root
}

it('a prepared proposer root contains no reserved canary and no evaluator paths', async () => {
  const base = await temp('alaira-d11-')
  const canary = `CANARY-${randomBytes(12).toString('hex')}`
  const evaluatorRoot = await evaluatorRootWithCanary(base, canary)
  expect(await findCanary(evaluatorRoot, canary)).toHaveLength(3)
  const prepared = await prepareProposerRoot({
    evaluatorRoot, proposerRoot: join(base, 'proposer'), editPolicy: policy, evidence: evidence('fix the format'),
    files: [
      file('userland/prompts/format.txt', 'be precise\n'),
      file('userland/skills/x.md', 'outside editable paths\n'),
      file('kernel/gate.ts', 'protected\n'),
    ],
  })
  expect(prepared.files).toEqual(['profile/userland/prompts/format.txt', 'evidence.json'])
  await assertCanaryAbsent(prepared.root, canary)
  expect(await readdir(prepared.root)).not.toContain('tasks')
  expect(await readdir(prepared.root)).not.toContain('ledger.sqlite')
  expect(await readdir(prepared.outputDir)).toHaveLength(0)
})

it('detects reserved content that leaks through the evidence', async () => {
  const base = await temp('alaira-d11-leak-')
  const canary = `CANARY-${randomBytes(12).toString('hex')}`
  const evaluatorRoot = await evaluatorRootWithCanary(base, canary)
  const prepared = await prepareProposerRoot({
    evaluatorRoot, proposerRoot: join(base, 'proposer'), editPolicy: policy, evidence: evidence(`copied ${canary}`), files: [],
  })
  expect(await findCanary(prepared.root, canary)).toEqual(['evidence.json'])
  await expect(assertCanaryAbsent(prepared.root, canary)).rejects.toThrow('canary')
})

it('refuses overlapping, relative or non-empty roots', async () => {
  const base = await temp('alaira-d11-overlap-')
  const evaluatorRoot = join(base, 'evaluator')
  await mkdir(evaluatorRoot)
  await expect(assertDisjointRoots(evaluatorRoot, join(evaluatorRoot, 'proposer'))).rejects.toThrow('overlap')
  await expect(assertDisjointRoots(join(base, 'p'), base)).rejects.toThrow('overlap')
  await expect(assertDisjointRoots('relative', base)).rejects.toThrow('absolute')
  const used = join(base, 'used')
  await mkdir(used)
  await writeFile(join(used, 'left-over'), 'x')
  await expect(prepareProposerRoot({ evaluatorRoot, proposerRoot: used, editPolicy: policy, evidence: evidence('x'), files: [] }))
    .rejects.toThrow('empty')
  await expect(findCanary(base, 'short')).rejects.toThrow('16')
})
