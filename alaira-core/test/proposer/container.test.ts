/**
 * ADR-D11 from inside the proposer container, with real stores: the reserved canary is in held-out and sealed tasks,
 * the ledger and the journal under the evaluator root; the container sees only the proposer root, cannot write it,
 * cannot reach the network, and the evaluator root does not exist in it. Runs when ALAIRA_EVAL_DOCKER/IMAGE are set.
 */
import { createHash, randomBytes } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import type { EditableProposerFile, ProposerDriverContext } from '../../src/proposer/contracts.ts'
import { validateDraft } from '../../src/proposer/draft.ts'
import { prepareProposerRoot } from '../../src/proposer/root.ts'
import { proposerContainerArgs, runProposerContainer } from '../../src/proposer/container.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { SelfImprovingJournal } from '../../src/loop/journal.ts'

const executable = process.env.ALAIRA_EVAL_DOCKER
const image = process.env.ALAIRA_EVAL_IMAGE
const docker = executable && image ? it : it.skip

const file = (relativePath: string, content: string): EditableProposerFile => ({
  relativePath, content, digest: createHash('sha256').update(content).digest('hex'),
})

// Runs inside the container: lists everything it can see under /proposer, probes writes, network and mounts.
const PROBE = `
const fs = require('node:fs'), net = require('node:net')
const seen = {}
const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = d + '/' + e.name; e.isDirectory() ? walk(p) : seen[p] = fs.readFileSync(p, 'utf8') } }
walk('/proposer')
let readOnly = false
try { fs.writeFileSync('/proposer/evil.txt', 'x') } catch (e) { readOnly = e.code === 'EROFS' || e.code === 'EACCES' }
let imageReadOnly = false
try { fs.writeFileSync('/etc/evil', 'x') } catch (e) { imageReadOnly = true }
fs.writeFileSync('/proposer/out/draft.json', JSON.stringify({ patches: [{ relativePath: 'userland/prompts/format.txt', content: 'be exact\\n',
  audit: { targetSignature: 'sig', surface: 'prompt', expectedEffect: 'held-in format tasks pass', regressionRisks: [] } }] }))
const mounts = fs.readFileSync('/proc/self/mountinfo', 'utf8')
const s = net.connect({ host: '1.1.1.1', port: 53, timeout: 2000 })
const done = network => { process.stdout.write(JSON.stringify({ seen, readOnly, imageReadOnly, network, mounts, evaluatorExists: fs.existsSync('/evaluator') })); process.exit(0) }
s.on('connect', () => done('open')); s.on('error', () => done('blocked')); s.on('timeout', () => done('blocked'))
`

docker('the proposer container sees only its root: no canary, no evaluator paths, no network, read-only inputs', async () => {
  const base = await mkdtemp(join(tmpdir(), 'alaira-d11-container-'))
  onTestFinished(() => rm(base, { recursive: true, force: true }))
  const canary = `CANARY-${randomBytes(12).toString('hex')}`
  const evaluatorRoot = join(base, `evaluator-${randomBytes(6).toString('hex')}`)
  for (const partition of ['held-out', 'sealed']) {
    await mkdir(join(evaluatorRoot, 'tasks', partition), { recursive: true })
    await writeFile(join(evaluatorRoot, 'tasks', partition, 'task.json'), JSON.stringify({ instruction: `solve ${canary}` }))
  }
  const ledger = await ExperimentLedger.open(join(evaluatorRoot, 'ledger.sqlite'), 16)
  onTestFinished(() => ledger.close())
  const journal = await SelfImprovingJournal.open(join(evaluatorRoot, 'journal.sqlite'))
  onTestFinished(() => journal.close())
  journal.appendStep('c1', 1, 'round_start', { roundId: canary })

  const context: ProposerDriverContext = {
    evidence: { groups: [], heldInTaskInstructions: [{ taskId: 'din-1', taskVersion: '1', instruction: 'format output' }] },
    editableFiles: [file('userland/prompts/format.txt', 'old\n')],
    editPolicy: { manifestId: 'm', manifestDigest: '0'.repeat(64), editablePaths: ['userland/prompts/'],
      fixedLoadout: { prompts: [], tools: [], guards: [] }, budget: { maxFilesChanged: 2, maxDiffBytes: 4096, maxFileBytes: 2048 } },
  }
  const prepared = await prepareProposerRoot({
    evaluatorRoot, proposerRoot: join(base, 'proposer'), files: context.editableFiles!, editPolicy: context.editPolicy, evidence: context.evidence,
  })
  const config = { executable: executable!, image: image! }
  const args = proposerContainerArgs(config, prepared, ['node', '-e', PROBE])
  for (const flag of ['--network=none', '--read-only', '--cap-drop=ALL', '--user=65534:65534']) expect(args).toContain(flag)

  const result = await runProposerContainer(config, prepared, ['node', '-e', PROBE], { timeoutMs: 60_000 })
  expect(result.interruption).toBe(null)
  expect(result.exitCode).toBe(0)
  const probe = JSON.parse(result.stdout) as { seen: Record<string, string>, readOnly: boolean, imageReadOnly: boolean, network: string, mounts: string, evaluatorExists: boolean }
  // Listed before the draft is written: the root holds only the projection and the evidence.
  expect(Object.keys(probe.seen).sort()).toEqual(['/proposer/evidence.json', '/proposer/profile/userland/prompts/format.txt'])
  expect(Object.values(probe.seen).some(text => text.includes(canary))).toBe(false)
  expect(probe.readOnly).toBe(true)
  expect(probe.imageReadOnly).toBe(true)
  expect(probe.network).toBe('blocked')
  expect(probe.evaluatorExists).toBe(false)
  expect(probe.mounts.includes(basename(evaluatorRoot))).toBe(false)
  for (const text of [result.stdout, ...Object.values(result.output)]) expect(text.includes(canary)).toBe(false)

  const patches = validateDraft(result.output['draft.json'], context)
  expect(patches.map(patch => patch.relativePath)).toEqual(['userland/prompts/format.txt'])
})

it('proposer container arguments refuse unpinned images and relative executables', async () => {
  const base = await mkdtemp(join(tmpdir(), 'alaira-d11-args-'))
  onTestFinished(() => rm(base, { recursive: true, force: true }))
  await mkdir(join(base, 'evaluator'))
  const prepared = await prepareProposerRoot({ evaluatorRoot: join(base, 'evaluator'), proposerRoot: join(base, 'proposer'), files: [],
    editPolicy: { manifestId: 'm', manifestDigest: '0'.repeat(64), editablePaths: [], fixedLoadout: { prompts: [], tools: [], guards: [] },
      budget: { maxFilesChanged: 1, maxDiffBytes: 1, maxFileBytes: 1 } }, evidence: { groups: [] } })
  expect(() => proposerContainerArgs({ executable: 'docker', image: `sha256:${'0'.repeat(64)}` }, prepared, ['true'])).toThrow('pinned')
  expect(() => proposerContainerArgs({ executable: process.execPath, image: 'node:latest' }, prepared, ['true'])).toThrow('pinned')
  const args = proposerContainerArgs({ executable: process.execPath, image: `sha256:${'0'.repeat(64)}` }, prepared, ['true'])
  expect(args.filter(arg => arg.startsWith('type=bind'))).toHaveLength(2)
  expect(args.find(arg => arg.includes('target=/proposer,'))?.endsWith(',readonly')).toBe(true)
})
