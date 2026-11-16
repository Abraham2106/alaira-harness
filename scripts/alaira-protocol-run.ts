/** Launch one supported local optimization run from a frozen execution amendment.
 * This produces a campaign receipt, not a scientific study receipt: per-task outcomes are not durable yet. */
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { buildExecutionPlan } from '../packages/alaira/protocol/src/execution-plan.ts'
import { loadTaskCatalog } from '../packages/alaira/task-suite/src/catalog.ts'
import { splitTaskCatalog } from '../packages/alaira/task-suite/src/partitions.ts'
import { SelfImprovingJournal } from '../packages/alaira/self-improving/src/journal.ts'

async function main() {
  const names = ['preregistration','amendment','run','model','runtime','home','evaluation-config'] as const
  const stringOptions = Object.fromEntries(names.map(n => [n, { type: 'string' }])) as Record<typeof names[number], { type: 'string' }>
  const { values } = parseArgs({ options: { ...stringOptions, list: { type: 'boolean' } } })
  const option = (name: typeof names[number]): string => {
    const value = values[name]
    if (!value) throw new Error(`--${name} is required`)
    return value
  }
  for (const name of ['preregistration', 'amendment'] as const) {
    const value = values[name]
    if (!value || !isAbsolute(value)) throw new Error(`--${name} is required as an absolute path`)
  }
  const preregBytes = await readFile(option('preregistration'))
  const amendmentBytes = await readFile(option('amendment'))
  const prereg = JSON.parse(preregBytes.toString())
  const amendment = JSON.parse(amendmentBytes.toString())
  const plan = buildExecutionPlan(preregBytes, amendmentBytes)
  if (values.list) { console.log(JSON.stringify(plan, null, 2)); return }
  for (const name of names.slice(2)) {
    const value = values[name]
    if (!value || (name !== 'run' && !isAbsolute(value))) throw new Error(`--${name} is required${name === 'run' ? '' : ' as an absolute path'}`)
  }
  const run = plan.runs.find(r => r.id === values.run)
  if (!run) throw new Error('Run is not in the amended plan')
  if (run.model.family !== 'local' || run.model.driverId !== 'alaira-llamacpp' || !['C1','C3'].includes(run.condition.id)) throw new Error('Unsupported condition or driver: C0 baseline, C2/C4 sealed checkpoints, C5 external proposer, C6 transfer, C7 manual and API dispatch require separate real execution paths')
  const modelHash = createHash('sha256'); for await (const chunk of createReadStream(option('model'))) modelHash.update(chunk as Buffer)
  if (modelHash.digest('hex') !== run.model.fingerprint) throw new Error('Model does not match preregistered weight hash')
  const catalogDirectory = resolve(option('preregistration'), '../../..', amendment.campaign === 'pilot' ? prereg.catalog.directory : prereg.confirmatory.directory)
  const catalog = loadTaskCatalog(catalogDirectory)
  if (catalog.hash !== (amendment.campaign === 'pilot' ? prereg.catalog.hash : prereg.confirmatory.catalogHash)) throw new Error('Catalog hash mismatch')
  if (splitTaskCatalog(catalog, { seed: run.host.partitionSeed }).splitsHash !== prereg[amendment.campaign].preregistrationManifest.splitsHash) throw new Error('Split hash mismatch')
  const evaluation = JSON.parse(await readFile(option('evaluation-config'), 'utf8'))
  if (!evaluation || typeof evaluation !== 'object' || Array.isArray(evaluation) || Object.keys(evaluation).some(k => !['evaluationDocker','evaluationGitExecutable'].includes(k))) throw new Error('Invalid evaluation config')
  const campaignId = `protocol-${plan.amendmentSha256.slice(0, 16)}-${run.id}`
  const config = { ...run.host, ...evaluation, catalogDirectory, campaignId }
  const { enabled: _enabled, ...launcherConfig } = config
  const temp = await mkdtemp(join(tmpdir(), 'alaira-protocol-'))
  try {
    const configPath = join(temp, 'host.json')
    await writeFile(configPath, JSON.stringify(launcherConfig), { flag:'wx', mode:0o600 })
    const child = spawn(process.execPath, [resolve('scripts/alaira-native-baseline.mjs'), '--model', option('model'), '--runtime', option('runtime'), '--home', option('home'), '--host-config', configPath, '--operation', 'campaign'], { stdio:'inherit', windowsHide:true })
    const code = await new Promise<number | null>((ok, fail) => { child.once('error', fail); child.once('exit', ok) })
    if (code !== 0) throw new Error(`Campaign launcher failed (${code})`)
    const receiptPath = join(option('home'), 'receipt.json')
    const receipt = JSON.parse(await readFile(receiptPath, 'utf8'))
    if (receipt.status !== 'campaign-returned' || receipt.campaign?.campaignId !== campaignId || receipt.model?.sha256 !== run.model.fingerprint) throw new Error('Campaign receipt does not match planned run')
    const journal = await SelfImprovingJournal.open(receipt.paths.journal)
    try {
      const records = journal.readSteps()
      if (records.length === 0 || !records.some(r => r.step === 'round_start') || records.some(r => r.campaignId !== campaignId) || !records.some(r => r.step === 'campaign_stop') || records.filter(r => r.step === 'round_start').some(r => JSON.stringify(r.payload.proposerSampling) !== JSON.stringify({ seed: run.proposerSeed, temperature: run.proposerTemperature }))) throw new Error('Journal does not match planned campaign and sampling')
      const bound = { kind:'observed-campaign-only', studyReceipt:false, preregistrationSha256:plan.preregistrationSha256, amendmentSha256:plan.amendmentSha256, manifestDigest:plan.manifestDigest, runId:run.id, condition:run.condition.id, proposerSeed:run.proposerSeed, modelFingerprint:run.model.fingerprint, profileNamespace:run.profileNamespace, campaignId, journalStepsSha256:createHash('sha256').update(JSON.stringify(records)).digest('hex'), journalStepCount:records.length, launcherReceiptSha256:createHash('sha256').update(await readFile(receiptPath)).digest('hex'), limitations:['Per-task repetition and evaluation-seed outcomes, complete costs, and sealed results are not durably available; this is not an admissible scientific result.'] }
      await writeFile(join(option('home'), 'protocol-campaign-receipt.json'), JSON.stringify(bound, null, 2) + '\n', { flag:'wx' })
    } finally { journal.close() }
  } finally { await rm(temp, { recursive:true, force:true }) }
}
main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1 })
