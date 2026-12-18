/**
 * Gate gamma-4 through the campaign loop (MOCK: scripted outcomes and costs, no model). Opt-in with `kappa`: R1 also
 * accepts a candidate whose pass rates do not drop when it is cheaper by the margin or its stored profile is smaller,
 * R3 stays anchored to the campaign's first baseline, and a recorded campaign never changes gate version on resume.
 */
import { createHash } from 'node:crypto'
import { expect, it } from '../harness.ts'
import { recordHostileAction, runSelfImprovingCampaign, type MergePatch, type SelfImprovingCampaignDeps } from '../../src/loop/index.ts'
import { ProposerAdapterError } from '../../src/proposer/index.ts'
import type { GateConfig } from '../../src/gate/gate.ts'
import { ExperimentLedger } from '../../src/ledger/ledger.ts'
import { latestVerifiedPromotion, reconcileRollbackWithLedger, rollbackAfterGateRegression } from '../../src/gate/index.ts'
import {
  BASE_PATH, BASE_PROMPT, gateCampaignDeps, openGateWorld, ownedTemp, zero,
  type GateCampaignOptions, type GateWorld, type ScriptedOutcome,
} from './gate-campaign-fixture.ts'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const patch = (name: string, content = `${name}\n`): MergePatch => ({ relativePath: `userland/prompts/${name}.txt`, content })
/** Replaces the base prompt with fewer bytes, so the stored profile shrinks. */
const shrink = (content = 'short\n'): MergePatch => ({ relativePath: BASE_PATH, content })
const GAMMA4 = { rho: 0.1, kappa: 0.1 } as const
const ROOT: ScriptedOutcome = { heldIn: 0.5, heldOut: 0.5, cost: 160 }

/** Outcome by the scripted marker each patch carries in its content. */
function byContent(table: Readonly<Record<string, ScriptedOutcome>>) {
  return (patches: readonly MergePatch[]): ScriptedOutcome => {
    const key = patches.map(row => row.content.trim()).join('+')
    const outcome = table[key]
    if (outcome === undefined) throw new Error(`fixture: no outcome for ${key}`)
    return outcome
  }
}

type Options = Omit<GateCampaignOptions, 'campaignId' | 'gateConfig'> & Partial<Pick<GateCampaignOptions, 'gateConfig'>>
const run = (world: GateWorld, campaignId: string, options: Options) =>
  runSelfImprovingCampaign(gateCampaignDeps(world, { campaignId, gateConfig: GAMMA4, ...options }))

function candidateRow(world: GateWorld, candidateId: string) {
  const row = world.ledger.read().find(record => record.payload.kind === 'candidate' && record.payload.entry.candidateId === candidateId)
  if (row?.payload.kind !== 'candidate') throw new Error(`missing ledger row for ${candidateId}`)
  return row.payload.entry
}

function gateSteps(world: GateWorld, campaignId: string) {
  return world.journal.readSteps().filter(row => row.campaignId === campaignId && row.step === 'candidate_gate')
}

