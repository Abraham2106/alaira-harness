import { digestPatches } from '../loop/merge-plan.ts'
import type { JournalStepRecord } from '../stores/journal-store.ts'

interface Observation {
  round: number
  candidate: number
  score: number
  baseline?: number
}

interface Attempt extends Observation {
  relativePath: string
  content: string
}

const MAX_READS = 8
const MAX_BYTES = 16_384

function heldInScore(row: JournalStepRecord): number | undefined {
  const metrics = row.payload.metrics as { heldIn?: { meanP?: unknown } } | undefined
  const score = metrics?.heldIn?.meanP
  return typeof score === 'number' && score >= 0 && score <= 1 ? score : undefined
}

/** Reserve one slot for the largest positive held-in gain. Ties prefer the latest attempt.
 * Selection uses journal metadata so looking back further never increases draft reads. */
export function proposalHistory(
  steps: readonly JournalStepRecord[], campaignId: string, round: number,
  readPatch: (id: string) => { relativePath: string, content: string },
): readonly Attempt[] {
  const baselines = new Map<number, number>()
  for (const row of steps) {
    if (row.campaignId !== campaignId || row.roundNumber >= round || row.step !== 'evaluate') continue
    const score = heldInScore(row)
    if (score !== undefined) baselines.set(row.roundNumber, score)
  }

  type Entry = { id: string, digest: unknown, observation: Observation }
  const recent: Entry[] = []
  let best: Entry | undefined
  let bestGain = 0
  const completed = new Set<number>()
  const scores = new Map<string, number>()
  for (let i = steps.length - 1; i >= 0; i--) {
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
      const score = heldInScore(row)
      if (score !== undefined) scores.set(id, score)
    }
    const score = scores.get(id)
    if (row.step !== 'candidate_preflight' || row.payload.ok !== true || score === undefined) continue
    scores.delete(id)
    const baseline = baselines.get(row.roundNumber)
    const observation = { round: row.roundNumber, candidate, score, ...(baseline === undefined ? {} : { baseline }) }
    const entry = { id, digest: row.payload.diffDigest, observation }
    if (recent.length < MAX_READS) recent.push(entry)
    if (baseline !== undefined && score - baseline > bestGain) {
      bestGain = score - baseline
      best = entry
    }
  }

  const selected = best ? [best, ...recent.filter(entry => entry !== best)] : recent
  const attempts: Attempt[] = []
  const seen = new Set<string>()
  for (const { id, digest, observation } of selected.slice(0, MAX_READS)) {
    const { relativePath, content } = readPatch(id)
    if (digestPatches([{ relativePath, content }]) !== digest) throw new Error('proposer: historical patch digest mismatch')
    const key = JSON.stringify([digest, observation.baseline, observation.score])
    if (seen.has(key)) continue
    seen.add(key)
    const attempt = { ...observation, relativePath, content }
    if (Buffer.byteLength(JSON.stringify([...attempts, attempt])) <= MAX_BYTES) attempts.push(attempt)
  }
  return attempts.sort((a, b) => a.round - b.round || a.candidate - b.candidate)
}
