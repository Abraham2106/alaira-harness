import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir, userInfo } from 'node:os'
import { join } from 'node:path'
import type { LauncherConfig } from '../../alaira-core/src/launcher/config.ts'
import { loadTaskCatalog } from '../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../alaira-core/src/tasks/partitions.ts'
import { EgressProxy } from '../eficiencia/egress/proxy.ts'
import { digest, parseOutboundRequest } from '../eficiencia/egress/request.ts'
import { FixtureIndex } from '../eficiencia/egress/provenance.ts'
import type { EgressScope } from '../eficiencia/egress/policy.ts'
import { readMixAttemptReceipts, type MixAttemptReceipt } from '../eficiencia/round/attempt-receipt.ts'
import { EvaluationEnvironment } from '../eficiencia/round/environment.ts'
import { openGenerationBudget } from '../eficiencia/round/persistent-budget.mjs'
import { acquireRoundLock } from '../eficiencia/round/receipts.ts'
import { startScriptedToolModel } from '../eficiencia/testing/scripted-model.mjs'
import { BASELINE_MODEL, projectBaseline } from './baseline-wire.ts'
import { rateLimitDeadline } from './retry-window.mjs'

const APPROVED = 'eb25df9903da45e75a451d1cfb2888b0037f1991f2ad2a9c6674ef7c4345693c'
const CAP = 1_180_000, CONTEXT = 1_048_576, OUTPUT = 4096
const OPENROUTER = 'https://openrouter.ai/api/v1'
const priorLauncherRevision = '2411e68773bd1e8c19b2336f2391a9d7459b85fb61a2e50e998e488d0e9fb0b3'
const preCanonicalReaderRevision = 'b54bd1c681748848149b9ca15c2f2c444ee510aee2a888126e2a90167605826e'

function evaluationFailure(error: unknown): string {
  const nested = (e: unknown): string[] => e instanceof Error
    ? [e.message, ...nested(e.cause), ...(e instanceof AggregateError ? e.errors.flatMap(nested) : [])] : []
  const messages = nested(error)
  if (messages.some(m=>/^dsh-sdk: turn did not complete/.test(m))) {
    const kind = messages.find(m=>/^dsh-sdk: turn did not complete/.test(m))?.match(/\((error|interrupted|cancelled|max-turns|max-tokens|missing reason)\)$/)?.[1]
    return kind ? 'turn-not-complete:'+kind : 'turn-not-complete'
  }
  if (messages.includes('runtime did not acknowledge shutdown and exit cleanly')) return 'runtime-shutdown'
  if (messages.includes('dsh-sdk: invalid evaluation audit response')) return 'audit-response'
  if (messages.includes('DSH SDK evaluation cleanup failed')) return 'runtime-cleanup'
  if (messages.some(m=>/timed out|timeout/i.test(m))) return 'deadline'
  return 'evaluator-rejection'
}

const lockedTools = { tools: ['glob', 'grep', 'read'], contextBoundary: true } as const