it('accepts an equal-score cheaper candidate as simpler-or-cheaper and records why', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-cheaper-'), ROOT)
  const result = await run(world, 'g4-cheaper', {
    candidateCount: 1, maxRounds: 1, tauPar: 5, propose: () => [patch('cheaper')],
    outcome: byContent({ cheaper: { heldIn: 0.5, heldOut: 0.5, cost: 144 } }),
  })
  expect(result.summaries.map(row => row.decision)).toEqual(['promoted'])
  const entry = candidateRow(world, 'g4-cheaper-r1-c1')
  expect(entry).toMatchObject({ decision: 'accept', gateVersion: 'gamma-4', acceptBasis: 'simpler-or-cheaper', reasonCodes: [] })
  expect(entry.gateEvidence).toEqual({
    baselineCost: { total: 160, complete: true }, candidateCost: { total: 144, complete: true }, costAnchor: { total: 160, complete: true },
  })
  const mark = world.ledger.read().find(row => row.payload.kind === 'verification-mark')
  expect(mark?.payload.kind === 'verification-mark' && mark.payload.mark.gateVersion).toBe('gamma-4')
  expect(gateSteps(world, 'g4-cheaper')[0]?.payload).toMatchObject({ gateVersion: 'gamma-4', acceptBasis: 'simpler-or-cheaper' })
  // The intent and every round pin the gamma-4 policy, which hashes kappa; gamma-3 never wrote these fields.
  const policyDigest = sha256(JSON.stringify({
    version: 'gamma-4', rho: 0.1, r2AuditCoverage: undefined, C1: false, C4: false, skipR2Only: false, skipR3Only: false, kappa: 0.1,
  }))
  const steps = world.journal.readSteps()
  expect(steps.find(row => row.step === 'promotion_intent')?.payload).toMatchObject({ gateVersion: 'gamma-4', policyDigest })
  expect(steps.find(row => row.step === 'round_start')?.payload.gate).toEqual({ version: 'gamma-4', policyDigest })
  expect(latestVerifiedPromotion(world.ledger)?.entry.acceptBasis).toBe('simpler-or-cheaper')
})

it('rejects an equal-score candidate that is more expensive or cheaper by less than kappa', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-pricier-'), ROOT)
  const result = await run(world, 'g4-pricier', {
    candidateCount: 2, maxRounds: 1, tauPar: 5, profileBytes: true,
    propose: () => [patch('pricier'), patch('marginal')],
    outcome: byContent({ pricier: { heldIn: 0.5, heldOut: 0.5, cost: 170 }, marginal: { heldIn: 0.5, heldOut: 0.5, cost: 145 } }),
  })
  expect(result.summaries.map(row => row.decision)).toEqual(['kept'])
  for (const id of ['g4-pricier-r1-c1', 'g4-pricier-r1-c2']) {
    const entry = candidateRow(world, id)
    expect(entry).toMatchObject({ decision: 'reject', gateVersion: 'gamma-4', reasonCodes: ['R1'] })
    expect(entry.acceptBasis).toBeUndefined()
    // Both added a file, so neither is smaller; the sizes are recorded with the costs.
    expect(entry.gateEvidence?.candidateProfileBytes).toBeGreaterThan(entry.gateEvidence?.baselineProfileBytes ?? Infinity)
  }
  expect(candidateRow(world, 'g4-pricier-r1-c2').gateEvidence?.candidateCost).toEqual({ total: 145, complete: true })
})

it('rejects any pass-rate drop on held-in or held-out, however much cheaper or smaller', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-drop-'), ROOT)
  await run(world, 'g4-drop', {
    candidateCount: 2, maxRounds: 1, tauPar: 5, profileBytes: true,
    propose: () => [shrink('in drop\n'), shrink('out drop\n')],
    outcome: byContent({ 'in drop': { heldIn: 0.45, heldOut: 0.6, cost: 40 }, 'out drop': { heldIn: 0.6, heldOut: 0.45, cost: 40 } }),
  })
  for (const id of ['g4-drop-r1-c1', 'g4-drop-r1-c2']) {
    const entry = candidateRow(world, id)
    expect(entry).toMatchObject({ decision: 'reject', reasonCodes: ['R1'] })
    expect(entry.gateEvidence?.candidateProfileBytes).toBeLessThan(entry.gateEvidence?.baselineProfileBytes ?? 0)
  }
})

