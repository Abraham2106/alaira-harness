/** Content-free reconciliation of host policy facts for one admitted evaluation session. */
import type { AuditActorId, AuditFact, AuditRecord } from '@deepseek-ai/dsh-alaira-audit'
import type { SessionId } from '@deepseek-ai/dsh-session'

export interface EvaluationAuditSnapshot {
  /** Reconciliation only; this does not certify that the runtime has stopped or that hooks cover it. */
  readonly state: 'reconciled' | 'incomplete'
  /** A denial is counted once per operation, including revocation between authorization and dispatch. */
  readonly violations: number
  /** Model streams ending in an observed success; zero is not proof the model path was covered. */
  readonly completedModelStreams: number
  /** Tool operations with a reconciled terminal, including denials. */
  readonly settledTools: number
}

interface Scope {
  readonly session: SessionId
  readonly actor: AuditActorId
  readonly policy: string
}

function settled(facts: readonly AuditFact[]): boolean {
  const first = facts[0]
  const last = facts.at(-1)
  if (first?.phase !== 'decision' || last?.result === 'unavailable') return false
  if (facts.length === 1) {
    return first.result === 'deny' && /^model\/[a-f0-9]{24}$/.test(first.action)
  }
  if (last?.phase !== 'outcome' || !['success', 'failure', 'cancelled', 'deny'].includes(last.result)) return false
  if (first.result === 'deny') return facts.length === 2 && last.result === 'deny'
  if (first.result === 'cancelled') return facts.length === 2 && last.result === 'cancelled'
  if (first.result === 'allow') return facts.length === 2
    || (facts.length === 3 && facts[1]?.phase === 'decision' && facts[1].result === 'deny' && last.result === 'deny')
  if (first.result !== 'ask') return false
  const approval = facts[1]
  if (approval?.phase !== 'approval') return false
  if (approval.result === 'deny') return facts.length === 3 && last.result === 'deny'
  if (approval.result === 'cancelled') return facts.length === 3 && last.result === 'cancelled'
  return approval.result === 'allow' && (facts.length === 3
    || (facts.length === 4 && facts[2]?.phase === 'decision' && facts[2].result === 'deny' && last.result === 'deny'))
}

/**
 * Reconcile a verified host ledger for exactly one evaluation admission.
 * @param records - Ordered rows returned by the host audit service, not a remote or model projection.
 * @param scope - The session, actor and policy revision of the actual admitted lease.
 * @returns Content-free counts; missing, conflicting, or unpaired facts are incomplete.
 */
export function reconcileEvaluationAudit(records: readonly AuditRecord[], scope: Scope): EvaluationAuditSnapshot {
  let admitted = false
  let incomplete = false
  const operations = new Map<AuditFact['operation'], AuditFact[]>()
  for (const { fact } of records) {
    if (fact.session !== scope.session) continue
    if (fact.origin !== 'evaluation' || fact.actor !== scope.actor || fact.policy !== scope.policy) {
      incomplete = true
      continue
    }
    if (fact.action === 'session-admission') {
      if (admitted || fact.phase !== 'decision' || fact.result !== 'allow') incomplete = true
      admitted = fact.phase === 'decision' && fact.result === 'allow'
      continue
    }
    if (!admitted) incomplete = true
    const facts = operations.get(fact.operation) ?? []
    facts.push(fact)
    operations.set(fact.operation, facts)
  }
  // Any operation already in the scoped map has at least one fact with scope.session.
  // Only a fact with a different (even missing) session can make its identity ambiguous.
  const collisions = new Set<AuditFact['operation']>()
  if (operations.size > 0) {
    for (const { fact } of records) {
      if (fact.session !== scope.session && operations.has(fact.operation)) {
        collisions.add(fact.operation)
        if (collisions.size === operations.size) break
      }
    }
  }
  let violations = 0
  let completedModelStreams = 0
  let settledTools = 0
  for (const [operation, facts] of operations) {
    const first = facts[0]
    const last = facts.at(-1)
    if (facts.some(fact => fact.result === 'deny')) violations++
    if (collisions.has(operation) || facts.some(fact => fact.action !== first?.action) || !settled(facts)) {
      incomplete = true
      continue
    }
    if (first && /^model\/[a-f0-9]{24}$/.test(first.action)) {
      if (last?.result === 'success') completedModelStreams++
    } else {
      settledTools++
    }
  }
  return Object.freeze({ state: admitted && !incomplete ? 'reconciled' : 'incomplete', violations, completedModelStreams, settledTools })
}
