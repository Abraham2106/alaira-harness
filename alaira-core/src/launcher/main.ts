/**
 * `alaira` launcher (ADR-D4): the single composition root for campaigns, outside deepseek-harness.
 *
 *   alaira validate <config.json>   check the configuration and the root separation; no side effects
 *   alaira plan <config.json>       validate and print what a run would compose, including the GPU lock state
 *   alaira run <config.json>        run the campaign (requires "enabled": true and a "run" block); see compose.ts
 *
 * Self-improvement stays off unless `enabled: true` is set in the configuration.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SchemaError } from '../schema.ts'
import { assertDisjointRoots } from '../proposer/root.ts'
import { parseLauncherConfig, type LauncherConfig } from './config.ts'
import { runCampaignFromConfig } from './compose.ts'
import { evalMain } from './eval-main.ts'

export interface LauncherOutput {
  readonly code: number
  readonly lines: readonly string[]
}

export interface CampaignPlan {
  readonly campaignId: string
  readonly enabled: boolean
  readonly journal: string
  readonly ledger: string
  readonly events: string | null
  readonly manifest: string
  readonly proposerRoot: string
  readonly host: string
  readonly model: string
  readonly gpuLock: { readonly path: string, readonly held: boolean }
}

export function planCampaign(config: LauncherConfig): CampaignPlan {
  const campaignDir = join(config.roots.evaluator, 'campaigns', config.campaignId)
  return Object.freeze({
    campaignId: config.campaignId,
    enabled: config.enabled === true,
    journal: join(campaignDir, 'journal.sqlite'),
    ledger: join(config.roots.evaluator, 'ledger.sqlite'),
    events: config.events?.jsonl === true ? join(campaignDir, 'events.jsonl') : null,
    manifest: join(campaignDir, 'manifest.json'),
    proposerRoot: join(config.roots.proposer, config.campaignId),
    host: config.host.kind === 'dsh-sdk' ? `${config.host.kind}:${config.host.command}` : config.host.kind,
    model: `${config.model.provider}/${config.model.model}`,
    gpuLock: { path: config.gpu.lockPath, held: existsSync(config.gpu.lockPath) },
  })
}

async function load(path: string | undefined): Promise<LauncherConfig> {
  if (path === undefined) throw new UsageError('missing <config.json>')
  const config = parseLauncherConfig(readFileSync(path, 'utf8'))
  await assertDisjointRoots(config.roots.evaluator, config.roots.proposer)
  return config
}

class UsageError extends Error {}

const USAGE = 'usage: alaira <validate|plan|run> <config.json>'

export async function main(argv: readonly string[]): Promise<LauncherOutput> {
  const [command, path] = argv
  if (command === 'eval') return evalMain(argv.slice(1))
  try {
    if (command === 'validate') {
      const config = await load(path)
      return { code: 0, lines: [`ok: ${config.campaignId} (self-improvement ${config.enabled === true ? 'enabled' : 'off'})`] }
    }
    if (command === 'plan') return { code: 0, lines: [JSON.stringify(planCampaign(await load(path)), null, 2)] }
    if (command === 'run') {
      const output = await runCampaignFromConfig(await load(path))
      return { code: 0, lines: [JSON.stringify({ stopReason: output.result.stopReason, rounds: output.result.roundsCompleted,
        profileBefore: output.profileBefore, profileAfter: output.profileAfter, manifestDigest: output.manifestDigest,
        events: output.eventsPath, report: output.reportPath }, null, 2)] }
    }
    return { code: 2, lines: [USAGE] }
  } catch (error) {
    if (error instanceof UsageError) return { code: 2, lines: [error.message, USAGE] }
    if (error instanceof SchemaError) return { code: 1, lines: error.issues.map(issue => `config: ${issue.path.join('.') || '(root)'}: ${issue.message}`) }
    return { code: 1, lines: [error instanceof Error ? error.message : String(error)] }
  }
}