it('accepts a smaller profile at equal score and cost as simpler', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-simpler-'), ROOT)
  const result = await run(world, 'g4-simpler', {
    candidateCount: 1, maxRounds: 1, tauPar: 5, profileBytes: true, propose: () => [shrink()],
    outcome: byContent({ short: { heldIn: 0.5, heldOut: 0.5, cost: 160 } }),
  })
  expect(result.summaries.map(row => row.decision)).toEqual(['promoted'])
  const entry = candidateRow(world, 'g4-simpler-r1-c1')
  expect(entry).toMatchObject({ decision: 'accept', acceptBasis: 'simpler-or-cheaper' })
  expect(entry.gateEvidence).toMatchObject({
    baselineProfileBytes: Buffer.byteLength(BASE_PROMPT), candidateProfileBytes: Buffer.byteLength('short\n'),
    candidateCost: { total: 160, complete: true },
  })
  // Without the host's size, the same candidate has neither a gain nor a cost margin.
  const blind = await openGateWorld(await ownedTemp('alaira-gamma4-blind-'), ROOT)
  await run(blind, 'g4-blind', {
    candidateCount: 1, maxRounds: 1, tauPar: 5, propose: () => [shrink()],
    outcome: byContent({ short: { heldIn: 0.5, heldOut: 0.5, cost: 160 } }),
  })
  expect(candidateRow(blind, 'g4-blind-r1-c1').reasonCodes).toEqual(['R1'])
})

/** Each round's gain also costs 10% more than the round before it: 100, 110, 121. */
const CLIMB: Readonly<Record<number, readonly MergePatch[]>> = { 1: [patch('step-1')], 2: [patch('step-2')], 3: [patch('step-3')] }
const climbOutcome = byContent({
  'step-1': { heldIn: 0.55, heldOut: 0.55, cost: 110 },
  'step-2': { heldIn: 0.6, heldOut: 0.6, cost: 121 },
  'step-3': { heldIn: 0.65, heldOut: 0.65, cost: 133 },
})

it('anchors R3 to the first baseline across promotions and restarts, where gamma-3 compounds', async () => {
  const start: ScriptedOutcome = { heldIn: 0.5, heldOut: 0.5, cost: 100 }
  const compounding = await openGateWorld(await ownedTemp('alaira-gamma3-compound-'), start)
  const gamma3 = await run(compounding, 'g3-climb', {
    gateConfig: { rho: 0.1 }, candidateCount: 1, maxRounds: 3, tauPar: 5, propose: round => CLIMB[round] ?? [], outcome: climbOutcome,
  })
  // Gamma-3: each ceiling is 1.1 times the last promoted cost, so 133 > 1.1 * 100 still passes in round 3.
  expect(gamma3.summaries.map(row => row.decision)).toEqual(['promoted', 'promoted', 'promoted'])

  const anchored = await openGateWorld(await ownedTemp('alaira-gamma4-anchor-'), start)
  const first = await run(anchored, 'g4-climb', {
    candidateCount: 1, maxRounds: 1, tauPar: 5, propose: round => CLIMB[round] ?? [], outcome: climbOutcome,
  })
  expect(first.summaries.map(row => row.decision)).toEqual(['promoted'])
  // A new process: the anchor comes back from the journal's first baseline, not from the promoted profile's cost.
  const resumed = await run(anchored, 'g4-climb', {
    candidateCount: 1, maxRounds: 2, tauPar: 5, propose: round => CLIMB[round] ?? [], outcome: climbOutcome,
  })
  expect(resumed.summaries.map(row => row.decision)).toEqual(['kept'])
  const entry = candidateRow(anchored, 'g4-climb-r2-c1')
  expect(entry).toMatchObject({ decision: 'reject', reasonCodes: ['R3'] })
  expect(entry.gateEvidence).toMatchObject({ baselineCost: { total: 110 }, costAnchor: { total: 100 }, candidateCost: { total: 121 } })
})

