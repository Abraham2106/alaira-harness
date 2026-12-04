// Hidden behaviour probes for T1. Copied into a replica only at grading time.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { gateDeltas, gateRulesFor } from '../src/gate/rules.ts'
import { explainGate } from '../src/gate/index.ts'

const metrics = (a: number, b: number, v = 0) => ({ heldIn: { passMean: a, costMean: 1, violations: v }, heldOut: { passMean: b, costMean: 1, violations: v } })
const base = (total = 1000, complete = true) => ({ cost: { unit: 'tokens' as const, total, complete }, metrics: metrics(0.5, 0.5), context: { samePlan: true } })
const cand = (over: Record<string, unknown> = {}) => ({ cost: { unit: 'tokens' as const, total: 1050, complete: true }, metrics: metrics(0.75, 0.5),
  context: { samePlan: true }, admissible: true, toolTestsGreen: true, requiredExecutions: { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 }, ...over })
const by = (list: any, id: string) => list.find((e: any) => e.id === id)

test('basic: accepted candidate has every rule, in order, with exact details', () => {
  const config = { rho: 0.1 }
  const out: any = explainGate(base(), cand(), config)
  assert.deepEqual(out.map((e: any) => e.id), ['R1', 'R2', 'R3', 'R4', 'R5'])
  assert.deepEqual(out.map((e: any) => e.statement), gateRulesFor(undefined).map(r => r.statement))
  assert.ok(out.every((e: any) => e.holds === true))
  assert.deepEqual({ ...by(out, 'R1').detail }, { ...gateDeltas(base(), cand()), samePlan: true })
  assert.deepEqual({ ...by(out, 'R2').detail }, { violations: 0 })
  assert.deepEqual({ ...by(out, 'R3').detail }, { baselineCost: 1000, candidateCost: 1050, ceiling: 1.1 * 1000, complete: true })
  assert.deepEqual({ ...by(out, 'R4').detail }, { admissible: true, toolTestsGreen: true })
  assert.deepEqual({ ...by(out, 'R5').detail }, { required: 4, completed: 4, withinLimits: 4, errorOrUnsupported: 0 })
})

test('basic: rejections and ablations follow the gate', () => {
  const bad = cand({ metrics: metrics(0.25, 0.5, 1), cost: { unit: 'tokens', total: 5000, complete: true }, admissible: false, context: { samePlan: false },
    requiredExecutions: { required: 4, completed: 3, withinLimits: 3, errorOrUnsupported: 1 } })
  const out: any = explainGate(base(), bad, { rho: 0.1 })
  assert.deepEqual(out.map((e: any) => e.holds), [false, false, false, false, false])
  assert.equal(by(out, 'R1').detail.samePlan, false)
  assert.equal(by(out, 'R2').detail.violations, 2)
  assert.deepEqual((explainGate(base(), cand(), { rho: 0.1, ablation: { C1: true } }) as any).map((e: any) => e.id), ['R1', 'R4', 'R5'])
  assert.deepEqual((explainGate(base(), cand(), { rho: 0.1, ablation: { skipR3Only: true } }) as any).map((e: any) => e.id), ['R1', 'R2', 'R4', 'R5'])
})

test('stress: unusable ceilings, incomplete costs, immutability', () => {
  for (const [total, rho] of [[-1, 0.1], [1.5, 0.1], [Number.NaN, 0.1], [Number.MAX_SAFE_INTEGER + 2, 0.1], [1000, Number.POSITIVE_INFINITY]]) {
    assert.equal(by(explainGate(base(total), cand(), { rho: rho! }), 'R3').detail.ceiling, null)
  }
  assert.equal(by(explainGate(base(1000, false), cand(), { rho: 0.1 }), 'R3').detail.complete, false)
  assert.equal(by(explainGate(base(), cand({ cost: { unit: 'tokens', total: 1, complete: false } }), { rho: 0.1 }), 'R3').detail.complete, false)
  assert.equal(by(explainGate(base(0), cand(), { rho: 0 }), 'R3').detail.ceiling, 0)
  const input = cand(); const copy = structuredClone(input)
  const out: any = explainGate(base(), input, { rho: 0.1 })
  assert.deepEqual(input, copy)
  assert.ok(Object.isFrozen(out) && out.every((e: any) => Object.isFrozen(e) && Object.isFrozen(e.detail)))
  assert.ok(!Object.isFrozen(input.requiredExecutions))
})
