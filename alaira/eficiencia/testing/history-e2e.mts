/** Offline rehearsal of two rounds through the audited DSH entrypoint. Run from a built checkout on Node 24. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'

// Run twice with independent roots, once with --control to withhold prior outcomes.
const history = !process.argv.includes('--control')
const root = resolve(import.meta.dirname, '../../..')
const config = JSON.parse(readFileSync(join(root, 'alaira/campanas/dsh-api-v1/mix-guarded-r1.json'), 'utf8'))
const parent = join(root, '.runtime')
mkdirSync(parent, { recursive: true })
const dir = mkdtempSync(join(parent, 'history-e2e-'))
const source = join(root, 'alaira-core/catalogs/agent-v1-mix')
const catalog = join(dir, 'catalog')
mkdirSync(catalog)
const split = splitTaskCatalog(loadTaskCatalog(source), { seed: config.run.partitionSeed })
// Keep the real reserved sets outside this plumbing test, even when the reduced catalog is split again.
const tasks = split.heldIn.tasks.filter(task => task.id.startsWith('ax-hop-')).slice(0, 3)
assert.equal(tasks.length, 3)
for (const { id } of tasks) copyFileSync(join(source, id + '.task.json'), join(catalog, id + '.task.json'))

config.campaignId = 'history-e2e'
config.roots = { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') }
config.gpu.lockPath = join(dir, 'campaign.lock')
config.loop = { maxRounds: 2, candidateCount: 1, tauPar: 2 }
config.run.catalogDirectory = catalog
config.run.partitionSeed = 'history-pilot'
Object.assign(config.run.proposer, { history, temperature: 0.7, seed: 'trial' })
const path = join(dir, 'config.json')
writeFileSync(path, JSON.stringify(config, null, 2), { mode: 0o600 })
const result = spawnSync(process.execPath, [
  '--experimental-transform-types', '--no-warnings', 'alaira/rsi-auditado.mts', path,
], {
  cwd: root, encoding: 'utf8',
  env: {
    ...process.env, ALAIRA_ROOT: root, ALAIRA_CAMPAIGN_REHEARSAL: '1', ALAIRA_MINIMAL_PERSONA: '1',
    ALAIRA_REHEARSAL_PATCH: '1', ALAIRA_REPLAY_JOURNAL: '', ALAIRA_EGRESS_BLOCK_DIAG: '',
  },
})
if (result.error) throw result.error
writeFileSync(join(dir, 'summary.json'), result.stdout, { mode: 0o600 })
console.log('Rehearsal artifacts', dir)
assert.equal(result.status, 0, 'audited rehearsal failed, inspect summary.json')
const report = JSON.parse(result.stdout)
assert.ok(report.rehearsal && report.rehearsalPatch && report.minimalPersona)
assert.equal(report.outcome, 'decided')
assert.equal(report.baseline.length, 2)
assert.equal(report.candidates.length, 2)
assert.equal(report.activeProfileChanged, false)
assert.equal(report.decisions.length, 2)
for (const decision of report.decisions) assert.deepEqual(decision.reasonCodes, ['R1'])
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
console.log({ history, audited: 8, distinctEdits: new Set(edits).size, promoted: false })
