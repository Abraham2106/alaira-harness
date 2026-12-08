/** Local research commands; never load a credential, start inference or change the active profile. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { nominateFromDevelopment } from './efficiency-proposer.mjs'
import { proposeBoundedReadBatch } from './propose-read-batch.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const data = path => JSON.parse(readFileSync(join(root,path),'utf8'))
const lines = path => readFileSync(join(root,path),'utf8').trim().split(/\r?\n/).map(row=>JSON.parse(row))
const tool = (command,args) => JSON.parse(execFileSync(command,args,{cwd:root,encoding:'utf8',windowsHide:true}))
const usual = 'Usage: alaira recipe <profile|apply|verify|update> --model <tinsel|nemotron>'

export function runRecipeCommand(args) {
  const [cmd, key, alias] = args
  if (args.length !== 3 || key !== '--model' || !['profile','apply','verify','update'].includes(cmd) ||
      !['tinsel','nemotron'].includes(alias)) return { code:2, result:{error:usual} }
  const model = alias === 'tinsel' ? 'stealth/tinsel-alpha' : 'nvidia/nemotron-3.5-lightning:free'
  if (alias === 'nemotron') {
    const directory='.runtime/campaigns/scout-nemotron-readlabel-canarypaced1'
    const available=existsSync(join(root,directory,'observations.jsonl'))&&existsSync(join(root,directory,'receipts.jsonl'))
    const processProfile=(cmd==='profile'||cmd==='verify')&&available
      ? tool(process.execPath,['alaira/recipes/scout-interrupted-profile.mjs',directory]) : null
    return {code:0,result:{model,status:'no-validated-transfer',actionTaken:false,processProfile,
      reason:'The recorded baseline timed out and no paired candidate was measured.'}}
  }
  const evidence = data('alaira/recipes/tinsel/evidence.json')
  const candidatePath = 'alaira/recipes/tinsel/read-path-candidate.json'
  const candidate = existsSync(join(root,candidatePath)) ? data(candidatePath) : null
  const latestPath='alaira/recipes/tinsel/paced-process-profile.json'
  const latest=existsSync(join(root,latestPath))?data(latestPath):null
  switch (cmd) {
    case 'profile': return {code:0,result:{model,latest,olderToolReductionProfile:data('alaira/recipes/tinsel/profile.cleanlean.json')}}
    case 'apply': return { code:0, result:{model,status:'no-component-admitted',profileChanged:false,candidate,
      reason:'The recorded ablations did not establish an admissible improvement.',
      components:evidence.components.map(({id,status,classification})=>({id,status,classification}))} }
    case 'verify': return { code:0, result:tool(process.execPath,['alaira/recipes/verify-evidence.mjs']) }
    case 'update': return { code:0, result:{model,status:'recommendation-only',recipeChanged:false,candidate,
      experimentalNomination:proposeBoundedReadBatch(latest),
      nomination:nominateFromDevelopment(lines('.runtime/campaigns/scout-tinsel-cleanlean1/receipts.jsonl')),
      components:evidence.components} }
  }
}
