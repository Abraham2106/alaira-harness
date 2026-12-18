/**
 * Gate gamma-4 through `alaira run` (MOCK: scripted evaluator and proposer, no model). `gate.kappa` must reach the
 * campaign's gate, the run manifest and the host's profile-size hook, or a launched campaign silently stays gamma-3.
 */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { readRunManifest } from '../../src/events/manifest.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { NOISY, skill, world, type WorldOptions } from './proposer-surfaces-fixture.ts'

function temp(): string {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-gate-kappa-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

const audit = { targetSignature: 'simplify', surface: 'skill', expectedEffect: 'same result, fewer bytes', regressionRisks: [] }
/** The candidate shortens the skill but keeps the marker that fails the tasks: same score, same metered cost, fewer bytes. */
const options = (gate: Readonly<Record<string, unknown>>): WorldOptions => ({
  loop: { maxRounds: 1, candidateCount: 1, tauPar: 3 },
  proposer: { kind: 'scripted' }, gate,
  baseFiles: { [NOISY]: skill('noisy-notes', 'noise-marker: answer at length.') },
  candidates: [[{ relativePath: NOISY, content: skill('noisy-notes', 'noise-marker.'), audit }]],
})

async function candidateEntry(evaluatorRoot: string) {
  const ledger = await ExperimentLedger.open(join(evaluatorRoot, 'ledger.sqlite'), 100_000)
  try {
    const rows = ledger.read().flatMap(row => row.payload.kind === 'candidate' && row.payload.entry.candidateId === 'surfaces-pilot-r1-c1'
      ? [row.payload.entry] : [])
    expect(rows).toHaveLength(1)
    return rows[0]!
  } finally { ledger.close() }
}

it('passes gate.kappa to the gate, the run manifest and the host size hook, and refuses a changed gate on resume', async () => {
  // Gamma-3: no rise, so R1 rejects the smaller profile, and the manifest has no kappa.
  const gamma3 = world(temp(), options({ rho: 0.1 }))
  const kept = await gamma3.run()
  expect(kept.result.summaries.map(row => row.decision)).toEqual(['kept'])
  expect(Object.hasOwn((await readRunManifest(join(kept.campaignDir, 'manifest.json')))!.gate, 'kappa')).toBe(false)
  expect(await candidateEntry(gamma3.roots.evaluator)).toMatchObject({ decision: 'reject', gateVersion: 'gamma-3', reasonCodes: ['R1'] })

  // Gamma-4: the same candidate is accepted as simpler, which only the host's archive sizes can show.
  const dir = temp()
  const gamma4 = world(dir, options({ rho: 0.1, kappa: 0.1 }))
  const promoted = await gamma4.run()
  expect(promoted.result.summaries.map(row => row.decision)).toEqual(['promoted'])
  expect((await readRunManifest(join(promoted.campaignDir, 'manifest.json')))!.gate).toMatchObject({ rho: 0.1, kappa: 0.1 })
  const entry = await candidateEntry(gamma4.roots.evaluator)
  expect(entry).toMatchObject({ decision: 'accept', gateVersion: 'gamma-4', acceptBasis: 'simpler-or-cheaper' })
  const evidence = entry.gateEvidence!
  expect(evidence.candidateCost).toEqual(evidence.baselineCost)
  expect(evidence.baselineProfileBytes! - evidence.candidateProfileBytes!)
    .toBe(Buffer.byteLength('noise-marker: answer at length.') - Buffer.byteLength('noise-marker.'))

  // The recorded campaign keeps its gate: a different kappa, or none, is refused before anything runs.
  for (const gate of [{ rho: 0.1, kappa: 0.2 }, { rho: 0.1 }]) {
    await expect(world(dir, options(gate)).run()).rejects.toThrow('configuration changed since campaign start')
  }
  expect((await world(dir, options({ rho: 0.1, kappa: 0.1 })).run()).manifestDigest).toBe(promoted.manifestDigest)
})
