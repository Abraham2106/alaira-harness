/** Offline rehearsal of two rounds through the audited DSH entrypoint. Run from a built checkout on Node 24. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verifyMatrix } from '../../science/verify-matrix.mts'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'

const args = process.argv.slice(2)
const matrix = args.includes('--matrix')
assert.ok(args.every(arg => ['--control', '--meter', '--matrix'].includes(arg)) && (!matrix || args.length === 1),
  'Choose --matrix alone, or an optional combination of --control and --meter')
const root = resolve(import.meta.dirname, '../../..')
const template = JSON.parse(readFileSync(join(root, 'alaira/campanas/dsh-api-v1/mix-guarded-r1.json'), 'utf8'))
const parent = join(root, '.runtime')
mkdirSync(parent, { recursive: true })
const dir = mkdtempSync(join(parent, 'history-e2e-'))
const source = join(root, 'alaira-core/catalogs/agent-v1-mix')
const catalog = join(dir, 'catalog')
mkdirSync(catalog)
const split = splitTaskCatalog(loadTaskCatalog(source), { seed: template.run.partitionSeed })
// Keep the real reserved sets outside this plumbing test, even when the reduced catalog is split again.
const tasks = split.heldIn.tasks.filter(task => task.id.startsWith('ax-hop-')).slice(0, 3)
assert.equal(tasks.length, 3)
for (const { id } of tasks) copyFileSync(join(source, id + '.task.json'), join(catalog, id + '.task.json'))

const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const files = () => execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--',
  'alaira/science', 'alaira-core/hosts-patches', 'pnpm-lock.yaml', 'alaira-core/src', 'alaira/rsi-auditado.mts',
  'alaira/eficiencia/egress', 'alaira/eficiencia/testing', 'alaira/eficiencia/round',
  'alaira/campanas/dsh-api-v1/minimal', 'alaira/campanas/dsh-api-v1/harness-profile-components.json'], { cwd: root })
  .toString().split('\0').filter(Boolean)
const codeDigest = () => sha(JSON.stringify(files().sort().map(path => [path, sha(readFileSync(join(root, path)))])))
const arms = matrix ? ['00', '11', '10', '01'] : [(args.includes('--control') ? '0' : '1') + (args.includes('--meter') ? '1' : '0')]
const save = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data, null, 2) + '\n', { mode: 0o600, flag: 'wx' })
const plan = {
  version: 1, kind: 'scripted-loopback', arms, factors: ['history', 'meter'],
  primary: 'distinct edits per two proposals', secondary: ['prompt bytes', 'audited executions', 'simulated tokens'],
  expected: 'one edit without history, two with history, invariant to meter, no promotion',
  exclusion: 'none; any missing or invalid arm invalidates the comparison',
  node: process.version, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root }).toString().trim(),
  dirty: Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: root }).length),
  bridge: 'v2', code: codeDigest(), template: sha(JSON.stringify(template)),
  tasks: tasks.map(({ id }) => sha(readFileSync(join(catalog, id + '.task.json')))),
  loop: { maxRounds: 2, candidateCount: 1, tauPar: 2, costBudget: 10000 },
  partitionSeed: 'history-pilot', temperature: 0.7, seed: 'trial',
}
save('plan.json', plan)
const planDigest = sha(readFileSync(join(dir, 'plan.json')))
console.log('Rehearsal artifacts', dir)
console.log('Plan digest', planDigest)

function execute(arm: string) {
  const history = arm[0] === '1', meter = arm[1] === '1'
  const config = structuredClone(template)
  const work = join(dir, arm)
  mkdirSync(work)
  config.campaignId = 'history-e2e-' + arm
  config.roots = { evaluator: join(work, 'evaluator'), proposer: join(work, 'proposer') }
  config.gpu.lockPath = join(work, 'campaign.lock')
  config.loop = plan.loop
  config.run.catalogDirectory = catalog
  config.run.partitionSeed = plan.partitionSeed
  Object.assign(config.run.proposer, { history, meter, temperature: plan.temperature, seed: plan.seed })
  const path = join(work, 'config.json')
  save(arm + '/config.json', config)
  const result = spawnSync(process.execPath, [
    '--experimental-transform-types', '--no-warnings', 'alaira/rsi-auditado.mts', path,
  ], {
    cwd: root, encoding: 'utf8',
    env: {
      ...process.env, ALAIRA_ROOT: root, ALAIRA_BRIDGE: plan.bridge, ALAIRA_CAMPAIGN_REHEARSAL: '1', ALAIRA_MINIMAL_PERSONA: '1',
      ALAIRA_REHEARSAL_PATCH: '1', ALAIRA_REPLAY_JOURNAL: '', ALAIRA_EGRESS_BLOCK_DIAG: '',
    },
  })
  if (result.error) throw result.error
  writeFileSync(join(work, 'summary.json'), result.stdout, { mode: 0o600 })
  assert.equal(result.status, 0, 'audited rehearsal failed, inspect summary.json')
  const report = JSON.parse(result.stdout)
  assert.ok(report.rehearsal && report.rehearsalPatch && report.minimalPersona)
  assert.equal(report.outcome, 'decided')
  assert.equal(report.baseline.length, 2)
  assert.equal(report.candidates.length, 2)
  assert.equal(report.activeProfileChanged, false)
  assert.equal(report.decisions.length, 2)
  assert.deepEqual(report.promotions, [])
  for (const decision of report.decisions) {
    assert.equal(decision.decision, 'reject')
    assert.deepEqual(decision.reasonCodes, ['R1'])
  }
  for (const run of [...report.baseline, ...report.candidates]) {
    assert.equal(run.policyAuditComplete, true)
    for (const partition of ['heldIn', 'heldOut']) {
      assert.deepEqual(run.tasks[partition], { total: 1, auditComplete: 1, violations: 0, passed: 0 })
    }
  }
  const edits = report.candidates.map(({ candidateId }: { candidateId: string }) => {
    const path = join(config.roots.evaluator, 'campaigns', config.campaignId, 'proposals', candidateId + '.json')
    return JSON.parse(JSON.parse(readFileSync(path, 'utf8')).output).patches[0].content
  })
  assert.deepEqual(edits, [
    'Check the requested output format before answering.',
    history ? 'Verify the evidence before formatting the answer.' : 'Check the requested output format before answering.',
  ])
  assert.equal(report.cost.costComplete, true)
  assert.equal(report.cost.interrupted, false)
  assert.ok(Number.isSafeInteger(report.cost.spentCost) && report.cost.spentCost > 0 && report.cost.spentCost <= plan.loop.costBudget)
  assert.equal(report.probes.length, 2)
  for (const [i, probe] of report.probes.entries()) {
    assert.equal(probe.meterRound, meter ? i + 1 : null)
    assert.equal(probe.remainingRounds, meter ? 1 - i : null)
    assert.equal(probe.historySize, history ? i : null)
    assert.ok(Number.isSafeInteger(probe.bytes) && probe.bytes > 0)
  }
  return { arm, audited: 8, passed: 0, promoted: false, distinctEdits: new Set(edits).size,
    bytes: report.probes[0].bytes + report.probes[1].bytes, tokens: report.cost.spentCost }
}

const rows = []
for (const arm of arms) {
  try {
    const row = execute(arm)
    rows.push(row)
    console.log(row)
  } catch (error) {
    rows.push({ arm, failed: true })
    console.error('Invalid arm', arm, error instanceof Error ? error.name : 'error')
  }
}
const valid = rows.every(row => !('failed' in row)) && plan.code === codeDigest()
  && planDigest === sha(readFileSync(join(dir, 'plan.json')))
save('results.json', { planDigest, valid, rows })
assert.ok(valid, 'Incomplete study or modified inputs. Inspect the arm summaries.')
if (matrix) {
  const receipt = await verifyMatrix(dir, planDigest)
  save('verified.json', receipt)
  console.log('Descriptive contrasts', receipt.contrasts)
}
