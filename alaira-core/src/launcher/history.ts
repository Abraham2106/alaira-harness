import { createHash } from 'node:crypto'
import type { JournalStepRecord } from '../stores/journal-store.ts'

interface Attempt {
  round: number
  candidate: number
  relativePath: string
  content: string
  score: number
}

/** Project only prior held-in results. Never serialize the journal, gate decision or raw draft. */
export function proposalHistory(
  steps: readonly JournalStepRecord[], campaignId: string, round: number,
  readPatch: (id: string) => { relativePath: string, content: string },
): readonly Attempt[] {
  const completed = new Set<number>()
  const scores = new Map<string, number>()
  const attempts: Attempt[] = []
  for (let i = steps.length - 1; i >= 0 && attempts.length < 8; i--) {
    const row = steps[i]!
    if (row.campaignId !== campaignId || row.roundNumber >= round) continue
    if (row.step === 'round_complete') completed.add(row.roundNumber)
    if (!completed.has(row.roundNumber)) continue
    const id = row.payload.candidateId
    const prefix = `${campaignId}-r${row.roundNumber}-c`
    if (typeof id !== 'string' || !id.startsWith(prefix)) continue
    const candidate = Number(id.slice(prefix.length))
    if (!Number.isSafeInteger(candidate) || candidate < 1 || id !== prefix + candidate) continue
    if (row.step === 'candidate_evaluate') {
      const metrics = row.payload.metrics as { heldIn?: { meanP?: unknown } } | undefined
      const score = metrics?.heldIn?.meanP
      if (typeof score === 'number' && Number.isFinite(score)) scores.set(id, score)
    }
    const score = scores.get(id)
    if (row.step !== 'candidate_preflight' || row.payload.ok !== true || score === undefined) continue
    scores.delete(id)
    const { relativePath, content } = readPatch(id)
    // The launcher admits one file. Match the loop's canonical diff before reusing any bytes.
    const digest = createHash('sha256').update(JSON.stringify([{ relativePath, content }])).digest('hex')
    if (digest !== row.payload.diffDigest) throw new Error('proposer: historical patch digest mismatch')
    const attempt = { round: row.roundNumber, candidate, relativePath, content, score }
    if (Buffer.byteLength(JSON.stringify([...attempts, attempt])) > 16_384) break
    attempts.push(attempt)
  }
  return attempts.reverse()
}
