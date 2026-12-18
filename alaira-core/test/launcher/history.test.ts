import { createHash } from 'node:crypto'
import { deepStrictEqual, throws } from 'node:assert/strict'
import { test } from 'node:test'
import { proposalHistory } from '../../src/launcher/history.ts'
import { digestPatches } from '../../src/loop/merge-plan.ts'
import type { JournalStepRecord } from '../../src/stores/journal-store.ts'

const patch = { relativePath: 'userland/prompts/base.txt', content: 'try this' }

function round(n: number, body = patch): JournalStepRecord[] {
  const candidateId = `demo-r${n}-c1`
  const diffDigest = createHash('sha256').update(JSON.stringify([body])).digest('hex')
  const row = (step: JournalStepRecord['step'], payload: Record<string, unknown>, offset: number) =>
    ({ step, payload, sequence: n * 4 + offset, roundNumber: n, campaignId: 'demo', at: '' })
  return [
    row('candidate_preflight', { candidateId, diffDigest, ok: true }, 0),
    row('candidate_evaluate', {
      candidateId, metrics: { heldIn: { meanP: 0.25 }, heldOut: { meanP: 0.97, trace: 'SECRET' } },
      observations: { sealed: 'SECRET' },
    }, 1),
    row('candidate_gate', { candidateId, decision: 'reject', reason: 'SECRET' }, 2),
    row('round_complete', { decision: 'kept' }, 3),
  ]
}

test('replay projects only completed prior edits and their held-in means', () => {
  const rows = [...round(1), ...round(2).slice(0, -1), ...round(3), ...round(4)]
  const replay = (steps: JournalStepRecord[]) => proposalHistory(steps, 'demo', 3, id => {
    deepStrictEqual(id, 'demo-r1-c1')
    return { ...patch, audit: 'SECRET' }
  })
  deepStrictEqual(replay(rows), [{ round: 1, candidate: 1, ...patch, score: 0.25, bytes: 8 }])
  deepStrictEqual(replay(JSON.parse(JSON.stringify(rows))), replay(rows))
  deepStrictEqual(proposalHistory(rows, 'other', 5, () => patch), [])
})

test('a changed proposal cannot reuse an evaluated score', () => {
  throws(() => proposalHistory(round(1), 'demo', 2, () => ({ ...patch, content: 'other' })), /digest mismatch/)
})

test('limit to the latest eight attempts and bound serialized UTF-8 bytes', () => {
  const edits = Array.from({ length: 10 }, (_, i) => ({ ...patch, content: 'edit ' + (i + 1) }))
  const rows = edits.flatMap((body, i) => round(i + 1, body))
  const byId = new Map(edits.map((body, i) => [`demo-r${i + 1}-c1`, body]))
  const history = proposalHistory(rows, 'demo', 11, id => byId.get(id)!)
  deepStrictEqual(history.map(x => x.round), [3,4,5,6,7,8,9,10])
  const large = { ...patch, content: 'á'.repeat(8192) }
  deepStrictEqual(proposalHistory(round(1, large), 'demo', 2, () => large), [])
})

test('oversized edits do not hide smaller prior results or expand the read budget', () => {
  const large = { ...patch, content: 'á'.repeat(8192) }
  const rows = Array.from({ length: 10 }, (_, i) => round(i + 1, i === 8 ? patch : large)).flat()
  let reads = 0
  const replay = proposalHistory(rows, 'demo', 11, id => {
    reads++
    return id === 'demo-r9-c1' ? patch : large
  })
  deepStrictEqual(replay, [{ round: 9, candidate: 1, ...patch, score: 0.25, bytes: 8 }])
  deepStrictEqual(reads, 8)
})

test('invalid historical pass rates never enter the next prompt', () => {
  for (const meanP of [-0.01, 1.01, Infinity, NaN, '0.5']) {
    const rows = round(1)
    const evaluation = rows[1]!
    rows[1] = { ...evaluation, payload: { ...evaluation.payload, metrics: { heldIn: { meanP } } } }
    deepStrictEqual(proposalHistory(rows, 'demo', 2, () => { throw new Error('unexpected read') }), [])
  }
})

