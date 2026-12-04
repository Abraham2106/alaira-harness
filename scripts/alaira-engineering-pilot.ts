/** Explicit local engineering pilot; never a preregistered scientific run. */
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../packages/alaira/task-suite/src/catalog.ts'
import { splitTaskCatalog } from '../packages/alaira/task-suite/src/partitions.ts'
import { SelfImprovingJournal } from '../packages/alaira/self-improving/src/journal.ts'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = repo
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')
const archived = (rel: string) => rel.replace(/^planificacion\//, 'alaira/archivo/planificacion/')
async function main() {
  const amendmentPath = join(workspace, archived('planificacion/evidencias/G4-engineering-local-c1-2026-11-13.json'))
  const bytes = await readFile(amendmentPath)
  const pilot = JSON.parse(bytes.toString())
  const preregBytes = await readFile(join(workspace, archived(pilot.preregistration)))
  if (pilot.version !== 1 || pilot.kind !== 'local-engineering-pilot-not-study' || sha(preregBytes) !== pilot.preregistrationSha256) throw new Error('Pilot or historical preregistration identity invalid')
  const prereg = JSON.parse(preregBytes.toString())
  const cfg = pilot.hostConfig
  if (pilot.condition !== 'C1' || cfg.maxRounds !== 1 || cfg.candidateCount !== 1 || cfg.repetitions !== 1 || cfg.costBudget !== 8000 || cfg.tauPar !== 3 || cfg.rho !== 0.1 || cfg.partitionSeed !== prereg.partitionSeed || JSON.stringify(cfg.gateAblation) !== '{"C1":true}' || !prereg.proposerSeeds.includes(cfg.proposerSeed) || cfg.proposerTemperature !== 0.7) throw new Error('Pilot settings differ from frozen engineering amendment')
  if (pilot.modelSha256 !== prereg.modelFamilies.local.weightSha256 || pilot.catalogHash !== prereg.catalog.hash || pilot.splitsHash !== prereg.splitsHash) throw new Error('Pilot assets differ from historical pins')
  const catalogDirectory = join(workspace, pilot.catalogDirectory.replace(/^deepseek-harness\//, ''))
  const catalog = loadTaskCatalog(catalogDirectory)
  if (catalog.hash !== pilot.catalogHash || splitTaskCatalog(catalog, { seed:cfg.partitionSeed }).splitsHash !== pilot.splitsHash) throw new Error('Catalog or split differs from pin')
  const model = join(workspace, pilot.model)
  const modelHash = createHash('sha256'); for await (const chunk of createReadStream(model)) modelHash.update(chunk as Buffer)
  if (modelHash.digest('hex') !== pilot.modelSha256) throw new Error('Model weight differs from pin')
  const home = join(workspace, pilot.home)
  const temp = await mkdtemp(join(tmpdir(), 'alaira-engineering-'))
  try {
    const configPath = join(temp, 'host.json')
    await writeFile(configPath, JSON.stringify({ ...cfg, catalogDirectory }), { flag:'wx', mode:0o600 })
    const child = spawn(process.execPath, [join(repo,'scripts/alaira-native-baseline.mjs'), '--operation','campaign', '--model',model, '--runtime',join(workspace,pilot.runtime), '--home',home, '--host-config',configPath], { stdio:'inherit', windowsHide:true })
    const code = await new Promise<number | null>((ok, fail) => { child.once('error', fail); child.once('exit', ok) })
    if (code !== 0) throw new Error(`Engineering campaign failed (${code})`)
    const receiptBytes = await readFile(join(home,'receipt.json'))
    const receipt = JSON.parse(receiptBytes.toString())
    if (receipt.status !== 'campaign-returned' || receipt.campaign?.campaignId !== cfg.campaignId || receipt.model?.sha256 !== pilot.modelSha256) throw new Error('Engineering launcher receipt mismatch')
    const journal = await SelfImprovingJournal.open(receipt.paths.journal)
    try {
      const records = journal.readSteps()
      if (!records.some(r => r.step === 'round_start') || !records.some(r => r.step === 'campaign_stop') || records.some(r => r.campaignId !== cfg.campaignId) || records.filter(r => r.step === 'round_start').some(r => JSON.stringify(r.payload.proposerSampling) !== JSON.stringify({ seed:cfg.proposerSeed,temperature:cfg.proposerTemperature }))) throw new Error('Engineering journal mismatch')
      await writeFile(join(home,'engineering-receipt.json'), JSON.stringify({ kind:'local-engineering-pilot-not-study', paperValid:false, amendmentSha256:sha(bytes), preregistrationSha256:sha(preregBytes), catalogHash:pilot.catalogHash, splitsHash:pilot.splitsHash, modelSha256:pilot.modelSha256, campaignId:cfg.campaignId, costBudgetSemantics:pilot.costBudgetSemantics, journalStepsSha256:sha(Buffer.from(JSON.stringify(records))), launcherReceiptSha256:sha(receiptBytes), limitation:'Engineering campaign only; no complete study or sealed results are claimed.' }, null, 2)+'\n', { flag:'wx' })
    } finally { journal.close() }
  } finally { await rm(temp, { recursive:true,force:true }) }
}
main().catch((error) => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1 })