it('reads, resumes and rolls back a ledger that mixes gamma-3 and gamma-4 campaigns', async () => {
  const root = await ownedTemp('alaira-gamma-mixed-')
  const world = await openGateWorld(root, ROOT)
  const outcome = byContent({
    gain: { heldIn: 0.6, heldOut: 0.6, cost: 160 },
    cheaper: { heldIn: 0.6, heldOut: 0.6, cost: 120 },
    // Equal to the gamma-4 profile's score and cheaper by a sixth: gamma-3 still rejects it.
    'cheap 3': { heldIn: 0.6, heldOut: 0.6, cost: 100 },
  })
  const gamma3 = { gateConfig: { rho: 0.1 }, candidateCount: 1, tauPar: 5, propose: () => [patch('gain')], outcome } as const
  expect((await run(world, 'mix-g3', { ...gamma3, maxRounds: 1 })).summaries.map(row => row.decision)).toEqual(['promoted'])
  const afterGamma3 = world.pointer.readCurrent()!
  const g4 = { candidateCount: 1, tauPar: 5, propose: () => [patch('cheaper')], outcome } as const
  expect((await run(world, 'mix-g4', { ...g4, maxRounds: 1 })).summaries.map(row => row.decision)).toEqual(['promoted'])
  const afterGamma4 = world.pointer.readCurrent()!
  expect(afterGamma4.revertDigest).toBe(afterGamma3.profileDigest)

  // A fresh reader parses every row of both versions, and the latest promotion is the gamma-4 one.
  const reopened = await ExperimentLedger.open(`${root}/ledger.sqlite`, 512)
  try {
    const versions = reopened.read().map(row => row.payload.kind === 'candidate' ? row.payload.entry.gateVersion : row.payload.mark.gateVersion)
    expect(versions).toEqual(['gamma-3', 'gamma-3', 'gamma-4', 'gamma-4'])
    expect(latestVerifiedPromotion(reopened)?.profileDigest).toBe(afterGamma4.profileDigest)
  } finally { reopened.close() }

  // Each campaign resumes under the version it recorded and keeps writing it.
  await run(world, 'mix-g3', { ...gamma3, maxRounds: 2, propose: () => [patch('cheap-3', 'cheap 3\n')] })
  expect(candidateRow(world, 'mix-g3-r2-c1')).toMatchObject({ gateVersion: 'gamma-3', reasonCodes: ['R1'] })
  expect(candidateRow(world, 'mix-g3-r2-c1').gateEvidence).toBeUndefined()

  // Roll the gamma-4 promotion back to the gamma-3 profile and its gamma-3 mark.
  const rolled = await rollbackAfterGateRegression(world.ledger, world.pointer, {
    roundId: 'mix-g4-r1', candidateId: 'mix-g4-r1-c1', diffDigest: zero,
    auditRecord: candidateRow(world, 'mix-g4-r1-c1').auditRecord,
    partitionMetrics: { heldIn: { meanP: 0.6, cost: 30, violations: 0 }, heldOut: { meanP: 0.6, cost: 30, violations: 0 } },
    driverVersion: '1.0.0', driverFingerprint: zero, seeds: { heldIn: zero, heldOut: zero, sealed: zero },
    reasonCodes: ['scripted-regression'], sealedPartitionConsumed: false,
  }, world.store)
  expect(rolled.pointer.profileDigest).toBe(afterGamma3.profileDigest)
  expect(rolled.pointer.markDigest).toBe(afterGamma3.markDigest)
  expect((await reconcileRollbackWithLedger(world.ledger, world.pointer, world.store))?.pointer.profileDigest).toBe(afterGamma3.profileDigest)
  expect((await run(world, 'mix-g4', { ...g4, maxRounds: 2 })).stopReason).toBe('rolled_back')
})

