/** Check a complete scripted block against the original plan, journals and SQLite observations. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { readRunManifest } from '../../alaira-core/src/events/manifest.ts'
import { SelfImprovingJournal } from '../../alaira-core/src/loop/journal.ts'
import { digestPatches } from '../../alaira-core/src/loop/merge-plan.ts'
import { loadTaskCatalog } from '../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../alaira-core/src/tasks/partitions.ts'
import { campaignResult } from '../eficiencia/round/campaign-result.ts'
import { loopbackRoutePatch } from '../eficiencia/round/environment.ts'
import { contrasts } from './contrast.mjs'

function query(path: string, sql: string) {
  const db = new DatabaseSync(path, { readOnly: true })
  try { return db.prepare(sql).all() } finally { db.close() }
}
const json = (path: string) => JSON.parse(readFileSync(path, 'utf8'))
const hash = (path: string) => createHash('sha256').update(readFileSync(path)).digest('hex')

export async function verifyMatrix(dir: string, digest: string) {
  const planPath = join(dir, 'plan.json')
  assert.equal(hash(planPath), digest, 'plan digest mismatch')
  const plan = json(planPath)
  const results = json(join(dir, 'results.json'))
  assert.equal(results.planDigest, digest)
  assert.equal(results.valid, true)
  assert.equal(plan.version, 1)
  assert.equal(plan.kind, 'scripted-loopback')
  assert.deepEqual(plan.arms, ['00', '11', '10', '01'])
  assert.deepEqual(plan.factors, ['history', 'meter'])
  const catalogDir = join(dir, 'catalog')
  assert.deepEqual(readdirSync(catalogDir).map(file => hash(join(catalogDir, file))).sort(), [...plan.tasks].sort())
  const catalog = loadTaskCatalog(catalogDir)
  const split = splitTaskCatalog(catalog, { seed: plan.partitionSeed })
  let reference
  const rows = []
  for (const arm of plan.arms) {
    const id = 'history-e2e-' + arm
    const work = join(dir, arm)
    const campaign = join(work, 'evaluator', 'campaigns', id)
    const manifest = await readRunManifest(join(campaign, 'manifest.json'))
    assert.ok(manifest?.proposer)
    const { campaignId, createdAt, evaluator, proposer, ...shared } = manifest
    const { history, meter, ...sampling } = proposer
    assert.equal(campaignId, id)
    assert.equal(history, arm[0] === '1')
    assert.equal(meter, arm[1] === '1')
    assert.equal(sampling.seed, plan.seed)
    assert.equal(sampling.temperature, plan.temperature)
    assert.equal(shared.core.commit, plan.revision.slice(0, 12))
    assert.match(shared.core.sourceDigest ?? '', /^[a-f0-9]{64}$/)
    assert.deepEqual(shared.loop, plan.loop)
    assert.deepEqual(shared.tasks, { catalogHash: catalog.hash, splitsHash: split.splitsHash, partitionSeed: plan.partitionSeed })
    // SDK fingerprints bind absolute paths. Check each locally, then compare the overlays across arms.
    const overlay = hash(join(campaign, 'gateway/evaluation-context.yml'))
    const comparable = { shared, sampling, overlay, version: evaluator.version }
    reference ??= comparable
    assert.deepEqual(comparable, reference)
    for (const route of ['capture', 'live']) {
      const text = readFileSync(join(campaign, 'gateway', route + '.route.yml'), 'utf8')
      const url = text.match(/baseURL: "(http:\/\/127\.0\.0\.1:\d+\/v1)"/)?.[1]
      assert.ok(url)
      assert.equal(text, loopbackRoutePatch(url, shared.model.model))
    }

    const summary = json(join(work, 'summary.json'))
    assert.deepEqual([summary.rehearsal, summary.rehearsalPatch, summary.minimalPersona], [true, true, true])
    for (const entries of [summary.baseline, summary.candidates, summary.decisions]) assert.equal(entries.length, 2)
    assert.equal(summary.error, undefined)
    assert.equal(summary.interruption, undefined)
    assert.equal(summary.campaignId, id)
    assert.equal(summary.activeProfileChanged, false)
    assert.equal(summary.profileBefore, shared.profile.baseDigest)
    assert.equal(summary.profileAfter, summary.profileBefore)
    assert.deepEqual(summary.promotions, [])
    const steps = await SelfImprovingJournal.readSnapshot(join(campaign, 'journal.sqlite'))
    assert.ok(steps.every(row => row.campaignId === id && row.step !== 'promote'))
    const payloads = (name: string): Record<string, any>[] => steps.filter(row => row.step === name).map(row => row.payload)
    assert.deepEqual(payloads('round_complete').map(row => row.decision), ['kept', 'kept'])
    assert.equal(steps.at(-1)!.step, 'campaign_stop')
    assert.equal(steps.at(-1)!.payload.reason, 'tau_par')
    assert.equal(summary.stopReason, 'tau_par')
    const result = campaignResult(steps, summary.stopReason)
    assert.equal(result.outcome, 'decided')
    assert.equal(summary.outcome, result.outcome)
    assert.deepEqual(summary.cost, result.cost)
    assert.ok(result.cost && result.cost.spentCost <= plan.loop.costBudget)

    const observations = query(join(campaign, 'evidence.sqlite'),
      'SELECT evaluation_id, partition_name, task_id, status, state, policy_audit FROM observations')
    assert.equal(observations.length, 8)
    const evaluations = [...payloads('evaluate'), ...payloads('candidate_evaluate')]
    assert.equal(new Set(evaluations.map(row => row.evaluationId)).size, 4)
    assert.equal(evaluations.length, 4)
    const reports = [...summary.baseline, ...summary.candidates]
    for (const [index, evaluation] of evaluations.entries()) {
      const report = reports[index]
      assert.equal(report.policyAuditComplete, true)
      assert.deepEqual(report.cost, evaluation.cost)
      assert.deepEqual(report.executions, evaluation.executions)
      assert.equal(report.candidateId, evaluation.candidateId)
      assert.equal(evaluation.policyAuditComplete, true)
      const observed = observations.filter(row => row.evaluation_id === evaluation.evaluationId)
      for (const name of ['heldIn', 'heldOut'] as const) {
        const row = observed.find(entry => entry.partition_name === name)
        assert.equal(row?.task_id, split[name].tasks[0]!.id)
        assert.equal(row?.state, 'completed')
        assert.deepEqual(report.tasks[name], { total: 1, passed: 0, auditComplete: 1, violations: 0 })
        assert.equal(row?.status, 'fail')
        assert.deepEqual(JSON.parse(String(row?.policy_audit)), { state: 'complete', violations: 0 })
      }
    }
    for (const row of payloads('evaluate')) {
      assert.equal(row.comparison.evaluatorDigest, evaluator.fingerprint)
      assert.equal(row.comparison.planDigest, shared.plan.planDigest)
    }
    const candidates = [1, 2].map(round => id + '-r' + round + '-c1')
    for (const step of ['candidate_preflight', 'candidate_evaluate', 'candidate_gate']) {
      assert.deepEqual(payloads(step).map(row => row.candidateId), candidates)
    }
    const edits = candidates.map((candidateId, i) => {
      const gate = payloads('candidate_gate')[i]
      assert.equal(gate.decision, 'reject')
      assert.deepEqual(gate.reasonCodes, ['R1'])
      assert.deepEqual(summary.decisions[i], { candidateId, decision: gate.decision, reasonCodes: gate.reasonCodes })
      const proposal = json(join(campaign, 'proposals', candidateId + '.json'))
      const { patches } = JSON.parse(proposal.output)
      assert.equal(patches.length, 1)
      const preflight = payloads('candidate_preflight')[i]
      assert.equal(preflight.ok, true)
      assert.equal(preflight.diffDigest, digestPatches(patches))
      return preflight.diffDigest
    })
    assert.equal(new Set(edits).size, history ? 2 : 1)
    assert.equal(summary.probes.length, 2)
    let bytes = 0
    for (const [i, probe] of summary.probes.entries()) {
      assert.equal(probe.historySize, history ? i : null)
      assert.equal(probe.meterRound, meter ? i + 1 : null)
      assert.equal(probe.remainingRounds, meter ? 1 - i : null)
      assert.ok(Number.isSafeInteger(probe.bytes) && probe.bytes > 0)
      bytes += probe.bytes
    }
    rows.push({ arm, audited: observations.length, passed: 0, promoted: false,
      distinctEdits: new Set(edits).size, bytes, tokens: result.cost.spentCost })
  }
  assert.deepEqual(results.rows, rows)
  return { kind: plan.kind, revision: plan.revision, planDigest: digest, rows, contrasts: contrasts(rows) }
}

if (import.meta.main) {
  const [dir, digest] = process.argv.slice(2)
  assert.ok(dir && digest, 'Expected directory and original plan SHA-256')
  console.log(JSON.stringify(await verifyMatrix(resolve(dir), digest), null, 2))
}
