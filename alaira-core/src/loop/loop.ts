/**
 * Self-improving campaign entry points with the default adapters bound (adapter, ADR-D5): git merge worktrees and
 * userland tool preflight. The campaign logic itself lives in `campaign.ts` and depends only on ports.
 */
import { assertUserlandToolsPreflight } from '../userland/index.ts'
import { materializeMergedPatches } from './merge.ts'
import { SYSTEM_CLOCK } from '../stores/system-clock.ts'
import type { MergePatch } from './merge-plan.ts'
import {
  resumeAfterCrashWith,
  runSelfImprovingCampaignWith,
  type BoundCampaignDeps,
  type SelfImprovingCampaignDeps,
  type SelfImprovingRunResult,
} from './campaign.ts'

export * from './campaign.ts'

async function defaultToolPreflight(worktreePath: string, patches: readonly MergePatch[]): Promise<void> {
  if (!patches.some(patch => patch.relativePath.startsWith('userland/tools/'))) return
  await assertUserlandToolsPreflight(worktreePath)
}

function bind(deps: SelfImprovingCampaignDeps): BoundCampaignDeps {
  return {
    ...deps,
    adapters: {
      toolPreflight: deps.toolPreflight ?? defaultToolPreflight,
      mergeCandidates: deps.mergeCandidates ?? ((manifest, root, roundId, _accepted, patches) =>
        materializeMergedPatches(manifest, root, roundId, patches, true)),
      clock: SYSTEM_CLOCK,
    },
  }
}

/** Run Algorithm 1; fails closed when self-improvement is disabled. See {@link runSelfImprovingCampaignWith}. */
export function runSelfImprovingCampaign(deps: SelfImprovingCampaignDeps): Promise<SelfImprovingRunResult> {
  return runSelfImprovingCampaignWith(bind(deps))
}

/** Resume after a crash with the default adapters bound. */
export function resumeAfterCrash(deps: SelfImprovingCampaignDeps): Promise<SelfImprovingRunResult> {
  return resumeAfterCrashWith(bind(deps))
}
