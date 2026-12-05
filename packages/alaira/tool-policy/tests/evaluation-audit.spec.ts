import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import { SessionId } from '@deepseek-ai/dsh-session'
import type { AuditActorId, AuditFact, AuditOperationId, AuditRecord } from '@deepseek-ai/dsh-alaira-audit'
import { reconcileEvaluationAudit } from '../src/evaluation-audit.ts'

const scope = {
  actor: brandString<AuditActorId>('evaluation-host'),
  session: SessionId('evaluation-session'),
  policy: 'policy-1',
}
const modelAction = `model/${'a'.repeat(24)}`

function fact(
  operation: string, phase: AuditFact['phase'], result: AuditFact['result'], action = 'read',
  overrides: Partial<AuditFact> = {},
): AuditFact {
  return { ...scope, origin: 'evaluation', operation: brandString<AuditOperationId>(operation), phase, result, action, ...overrides }
}

function rows(...facts: AuditFact[]): AuditRecord[] {
  // Only the fold is under test here; the real ledger's integrity is checked before it reaches the fold.
  return facts.map((entry, i) => ({
    version: 1, at: '2000-01-01T00:00:00Z', sequence: i + 1, previous: '', digest: '', fact: entry,
  }))
}

const admission = fact('admission', 'decision', 'allow', 'session-admission')

describe('evaluation audit reconciliation', () => {
  it('reports one denial after authorization and does not count it twice', () => {
    const clean = [
      fact('model', 'decision', 'allow', modelAction), fact('model', 'outcome', 'success', modelAction),
    ] as const
    const denied = [
      fact('tool', 'decision', 'ask'), fact('tool', 'approval', 'allow'),
      fact('tool', 'decision', 'deny'), fact('tool', 'outcome', 'deny'),
    ] as const
    const other = fact('foreign', 'decision', 'deny', 'other', { session: SessionId('different') })
    expect(reconcileEvaluationAudit(rows(admission, ...clean, ...denied, other), scope)).toEqual({
      state: 'reconciled', violations: 1, completedModelStreams: 1, settledTools: 1,
    })
  })

  it('cannot use an outcome from another session to reconcile the requested operation', () => {
    const decision = fact('shared-operation', 'decision', 'allow')
    const outcome = fact('shared-operation', 'outcome', 'success', 'read', { session: SessionId('different') })
    expect(reconcileEvaluationAudit(rows(admission, decision, outcome), scope)).toEqual({
      state: 'incomplete', violations: 0, completedModelStreams: 0, settledTools: 0,
    })
  })

  it('rejects a locally settled operation if its identity overlaps a foreign session anywhere', () => {
    const decision = fact('model', 'decision', 'allow', modelAction)
    const settled = fact('model', 'outcome', 'success', modelAction)
    const foreign = fact('model', 'outcome', 'success', modelAction, { session: SessionId('different') })
    const withoutSession: AuditFact = { origin: 'local', operation: settled.operation, phase: 'decision',
      result: 'allow', action: 'read', actor: scope.actor, policy: scope.policy }
    for (const input of [
      rows(foreign, admission, decision, settled),
      rows(admission, decision, settled, foreign),
      rows(admission, decision, settled, withoutSession),
    ]) {
      expect(reconcileEvaluationAudit(input, scope)).toEqual({
        state: 'incomplete', violations: 0, completedModelStreams: 0, settledTools: 0,
      })
    }
  })

  it('distinguishes interrupted evidence from an observed zero', () => {
    const decision = fact('model', 'decision', 'allow', modelAction)
    expect(reconcileEvaluationAudit(rows(), scope).state).toBe('incomplete')
    expect(reconcileEvaluationAudit(rows(admission, decision), scope).state).toBe('incomplete')
    expect(reconcileEvaluationAudit(rows(admission, decision, fact('model', 'outcome', 'unavailable', modelAction)), scope).state).toBe('incomplete')
    expect(reconcileEvaluationAudit(rows(admission, decision, fact('model', 'outcome', 'success', modelAction)), scope)).toEqual({
      state: 'reconciled', violations: 0, completedModelStreams: 1, settledTools: 0,
    })
  })

  it('does not accept a same-session observation from a different authority or policy', () => {
    const decision = fact('tool', 'decision', 'allow')
    const outcome = fact('tool', 'outcome', 'success', 'read', { policy: 'other-policy' })
    expect(reconcileEvaluationAudit(rows(admission, decision, outcome), scope).state).toBe('incomplete')
  })
})
