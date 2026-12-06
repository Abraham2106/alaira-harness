export function makeHandoff(
  candidate: { version: 1; references: string[]; facts: string[]; hypotheses: string[] },
  ledger: {
    objective: string
    verifiedReferences: Set<string>
    verifiedFacts: Map<string, string>
    unverifiedHypotheses: Set<string>
    steps: Set<string>
    completed: string[]
    pending: string[]
    tokenLimit: number
    tokensSpent: number
    callLimit: number
    callsSpent: number
    mayResume: boolean
  },
): Readonly<{
  version: 1
  objective: string
  references: readonly string[]
  facts: readonly string[]
  hypotheses: readonly string[]
  completed: readonly string[]
  pending: readonly string[]
  remaining: Readonly<{ tokens: number; calls: number }>
}>