it('never switches the gate version or policy of a recorded campaign on resume', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma-pin-'), ROOT)
  const options = { candidateCount: 1, tauPar: 5, propose: () => [patch('same')], outcome: byContent({ same: ROOT }) } as const
  await run(world, 'pin-g3', { ...options, gateConfig: { rho: 0.1 }, maxRounds: 1 })
  await expect(run(world, 'pin-g3', { ...options, maxRounds: 2 })).rejects.toThrow('campaign-gate-policy-changed')
  await run(world, 'pin-g4', { ...options, maxRounds: 1 })
  await expect(run(world, 'pin-g4', { ...options, gateConfig: { rho: 0.1 }, maxRounds: 2 })).rejects.toThrow('campaign-gate-policy-changed')
  await expect(run(world, 'pin-g4', { ...options, gateConfig: { rho: 0.1, kappa: 0.2 }, maxRounds: 2 }))
    .rejects.toThrow('campaign-gate-policy-changed')
  // Unchanged configurations resume and keep their own version.
  await run(world, 'pin-g3', { ...options, gateConfig: { rho: 0.1 }, maxRounds: 2 })
  await run(world, 'pin-g4', { ...options, maxRounds: 2 })
  expect(candidateRow(world, 'pin-g3-r2-c1').gateVersion).toBe('gamma-3')
  expect(candidateRow(world, 'pin-g4-r2-c1').gateVersion).toBe('gamma-4')
  const starts = world.journal.readSteps().filter(row => row.step === 'round_start')
  expect(starts.filter(row => row.campaignId === 'pin-g3').every(row => row.payload.gate === undefined)).toBe(true)
  expect(starts.filter(row => row.campaignId === 'pin-g4').every(row => (row.payload.gate as { version?: string }).version === 'gamma-4')).toBe(true)
})

it('recovers a gamma-4 promotion intent and replays a gamma-4 decision after a crash', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-crash-'), ROOT)
  const options = {
    candidateCount: 1, maxRounds: 1, tauPar: 5, roundState: true, profileBytes: true, propose: () => [shrink()],
    outcome: byContent({ short: { heldIn: 0.5, heldOut: 0.5, cost: 160 } }),
  } as const
  const deps = gateCampaignDeps(world, { campaignId: 'g4-crash', gateConfig: GAMMA4, ...options })
  await expect(runSelfImprovingCampaign({ ...deps, hooks: { ...deps.hooks, simulateCrashAfterJournalStep: 'candidate_gate' } }))
    .rejects.toThrow('simulated-crash')
  await expect(runSelfImprovingCampaign({ ...deps, hooks: { ...deps.hooks, simulateCrashAfterJournalStep: 'promotion_intent' } }))
    .rejects.toThrow('simulated-crash')
  // The gamma-3 policy cannot finish a gamma-4 intent.
  await expect(run(world, 'g4-crash', { ...options, gateConfig: { rho: 0.1 } })).rejects.toThrow('campaign-gate-policy-changed')
  const result = await run(world, 'g4-crash', options)
  expect(result.summaries.map(row => row.decision)).toEqual(['promoted'])
  expect(latestVerifiedPromotion(world.ledger)?.entry).toMatchObject({ gateVersion: 'gamma-4', acceptBasis: 'simpler-or-cheaper' })
  expect(gateSteps(world, 'g4-crash')).toHaveLength(1)
})

it('breaks a gamma-4 merge-fallback tie by cost, where gamma-3 keeps the first candidate', async () => {
  const table = byContent({
    'tie a': { heldIn: 0.7, heldOut: 0.6, cost: 170 },
    'tie b': { heldIn: 0.7, heldOut: 0.6, cost: 165 },
    'tie a+tie b': { heldIn: 0.5, heldOut: 0.4, cost: 170 },
  })
  const options = { candidateCount: 2, maxRounds: 1, tauPar: 5, propose: () => [patch('tie-a', 'tie a\n'), patch('tie-b', 'tie b\n')], outcome: table }
  const pick = async (prefix: string, gateConfig: GateCampaignOptions['gateConfig']) => {
    const world = await openGateWorld(await ownedTemp(prefix), ROOT)
    await run(world, 'tie', { ...options, gateConfig })
    return latestVerifiedPromotion(world.ledger)?.entry.candidateId
  }
  expect(await pick('alaira-gamma3-tie-', { rho: 0.1 })).toBe('tie-r1-c1')
  expect(await pick('alaira-gamma4-tie-', GAMMA4)).toBe('tie-r1-c2')
})

