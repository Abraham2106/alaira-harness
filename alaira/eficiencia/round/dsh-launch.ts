import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DshSdkEvaluatorOptions, DshTimeouts } from '../../../alaira-core/src/hosts/dsh-sdk/index.ts'

interface AuditedDshInput {
  readonly root: string
  readonly routePatch: string
  readonly extraPatches?: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly workRoot: string
  readonly timeouts: DshTimeouts
  readonly turnTimeoutMs: number | undefined
  readonly replayJournal?: string
  readonly bridge: 'v1' | 'v2'
  readonly revision: string
  readonly maxRecords?: number
  /** Add `evaluation-tool-output.cordis.patch.yml` (read results capped at 16 KiB). Off by default: it enters the
   * evaluator fingerprint, so turning it on separates new results from earlier campaigns and replay journals. */
  readonly toolOutputCap?: boolean
  /** Per-task input-token budget, enforced by the host through workspace policy v3 (v2 checks plus the budget). Only
   * with bridge v2; it enters the evaluator fingerprint, so a campaign that sets it never shares results with one that
   * does not. */
  readonly taskTokenBudget?: number
}

export function auditedDshOptions(input: AuditedDshInput): DshSdkEvaluatorOptions {
  const { root, routePatch, extraPatches = [], env, workRoot, timeouts, turnTimeoutMs, replayJournal,
    bridge, revision, maxRecords = 10_000, toolOutputCap = false, taskTokenBudget } = input
  if (taskTokenBudget !== undefined && bridge !== 'v2') throw new Error('audited DSH: taskTokenBudget requires bridge v2')
  const bridgeFile = taskTokenBudget !== undefined ? 'sdk-workspace-evaluation-policy-v3.mjs'
    : bridge === 'v1' ? 'sdk-workspace-evaluation-policy.mjs' : 'sdk-workspace-evaluation-policy-v2.mjs'
  return {
    launch: {
      nodePath: process.execPath,
      nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
      dshBin: join(root, 'apps/cli/src/bin.ts'),
      patches: [
        join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'),
        routePatch,
        join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'),
        ...(toolOutputCap ? [join(root, 'alaira-core/hosts-patches/evaluation-tool-output.cordis.patch.yml')] : []),
        ...extraPatches,
      ],
      env: { ...env, TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json') },
    },
    workRoot,
    timeouts,
    ...(replayJournal === undefined ? {} : { replayJournal }),
    turnTimeoutMs,
    ...(taskTokenBudget === undefined ? {} : { taskTokenBudget }),
    isolatedAudit: {
      auditModule: join(root, 'packages/alaira/audit/src/index.ts'),
      policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
      lockedBridge: join(root, 'alaira-core/hosts-patches', bridgeFile),
      sdkServer: join(root, 'packages/sdk/server/src/index.ts'),
      revision,
      maxRecords,
      // `skill` is added as read-only per evaluation when the canonical profile registers skills (IsolatedDshPolicyAudit).
      classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' },
    },
  }
}
