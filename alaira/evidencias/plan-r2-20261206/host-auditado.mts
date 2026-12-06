// Minimal experiment: embed an audited DSH evaluator through the existing seam. Not production code.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
const mono = process.env.ALAIRA_ROOT ?? process.cwd()
const imp = (p: string) => import(pathToFileURL(join(mono, p)).href)
const { parseLauncherConfig } = await imp('alaira-core/src/launcher/config.ts')
const { runCampaignFromConfig } = await imp('alaira-core/src/launcher/compose.ts')
const { DshSdkTaskEvaluator } = await imp('alaira-core/src/hosts/dsh-sdk/index.ts')
const [configPath, providerPatch, mode] = process.argv.slice(2)
const config = parseLauncherConfig(readFileSync(configPath, 'utf8'))
const env: Record<string, string> = { DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED' }
for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'OPENROUTER_API_KEY']) if (process.env[k]) env[k] = process.env[k]!
const evaluator = new DshSdkTaskEvaluator({
  launch: {
    nodePath: process.execPath,
    nodeArgs: ['--import', pathToFileURL(join(mono, 'node_modules/tsx/dist/esm/index.mjs')).href],
    dshBin: join(mono, 'apps/cli/src/bin.ts'),
    patches: [join(mono, 'apps/cli/src/sdk-source.cordis.patch.yml'), providerPatch],
    env: { ...env, TSX_TSCONFIG_PATH: join(mono, 'apps/cli/tsconfig.json') },
  },
  workRoot: join(config.roots.evaluator, 'work'),
  timeouts: { initializeMs: 60000, requestMs: 60000 }, turnTimeoutMs: 120000,
  isolatedAudit: {
    auditModule: join(mono, 'packages/alaira/audit/src/index.ts'),
    policyModule: join(mono, 'packages/alaira/tool-policy/src/index.ts'),
    lockedBridge: join(mono, 'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs'),
    sdkServer: join(mono, 'packages/sdk/server/src/index.ts'),
    revision: 'plan-r2-e3', maxRecords: 1000,
  },
})
const seams = mode === 'plain' ? { evaluator } : { auditedDshEvaluator: evaluator }
const out = await runCampaignFromConfig(config, seams)
console.log(JSON.stringify({ stopReason: out.result.stopReason, rounds: out.result.roundsCompleted, profileBefore: out.profileBefore, profileAfter: out.profileAfter, report: out.reportPath }, null, 2))