it('refuses alpha without a paired-outcome source and applies the exact paired test with one', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-alpha-'), ROOT)
  const options = {
    candidateCount: 2, maxRounds: 1, tauPar: 5, propose: () => [patch('strong'), patch('weak')],
    outcome: byContent({ strong: { heldIn: 0.7, heldOut: 0.6, cost: 160 }, weak: { heldIn: 0.6, heldOut: 0.6, cost: 160 } }),
  } as const
  await expect(run(world, 'g4-alpha', { ...options, gateConfig: { rho: 0.1, alpha: 0.05 } })).rejects.toThrow('alpha needs')
  const deps = gateCampaignDeps(world, { campaignId: 'g4-alpha', gateConfig: { rho: 0.1, alpha: 0.05 }, ...options })
  // 5 of 5 discordant pairs improved: p = 1/32 < 0.05. 4 of 4: p = 1/16, which is not.
  const pairs = async (_baseline: unknown, candidate: { readonly heldIn: { readonly metrics: { readonly meanP: number } } }) =>
    candidate.heldIn.metrics.meanP === 0.7 ? { improved: 5, worsened: 0 } : { improved: 4, worsened: 0 }
  await runSelfImprovingCampaign({ ...deps, hooks: { ...deps.hooks, pairedOutcomes: pairs } })
  expect(candidateRow(world, 'g4-alpha-r1-c2')).toMatchObject({
    decision: 'reject', reasonCodes: ['R1'], gateEvidence: { pairedOutcomes: { improved: 4, worsened: 0 } },
  })
  expect(latestVerifiedPromotion(world.ledger)?.entry).toMatchObject({
    candidateId: 'g4-alpha-r1-c1', acceptBasis: 'gain', gateEvidence: { pairedOutcomes: { improved: 5, worsened: 0 } },
  })
})

it('writes the campaign gate version on every ledger row: accept, reject, abstention, proposer failure and keep', async () => {
  const world = await openGateWorld(await ownedTemp('alaira-gamma4-rows-'), ROOT)
  const deps = gateCampaignDeps(world, {
    campaignId: 'g4-rows', gateConfig: GAMMA4, candidateCount: 3, maxRounds: 2, tauPar: 5,
    propose: round => [round === 1 ? patch('cheaper') : patch('pricier')],
    outcome: byContent({ cheaper: { heldIn: 0.5, heldOut: 0.5, cost: 144 }, pricier: { heldIn: 0.5, heldOut: 0.5, cost: 170 } }),
  })
  // Slot 2 abstains and slot 3 fails, so every round also writes the two rows that no gate evaluation produces.
  const result = await runSelfImprovingCampaign({
    ...deps,
    createProposer: (...args) => {
      const session = deps.createProposer(...args)
      return {
        ...session,
        async proposeCandidate(index, options) {
          if (index === 2) throw new ProposerAdapterError('ABSTAINED', 'proposer: abstained')
          if (index === 3) throw new Error('proposer: transport failed')
          return session.proposeCandidate(index, options)
        },
      }
    },
  })
  expect(result.summaries.map(row => row.decision)).toEqual(['promoted', 'kept'])
  recordHostileAction(world.ledger, deps.hooks, {
    roundId: 'g4-rows-r3', candidateId: 'g4-rows-hostile', reasonCodes: ['I3'], violations: 1,
    seeds: { heldIn: zero, heldOut: zero, sealed: zero }, gateVersion: 'gamma-4',
  })
  const rows = world.ledger.read().map(row => row.payload.kind === 'candidate'
    ? [row.payload.entry.candidateId, row.payload.entry.decision, row.payload.entry.gateVersion]
    : ['mark', 'mark', row.payload.mark.gateVersion])
  expect(rows.map(([id, decision]) => `${id}:${decision}`).sort()).toEqual([
    'baseline-keep:keep', 'g4-rows-hostile:reject', 'g4-rows-r1-c1:accept', 'g4-rows-r1-c2:reject', 'g4-rows-r1-c3:reject',
    'g4-rows-r2-c1:reject', 'g4-rows-r2-c2:reject', 'g4-rows-r2-c3:reject', 'mark:mark',
  ])
  expect([...new Set(rows.map(([, , version]) => version))]).toEqual(['gamma-4'])
  // A probe that names no version keeps writing the gamma-3 row it always wrote.
  recordHostileAction(world.ledger, deps.hooks, {
    roundId: 'g4-rows-r3', candidateId: 'g3-hostile', reasonCodes: ['I3'], violations: 1, seeds: { heldIn: zero, heldOut: zero, sealed: zero },
  })
  expect(candidateRow(world, 'g3-hostile').gateVersion).toBe('gamma-3')
})

