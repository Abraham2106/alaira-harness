/**
 * Gate gamma-3 identity: a configuration without opt-in gate fields decides, journals and ledgers exactly as the code
 * before gamma-4 did.
 *
 * How the pins were captured (2026-12-18, MOCK, scripted outcomes): `git worktree add --detach <tmp> 83cdba7d36` outside
 * the repo, its `node_modules` linked to this checkout's with a directory junction, this file and
 * `gate-campaign-fixture.ts` copied in (the fixture imports only symbols that exist at that commit), and the test run
 * there. Every assertion before the transcript passed on that code; the transcript digest and the intents' policy
 * digest it printed are the values below. The worktree was then removed. Never capture them with `git stash`.
 */
import { createHash } from 'node:crypto'
import { expect, it } from '../harness.ts'
import { runSelfImprovingCampaign, type MergePatch } from '../../src/loop/index.ts'
import { decisionTranscript, gateCampaignDeps, openGateWorld, ownedTemp, type ScriptedOutcome } from './gate-campaign-fixture.ts'

/** sha256 of {@link decisionTranscript} for the scenario below, produced by the pre-gamma-4 code at 83cdba7d36. */
const PRE_GAMMA_4_TRANSCRIPT = '14aad8d11a906821717097276f1acc8ab86666f45e79c9e54ef4a2b8a784c683'
/** `policyDigest` of both promotion intents at 83cdba7d36, for `{ rho: 0.1 }`. */
const PRE_GAMMA_4_POLICY = 'f24a5f50657e73e49d14bd333f1a30cbe79bf046c4c6a18390e24d592575a2fd'

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')
const patch = (name: string, content: string): MergePatch => ({ relativePath: `userland/prompts/${name}.txt`, content })

const ROUNDS: Readonly<Record<number, readonly MergePatch[]>> = {
  1: [patch('gain', 'gain\n'), patch('drop', 'drop\n')],
  2: [patch('tie-a', 'tie a\n'), patch('tie-b', 'tie b\n')],
  3: [patch('cheaper', 'cheaper\n')],
}

function outcome(patches: readonly MergePatch[]): ScriptedOutcome {
  const paths = patches.map(row => row.relativePath).join()
  if (paths.includes('tie-a') && paths.includes('tie-b')) return { heldIn: 0.5, heldOut: 0.4, cost: 170 }
  if (paths.includes('gain')) return { heldIn: 0.6, heldOut: 0.55, cost: 170 }
  if (paths.includes('drop')) return { heldIn: 0.4, heldOut: 0.45, cost: 100 }
  if (paths.includes('tie-a')) return { heldIn: 0.7, heldOut: 0.6, cost: 180 }
  if (paths.includes('tie-b')) return { heldIn: 0.7, heldOut: 0.6, cost: 175 }
  return { heldIn: 0.7, heldOut: 0.6, cost: 90 }
}

it('keeps every gamma-3 decision, journal row and ledger byte when no opt-in gate field is set', async () => {
  const root = await ownedTemp('alaira-gamma3-identity-')
  const world = await openGateWorld(root, { heldIn: 0.5, heldOut: 0.5, cost: 160 })
  const run = await runSelfImprovingCampaign(gateCampaignDeps(world, {
    campaignId: 'gamma3-identity', gateConfig: { rho: 0.1 }, candidateCount: 2, maxRounds: 3, tauPar: 1,
    propose: round => ROUNDS[round] ?? [], outcome,
  }))
  // A gain is promoted, a pass-rate tie falls back to the first candidate, and an equal-score half-price candidate
  // is still rejected by R1, as before.
  expect(run.summaries.map(row => row.decision)).toEqual(['promoted', 'promoted', 'kept'])
  expect(run.stopReason).toBe('tau_par')
  const rows = world.ledger.read()
  for (const row of rows) {
    if (row.payload.kind === 'verification-mark') expect(row.payload.mark.gateVersion).toBe('gamma-3')
    else {
      expect(row.payload.entry.gateVersion).toBe('gamma-3')
      expect(Object.keys(row.payload.entry)).not.toContain('acceptBasis')
      expect(Object.keys(row.payload.entry)).not.toContain('gateEvidence')
    }
  }
  const cheaper = rows.find(row => row.payload.kind === 'candidate' && row.payload.entry.candidateId === 'gamma3-identity-r3-c1')
  expect(cheaper?.payload.kind === 'candidate' && cheaper.payload.entry.reasonCodes).toEqual(['R1'])
  const steps = world.journal.readSteps()
  for (const step of steps.filter(row => row.step === 'round_start')) expect(Object.keys(step.payload)).not.toContain('gate')
  for (const step of steps.filter(row => row.step === 'candidate_gate' && row.payload.deltas !== undefined)) {
    expect(Object.keys(step.payload).sort()).toEqual(['candidateId', 'decision', 'deltas', 'digest', 'reasonCodes'])
  }
  // The policy digest a gamma-3 intent pins, computed with the formula it had before gamma-4.
  const policyDigest = sha256(JSON.stringify({
    version: 'gamma-3', rho: 0.1, r2AuditCoverage: undefined, C1: false, C4: false, skipR2Only: false, skipR3Only: false,
  }))
  expect(policyDigest).toBe(PRE_GAMMA_4_POLICY)
  const intents = steps.filter(row => row.step === 'promotion_intent')
  expect(intents).toHaveLength(2)
  for (const intent of intents) {
    expect(intent.payload.gateVersion).toBe('gamma-3')
    expect(intent.payload.policyDigest).toBe(policyDigest)
  }
  expect(sha256(decisionTranscript(world))).toBe(PRE_GAMMA_4_TRANSCRIPT)
})
