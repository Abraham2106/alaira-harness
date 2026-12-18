import { replayCampaignCost } from '../../../alaira-core/src/loop/campaign-cost.ts'
import type { JournalStepRecord } from '../../../alaira-core/src/stores/journal-store.ts'
import type { SelfImprovingStopReason } from '../../../alaira-core/src/loop/campaign.ts'

/** A stop, a completed gate and an interruption are different observations, even on resume. */
export function campaignResult(steps: readonly JournalStepRecord[], reason?: SelfImprovingStopReason) {
  const decisions = steps.filter(row => row.step === 'candidate_gate').length
  let cost
  try {
    cost = replayCampaignCost(steps)
  } catch {
    return { outcome: 'invalid-accounting', cost: null }
  }
  const interrupted = !reason || cost.interrupted || reason === 'evaluation_interrupted' || reason === 'baseline_incomplete'
  if (interrupted) return { outcome: decisions ? 'interrupted-after-decision' : 'interrupted-before-decision', cost }
  // An abandoned operation leaves cost.costComplete false while the campaign could still decide on a lower bound.
  if (!cost.settled || reason === 'cost_unavailable') return { outcome: 'cost-unavailable', cost }
  if (reason === 'cost_budget') return { outcome: 'budget-exhausted', cost }
  // The requested end of an evaluation-only campaign, reached only after a complete baseline measurement.
  if (reason === 'evaluation_only') return { outcome: 'evaluated', cost }
  if (reason === 'baseline_saturated') return { outcome: 'baseline-saturated', cost }
  if (reason === 'rolled_back' || reason === 'disabled') return { outcome: reason, cost }
  return { outcome: decisions ? 'decided' : 'no-decision', cost }
}
