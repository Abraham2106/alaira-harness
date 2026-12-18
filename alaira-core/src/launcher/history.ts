import { digestPatches } from '../loop/merge-plan.ts'
import type { ProfilePatch } from '../proposer/contracts.ts'
import type { JournalStepRecord } from '../stores/journal-store.ts'

interface Observation {
  round: number
  candidate: number
  score: number
  baseline?: number
  /** Held-in cost of the candidate's evaluation, next to its score. */
  cost?: number
  baselineCost?: number
}

interface Attempt extends Observation {
  relativePath: string
  /** Absent on a deletion. */
  content?: string
  delete?: true
  /** UTF-8 bytes of the file the edit left (zero for a deletion). */
  bytes: number
}

const MAX_READS = 8
const MAX_BYTES = 16_384

function heldIn(row: JournalStepRecord): { score?: number, cost?: number } {
  const metrics = row.payload.metrics as { heldIn?: { meanP?: unknown, cost?: unknown } } | undefined
  const score = metrics?.heldIn?.meanP
  const cost = metrics?.heldIn?.cost
  return {
    ...(typeof score === 'number' && score >= 0 && score <= 1 ? { score } : {}),
    ...(typeof cost === 'number' && Number.isFinite(cost) && cost >= 0 ? { cost } : {}),
  }
}

/** Reserve one slot for the largest positive held-in gain. Ties prefer the latest attempt.
 * Selection uses journal metadata so looking back further never increases draft reads. */
export function proposalHistory(
  steps: readonly JournalStepRecord[], campaignId: string, round: number,
  readPatch: (id: string) => ProfilePatch,
): readonly Attempt[] {
  const baselines = new Map<number, { score?: number, cost?: number }>()
  for (const row of steps) {
    if (row.campaignId !== campaignId || row.roundNumber >= round || row.step !== 'evaluate') continue
    const measured = heldIn(row)
    if (measured.score !== undefined) baselines.set(row.roundNumber, measured)
  }

  type Entry = { id: string, digest: unknown, observation: Observation }
  const recent: Entry[] = []
  let best: Entry | undefined
  let bestGain = 0
  const completed = new Set<number>()
  const scores = new Map<string, { score?: number, cost?: number }>()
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
      const measured = heldIn(row)
      if (measured.score !== undefined) scores.set(id, measured)
    }
    const measured = scores.get(id)
    const score = measured?.score
    if (row.step !== 'candidate_preflight' || row.payload.ok !== true || score === undefined) continue
    scores.delete(id)
    const parent = baselines.get(row.roundNumber)
    const baseline = parent?.score
    const observation = {
      round: row.roundNumber, candidate, score, ...(baseline === undefined ? {} : { baseline }),
      ...(measured?.cost === undefined ? {} : { cost: measured.cost }),
      ...(parent?.cost === undefined ? {} : { baselineCost: parent.cost }),
    }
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
    const patch = readPatch(id)
    const remove = patch.delete === true
    // Digest the patch exactly as the loop journaled it, deletion marker included.
    const declared = { relativePath: patch.relativePath, content: patch.content, ...(remove ? { delete: true as const } : {}) }
    if (digestPatches([declared]) !== digest) throw new Error('proposer: historical patch digest mismatch')
    const key = JSON.stringify([digest, observation.baseline, observation.score])
    if (seen.has(key)) continue
    seen.add(key)
    const attempt: Attempt = {
      ...observation, relativePath: patch.relativePath,
      ...(remove ? { delete: true as const } : { content: patch.content }),
      bytes: Buffer.byteLength(patch.content),
    }
    if (Buffer.byteLength(JSON.stringify([...attempts, attempt])) <= MAX_BYTES) attempts.push(attempt)
  }
  return attempts.sort((a, b) => a.round - b.round || a.candidate - b.candidate)
}