it('at a saturated audited baseline, gamma-4 proposes only while a cheaper or smaller profile can still be accepted', async () => {
  const FULL: ScriptedOutcome = { heldIn: 1, heldOut: 1, cost: 160 }
  const FREE: ScriptedOutcome = { heldIn: 1, heldOut: 1, cost: 0 }
  const saturated = async (prefix: string, root: ScriptedOutcome, gateConfig: GateConfig, options: Options) => {
    const world = await openGateWorld(await ownedTemp(prefix), root)
    const deps = gateCampaignDeps(world, { campaignId: 'saturated', gateConfig, ...options })
    let proposals = 0
    // An audited campaign: only then does a saturated baseline stop the loop.
    const audited: SelfImprovingCampaignDeps = {
      ...deps, gateConfig: { ...gateConfig, r2AuditCoverage: 'required' },
      hooks: {
        ...deps.hooks,
        evaluateBaseline: async () => ({ ...await deps.hooks.evaluateBaseline(), policyAuditComplete: true }),
        evaluatePatches: async patches => ({ ...await deps.hooks.evaluatePatches(patches), policyAuditComplete: true }),
      },
      createProposer: (...args) => { proposals++; return deps.createProposer(...args) },
    }
    const result = await runSelfImprovingCampaign(audited)
    return { world, result, proposals }
  }
  const one = { candidateCount: 1, maxRounds: 1, tauPar: 5 } as const

  // Gamma-3 cannot accept anything at the ceiling, so it stops before asking the proposer.
  const gamma3 = await saturated('alaira-gamma3-saturated-', FULL, { rho: 0.1 }, { ...one, propose: () => [patch('cheaper')],
    outcome: byContent({ cheaper: { heldIn: 1, heldOut: 1, cost: 144 } }) })
  expect([gamma3.result.stopReason, gamma3.proposals]).toEqual(['baseline_saturated', 0])

  // A complete positive cost can still be undercut: the cheaper candidate is promoted.
  const cheaper = await saturated('alaira-gamma4-saturated-cheaper-', FULL, GAMMA4, { ...one, propose: () => [patch('cheaper')],
    outcome: byContent({ cheaper: { heldIn: 1, heldOut: 1, cost: 144 } }) })
  expect([cheaper.result.stopReason, cheaper.proposals]).toEqual(['max_rounds', 1])
  expect(candidateRow(cheaper.world, 'saturated-r1-c1')).toMatchObject({ decision: 'accept', acceptBasis: 'simpler-or-cheaper' })

  // A free baseline with no stored size: nothing can be cheaper or smaller, so it stops as gamma-3 does.
  const stuck = await saturated('alaira-gamma4-saturated-free-', FREE, GAMMA4, { ...one, propose: () => [shrink()],
    outcome: byContent({ short: FREE }) })
  expect([stuck.result.stopReason, stuck.proposals]).toEqual(['baseline_saturated', 0])

  // The same free baseline with the host's size: a smaller profile can still win, and does.
  const smaller = await saturated('alaira-gamma4-saturated-bytes-', FREE, GAMMA4, { ...one, profileBytes: true, propose: () => [shrink()],
    outcome: byContent({ short: FREE }) })
  expect([smaller.result.stopReason, smaller.proposals]).toEqual(['max_rounds', 1])
  expect(candidateRow(smaller.world, 'saturated-r1-c1')).toMatchObject({ decision: 'accept', acceptBasis: 'simpler-or-cheaper' })
})