export async function runApprovedBaseline(root: string, config: LauncherConfig, live: boolean, nextWindow = false, finishThree = false) {
  const outputLimit = finishThree ? null : OUTPUT
  if (!config.run || config.run.partitionSeed !== 'agent-v1-mix' || config.model.model !== BASELINE_MODEL ||
      config.model.provider !== 'openrouter') throw new Error('approved baseline configuration mismatch')
  const rootRuns = join(root, '.runtime/campaigns')
  const { digest: approvalDigest, ...approved } = JSON.parse(readFileSync(join(rootRuns, 'mix-baseline-disclosure.draft.json'), 'utf8'))
  if (approvalDigest !== APPROVED || digest(JSON.stringify(approved)) !== APPROVED || approved.stage !== 'baseline-held-in-only') throw new Error('approved payload digest mismatch')
  const catalog = loadTaskCatalog(config.run.catalogDirectory)
  const split = splitTaskCatalog(catalog, { seed: config.run.partitionSeed })
  if (approved.catalog !== catalog.hash || approved.split !== split.splitsHash ||
      JSON.stringify(approved.tasks.map((t: any) => t.id)) !== JSON.stringify(split.heldIn.tasks.map(t => t.id))) throw new Error('approved catalog or partition changed')
  const byId = new Map(catalog.list().map(t => [t.manifest.id, t]))
  const cases = (approved.tasks as { id: string, version: string, instructionHash: string, fixtures: unknown }[]).map(a => {
    const task = byId.get(a.id)
    if (!task || task.manifest.modality !== 'text') throw new Error('approved task is not a text fixture')
    const input = task.manifest.input
    const fixtures = Object.entries(input.fixtures).sort(([a], [b]) => a.localeCompare(b)).map(([path, value]) => ({ path, hash: digest(value) }))
    if (a.version !== task.manifest.version || typeof input.instructions !== 'string' || a.instructionHash !== digest(input.instructions) ||
        JSON.stringify(fixtures) !== JSON.stringify(a.fixtures)) throw new Error('approved fixture changed')
    return { task, instructions: input.instructions }
  })
  let pendingOriginal: string | null = null
  if (nextWindow) {
    if (!live) throw new Error('next-window selection is only for the approved baseline')
    const original = readMixAttemptReceipts(join(rootRuns,'mix-approved-baseline-v1','attempts.jsonl'))
    if (original.length !== 1 || original[0].complete || original[0].rateLimit !== 'daily' || original[0].egress?.forwarded !== 1 ||
        original[0].budget?.unsettled !== 1 || original[0].task !== cases[0].task.manifest.id) {
      throw new Error('the prior window does not match the one known daily pause')
    }
    if (Date.now() < rateLimitDeadline(original[0])) return 75
    // Preserve that reservation and its unknown usage. Do not re-run that task with a fresh budget.
    pendingOriginal = original[0].task
  }
  const previousDir=join(rootRuns,'mix-approved-baseline-after-daily-v1')
  const trio=['ax-xref-02-quarry','ax-xref-06-summit','ax-xref-07-estuary']
  const selected = finishThree ? cases.filter(c=>trio.includes(c.task.manifest.id)) : cases
  const previousAt = new Map<string,MixAttemptReceipt>()
  const comparisonDir=join(rootRuns,'mix-approved-xref-recovery-v1')
  const alreadyFinished = new Set<string>()
  if (finishThree) {
    if (existsSync(join(comparisonDir,'window.lock'))) throw new Error('16k experiment is still in flight; do not duplicate')
    const recovered=join(comparisonDir,'attempts.jsonl')
    if (existsSync(recovered)) for (const row of readMixAttemptReceipts(recovered)) {
      if (row.complete && existsSync(join(comparisonDir,row.task+'.summary.txt'))) alreadyFinished.add(row.task)
      if (row.rateLimit && Date.now()<rateLimitDeadline(row)) return row.rateLimit==='daily'?75:74
    }
    if (existsSync(join(previousDir,'window.lock'))) throw new Error('previous mix process still holds its lock')
    for (const row of readMixAttemptReceipts(join(previousDir,'attempts.jsonl'))) {
      previousAt.set(row.task,row)
    }
    if (selected.length!==3 || trio.some(id=>{const r=previousAt.get(id);return !r || r.complete || r.evaluatorFailure!=='turn-not-complete:max-tokens' || r.budget?.unsettled!==0})) throw new Error('three-case recovery requires settled max-tokens receipts')
    const latestLimit=[...previousAt.values()].filter(r=>r.rateLimit).sort((a,b)=>Date.parse(b.at ?? '')-Date.parse(a.at ?? ''))[0]
    if (latestLimit && Date.now()<rateLimitDeadline(latestLimit)) return latestLimit.rateLimit==='daily'?75:74
  }
  const dir = join(rootRuns, finishThree ? 'mix-approved-xref-measured-v2' : nextWindow ? 'mix-approved-baseline-after-daily-v1' : live ? 'mix-approved-baseline-v1' : 'mix-approved-baseline-check-v2')
  mkdirSync(dir, { recursive: true })
  const unlock = acquireRoundLock(join(dir, 'window.lock'))
  try {
    const environment = new EvaluationEnvironment({ root, dir, model: BASELINE_MODEL, ...(outputLimit===null?{}:{maxOutput:outputLimit,taskDeadlineMs:300_000}), baseComponents: lockedTools, change: {}, minimalPersona: true })
    const runtimeFiles = ['alaira/mix/baseline-wire.ts', 'alaira/mix/approved-baseline.ts', 'alaira/eficiencia/round/persistent-budget.mjs',
      'alaira/eficiencia/egress/generation-usage.mjs', 'alaira-core/hosts-patches/tool-surface.mjs']
    const revisions = runtimeFiles.map(p => digest(readFileSync(join(root,p), 'utf8')))
    const priorBudgetRevision='6a12576c2ab9407cf9e4e77ab9d59c2a74c9380564fadc89e7c37d1053a0fa1c'
    const launcherRevision = revisions[1]
    const identityFor = (launcher: string) => digest(JSON.stringify([APPROVED, live, pendingOriginal, CAP, CONTEXT, OUTPUT,
      environment.patches.base, EvaluationEnvironment.pins(root), revisions[0], launcher, ...(launcher===priorLauncherRevision ? [priorBudgetRevision,...revisions.slice(3)] : revisions.slice(2)), ...(finishThree?[trio,outputLimit,'measure-only']:[])]))
    let identity = identityFor(launcherRevision)
    const planPath = join(dir, 'plan.json')
    if (existsSync(planPath)) {
      const previousIdentity = JSON.parse(readFileSync(planPath, 'utf8')).identity
      // This revision changes only orchestration and diagnostic receipts, never task inputs, tool or verifier settings.
      if (nextWindow && previousIdentity === identityFor(priorLauncherRevision)) identity = previousIdentity
      if (previousIdentity === identityFor(preCanonicalReaderRevision)) identity = previousIdentity
      if (previousIdentity !== identity) throw new Error('baseline plan changed: do not blend receipts')
    } else writeFileSync(planPath, JSON.stringify({ identity, digest: APPROVED, live, cap: finishThree?null:CAP, cases: selected.length, pendingOriginal, ...(finishThree?{outputLimit, cohort:trio}: {}) }), { flag: 'wx' })
    const rows = join(dir, 'attempts.jsonl')
    const preceding = existsSync(rows) ? readMixAttemptReceipts(rows) : []
    if (preceding.some(r=>r.identity !== identity)) throw new Error('baseline receipt identity mismatch')
    let key = 'loopback-only'
    if (live) {
      if (!process.env.OPENROUTER_API_KEY && existsSync(join(root, '.env.local'))) process.loadEnvFile(join(root, '.env.local'))
      key = process.env.OPENROUTER_API_KEY?.trim() ?? ''
      if (!key) throw new Error('the configured primary OpenRouter credential is unavailable')
    }
    // Settings and schemas derive only from the closed projection. No captured ambient prompts are trusted.
    const source = JSON.stringify({ model:BASELINE_MODEL, max_tokens:outputLimit, tools:['glob','grep','read'].map(name=>({function:{name}})),
      messages:[{role:'user',content:'synthetic shape probe'}] })
    const pinned = parseOutboundRequest(projectBaseline(source,'synthetic shape probe',outputLimit),'synthetic shape probe')
    const mock = live ? null : await startScriptedToolModel()
    const proxy = await new EgressProxy({ upstream: mock?.url ?? OPENROUTER, key, minGapMs: live ? 8000 : 0,
      log: join(dir,'egress.jsonl') }).start()
    try {
      const sdk = environment.bind(proxy.url,'guarded')
      const historicalUnfinished = preceding.filter(r=>!r.complete)
      // Prioritize untouched cases; a resumed run must not repeat an incomplete paid turn automatically.
      const unfinished = new Set(historicalUnfinished.map(r=>r.task))
      let incomplete = pendingOriginal !== null
      for (const {task,instructions} of live ? selected : selected.slice(0,1)) {
        const id = task.manifest.id
        if (alreadyFinished.has(id) || id === pendingOriginal || preceding.some(r=>r.task === id && r.complete)) continue
        const prior = preceding.filter(r=>r.task===id).at(-1)
        // A killed process may have billed calls without writing the attempt receipt. Preserve its ledger.
        if ((!prior && existsSync(join(dir,id+'.tokens.jsonl'))) || (unfinished.has(id) && !prior?.rateLimit)) {
          incomplete = true
          continue
        }
        if (prior?.rateLimit) {
          if (Date.now() < rateLimitDeadline(prior)) return prior.rateLimit==='daily'?75:74
          if (prior.budget?.unsettled) { incomplete = true; continue }
        }
        const usageFile=join(dir,id+'.usage.jsonl')
        if (finishThree && !prior && existsSync(usageFile)) { incomplete=true; continue }
        let confirmed=0, unknown=0, started=0
        const metering = finishThree ? {
          reserve:()=>{
            const call=++started; unknown++
            appendFileSync(usageFile,JSON.stringify({type:'dispatch',call})+'\n',{flush:true})
            return (total?:number)=>{
              if (!Number.isSafeInteger(total) || total===undefined || total<0) return
              confirmed+=total; unknown--
              appendFileSync(usageFile,JSON.stringify({type:'usage',call,total})+'\n',{flush:true})
            }
          },
          snapshot:()=>({cap:null,charged:confirmed,remaining:null,reserved:started,unsettled:unknown,discrepant:false}),
        } : openGenerationBudget(join(dir,id+'.tokens.jsonl'),{identity:digest(identity+id),cap:CAP,upperBound:()=>CONTEXT+OUTPUT})
        const scope: EgressScope = { task:id, arm:'base', instructions, model:BASELINE_MODEL,maxTokens:outputLimit,
          toolsDigest:pinned.toolsDigest,systemDigest:pinned.systemDigest,staticOptionsDigest:pinned.staticOptionsDigest,
          reminders:{}, skills:new Set(),skillCatalogs:new Set(),fixtures:new FixtureIndex(task.manifest.input.fixtures,true),
          forbidden:{strings:[root,homedir(),userInfo().username,'.env.local','OPENROUTER_API_KEY','sk-or-',key]
            .flatMap(s=>[s,s.replace(/\\/g,'/')]).filter(s=>s.length>3), patterns:[/Time sampled/,/\btime zone\b/i]},
          projectRequest: raw=>projectBaseline(raw,instructions,outputLimit),meterGeneration:metering.reserve }
        let artifactText: string | undefined
        const result=await proxy.within(scope,()=>sdk.evaluate(task,'base',finishThree?artifact=>{ artifactText=artifact.text }:undefined))
        const value=result.result.status==='fulfilled'?result.result.value:null
        const budget=metering.snapshot()
        const complete=Boolean((value?.status==='pass' || value?.status==='fail') && value?.cost.complete && value.policyAudit?.state==='complete' && budget.unsettled===0 && !budget.discrepant && !result.report.blocked)
        const row={at:new Date().toISOString(),identity,launcherRevision,task:id,live,complete,status:value?.status ?? 'incomplete',
          evaluatorFailure:result.result.status==='rejected'?evaluationFailure(result.result.reason):null,
          reportedCost:value?.cost ?? null, violations:value?.policyAudit?.violations ?? null,budget,
          requests:result.report.forwarded, blocked:result.report.blocked, rules:[...new Set(result.report.violations.map(v=>v.rule))],
          rateLimit:result.report.rateLimit, retryAfterSeconds:result.report.retryAfterSeconds ?? null }
        if (finishThree && complete && typeof artifactText==='string') writeFileSync(join(dir,id+'.summary.txt'),artifactText,{flag:'wx',mode:0o600})
        appendFileSync(rows,JSON.stringify(row)+'\n',{flush:true})
        console.log(JSON.stringify(row))
        if (result.report.rateLimit) return result.report.rateLimit==='daily'?75:74
        if (!complete) {
          incomplete = true
          // A local failure belongs to this case, not to the cohort. Ledger corruption is different.
          if (!live || budget.discrepant) return 70
        }
      }
      return incomplete ? 70 : 0
    } finally { proxy.close(); mock?.close() }
  } finally { unlock() }
}