test('compact equivalent history only after integrity verification and preserve conflicting scores', () => {
  const rows = [...round(1), ...round(2), ...round(3)]
  const first = rows[1]!
  rows[1] = { ...first, payload: { ...first.payload, metrics: { heldIn: { meanP: 0 } } } }
  const attempts = proposalHistory(rows, 'demo', 4, () => patch)
  deepStrictEqual(attempts.map(({ round, score }) => [round, score]), [[1, 0], [3, 0.25]])
  throws(() => proposalHistory(rows, 'demo', 4, id =>
    id === 'demo-r2-c1' ? { ...patch, content: 'tampered' } : patch), /digest mismatch/)
})

function measured(n: number, baseline: number, score: number) {
  const rows = round(n, { ...patch, content: 'edit-' + n })
  const metrics = (meanP: number) => ({ heldIn: { meanP }, heldOut: { meanP: 1 - meanP, note: 'SECRET' } })
  const evaluation = rows[1]!
  rows[1] = { ...evaluation, payload: { ...evaluation.payload, metrics: metrics(score) } }
  return [{ ...evaluation, step: 'evaluate' as const, payload: { metrics: metrics(baseline) } }, ...rows]
}

test('recall the greatest held-in gain beyond the recent window with at most eight verified reads', () => {
  const rows = [
    ...measured(1, 0.1, 0.6),
    ...measured(2, 0.94, 0.99),
    ...Array.from({ length: 9 }, (_, i) => measured(i + 3, 0.3, 0.3)).flat(),
    ...measured(12, 0, 1).slice(0, -1),
    ...measured(13, 0, 1),
  ]
  let reads = 0
  const load = (id: string) => {
    reads++
    return { ...patch, content: id.replace(/^demo-r(\d+)-c1$/, 'edit-$1') }
  }
  const attempts = proposalHistory(rows, 'demo', 13, load)
  deepStrictEqual(reads, 8)
  deepStrictEqual(attempts.map(x => x.round), [1, 5, 6, 7, 8, 9, 10, 11])
  deepStrictEqual(attempts[0], { round: 1, candidate: 1, baseline: 0.1, score: 0.6,
    relativePath: patch.relativePath, content: 'edit-1', bytes: 6 })
  deepStrictEqual(JSON.stringify(attempts).includes('SECRET'), false)
  throws(() => proposalHistory(rows, 'demo', 13, id => id === 'demo-r1-c1' ? patch : load(id)), /digest mismatch/)
})

test('a repeated edit on a different parent score is a distinct observation', () => {
  const rows = [...measured(1, 0, 0.25), ...measured(2, 0.5, 0.25)]
  const updated = rows.map(row => row.step !== 'candidate_preflight' ? row :
    { ...row, payload: { ...row.payload, diffDigest: createHash('sha256').update(JSON.stringify([patch])).digest('hex') } })
  deepStrictEqual(proposalHistory(updated, 'demo', 3, () => patch).map(x => x.baseline), [0, 0.5])
})

test('history carries held-in cost and bytes next to the score, and a deletion without content', () => {
  const skill = { relativePath: 'userland/skills/old-rule/SKILL.md', content: '', delete: true as const }
  const rows = round(1, skill)
  // History digests a deletion exactly as the loop does when it journals the candidate.
  const digest = digestPatches([skill])
  const evaluation = rows[1]!
  rows[1] = { ...evaluation, payload: { ...evaluation.payload, metrics: { heldIn: { meanP: 0.5, cost: 120 } } } }
  const baseline = { ...evaluation, step: 'evaluate' as const, payload: { metrics: { heldIn: { meanP: 0.5, cost: 150 } } } }
  const steps = [baseline, ...rows].map(row => row.step !== 'candidate_preflight' ? row : { ...row, payload: { ...row.payload, diffDigest: digest } })
  deepStrictEqual(proposalHistory(steps, 'demo', 2, () => skill), [{
    round: 1, candidate: 1, score: 0.5, baseline: 0.5, cost: 120, baselineCost: 150,
    relativePath: skill.relativePath, delete: true, bytes: 0,
  }])
  for (const cost of [-1, Infinity, '7']) {
    const bad = steps.map(row => row.step !== 'candidate_evaluate' ? row : { ...row, payload: { ...row.payload, metrics: { heldIn: { meanP: 0.5, cost } } } })
    deepStrictEqual(Object.hasOwn(proposalHistory(bad, 'demo', 2, () => skill)[0]!, 'cost'), false)
  }
})
