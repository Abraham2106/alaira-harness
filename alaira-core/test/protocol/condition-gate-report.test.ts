import assert from 'node:assert/strict'
import { it } from 'node:test'
import { GATE_VERSION } from '../../src/gate/gate.ts'
import { gateRulesFor } from '../../src/gate/rules.ts'
import { conditionConfig, createC6ConditionConfig, describeConditionGate, type ConditionGateQuery } from '../../src/protocol/index.ts'

const full = ['R1', 'R2', 'R3', 'R4', 'R5']
const adapted = ['R1', 'R4', 'R5']

it('names canonical C1 as adapted and distinguishes its configuration from C4', () => {
  assert.match(conditionConfig('C1').label, /^C1 adapted to Alaira/)
  const c1 = describeConditionGate({ conditionId: 'C1' })
  const c4 = describeConditionGate({ conditionId: 'C4' })
  assert.deepEqual(c1, {
    scope: 'configured-promotion-policy',
    conditionId: 'C1',
    lineageScope: 'per-model-profile',
    sealedCheckpointsEnabled: false,
    policy: 'c1-adapted',
    gateVersion: GATE_VERSION,
    effectiveRules: adapted,
  })
  assert.deepEqual(c4.effectiveRules, adapted)
  assert.equal(c4.policy, 'c4-no-promotion-r2-r3')
  assert.equal(c4.sealedCheckpointsEnabled, true)
  assert.equal(Object.hasOwn(c1, 'runtimeAudit'), false)
  assert.ok(Object.isFrozen(c1) && Object.isFrozen(c1.effectiveRules))
})

it('reports all canonical loop gate configurations from the unchanged rule selector', () => {
  for (const conditionId of ['C1', 'C2', 'C3', 'C4', 'C5'] as const) {
    const config = conditionConfig(conditionId)
    const described = describeConditionGate({ conditionId })
    assert.equal(described.sealedCheckpointsEnabled, config.dslCheckpointsEnabled)
    assert.deepEqual(described.effectiveRules, gateRulesFor(config.gateAblation).map(rule => rule.id))
    assert.deepEqual(described.effectiveRules, conditionId === 'C1' || conditionId === 'C4' ? adapted : full)
  }
  for (const lineageScope of ['per-model-profile', 'shared-across-drivers'] as const) {
    const described = describeConditionGate({ conditionId: 'C6', lineageScope })
    assert.equal(described.lineageScope, lineageScope)
    assert.equal(described.policy, 'full-r1-r5')
    assert.deepEqual(described.effectiveRules, gateRulesFor(createC6ConditionConfig(lineageScope).gateAblation).map(rule => rule.id))
    assert.deepEqual(described.effectiveRules, full)
  }
  assert.deepEqual(gateRulesFor(undefined).map(rule => rule.id), full)
})

it('never attributes promotion rules or a gate version to C0 or C7', () => {
  for (const conditionId of ['C0', 'C7'] as const) {
    const described = describeConditionGate({ conditionId })
    assert.equal(described.policy, 'no-loop-gate')
    assert.equal(described.gateVersion, null)
    assert.deepEqual(described.effectiveRules, [])
  }
})

it('rejects invalid conditions and ambiguous C6 lookups rather than inventing a policy', () => {
  for (const query of [{ conditionId: 'C6' }, { conditionId: 'C6', lineageScope: 'none' }, { conditionId: '__proto__' }]) {
    assert.throws(() => describeConditionGate(query as ConditionGateQuery))
  }
})
