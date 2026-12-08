#!/usr/bin/env node
/** Reproduce the local research evidence without sending requests to a provider. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../', import.meta.url))
const runtime = '.runtime/campaigns'
const run = (tool, args) => execFileSync(tool, args, { cwd: root, encoding: 'utf8', windowsHide:true })
const python = (script, ...args) => JSON.parse(run('python', ['-B','alaira-core/scripts/'+script+'.py',...args]))
const receipt = id => runtime+'/scout-'+id+'/receipts.jsonl'
const evidence = id => runtime+'/'+id+'/evaluator/campaigns/'+id
const present = path => existsSync(join(root,path))
const recent = readFileSync(join(root,receipt('context-wire4')),'utf8').trim().split(/\r?\n/).map(s=>JSON.parse(s))
const localWire = recent.find(row=>Object.hasOwn(row,'wireRequests'))
if (recent.at(-1)?.terminal !== 'complete' || localWire?.wireRequests !== 2 ||
    localWire?.ambientRequests !== 0 || localWire.requestShapes?.[1]?.toolSchemas !== 3) {
  throw Error('The archived loopback receipts did not establish the privacy and tool-surface controls')
}
const historical = ['dsh-api-v1-r1','dsh-api-v1-hard-r1'].map(id=>python('rsi-radiografia',evidence(id)))
const lean = receipt('tinsel-cleanlean1')
const repeat = receipt('tinsel-cleanrepeat1')
const enumeration = receipt('tinsel-cleanenumeration1')
const terminal = path => present(path) && Object.hasOwn(
  JSON.parse(readFileSync(join(root,path),'utf8').trim().split(/\r?\n/).at(-1)), 'terminal')
const scout = path => present(path) ? python('rsi-score-scout',path) : {status:'not-started'}
let repetition = null
let budgetReplay = null
if (terminal(lean) && terminal(repeat)) {
  try {
    repetition = python('rsi-score-scout',lean,'--repeat',repeat)
    budgetReplay = python('rsi-score-scout',lean,'--repeat',repeat,'--matched-budget')
  } catch {
    repetition = {status:'not-comparable'}
  }
}
const labelLive = receipt('tinsel-readlabel3')
const labelRemaining = receipt('tinsel-readlabel-remaining1')
const labelPart1 = scout(labelLive), labelPart2 = scout(labelRemaining)
const labelIndividuals = readdirSync(join(root,runtime),{withFileTypes:true})
  .filter(entry=>entry.isDirectory() && /^scout-tinsel-readlabel-(canary|count|dispatch)[0-9]+$/.test(entry.name))
  .map(entry=>entry.name.slice('scout-'.length)).sort().map(id=>({id,...scout(receipt(id))}))
const labelPaced = readdirSync(join(root,runtime),{withFileTypes:true})
  .filter(entry=>entry.isDirectory() && /^scout-tinsel-readlabel-(canary|count|dispatch)paced[0-9]+$/.test(entry.name))
  .map(entry=>entry.name.slice('scout-'.length)).sort().map(id=>({id,...scout(receipt(id))}))
const pacedParts = labelPaced.filter(part=>part.complete).map(part=>receipt(part.id))
const labelPacedCombined = pacedParts.length >= 3 ? python('rsi-score-scout',pacedParts[0],
  '--paced-study',...pacedParts.slice(1).flatMap(path=>['--join-read-label',path])) : null
const pacedBackup = receipt('tinsel-readlabel-backuppaced1')
const labelPacedBackup = scout(pacedBackup)
const labelPacedFull = labelPacedCombined && labelPacedBackup.complete ? python('rsi-score-scout',pacedParts[0],
  '--paced-study',...[...pacedParts.slice(1),pacedBackup].flatMap(path=>['--join-read-label',path])) : null
const parts = [
  ...(labelPart2.complete ? [labelRemaining] : []),
  ...labelIndividuals.filter(part=>part.complete).map(part=>receipt(part.id)),
]
const extraPairs = Number(labelPart2.complete ? labelPart2.observedPairs : 0)
  + labelIndividuals.reduce((n,part)=>n+(part.complete?part.observedPairs:0),0)
const labelCombined = labelPart1.complete && extraPairs >= 3
  ? python('rsi-score-scout',labelLive,...parts.flatMap(path=>['--join-read-label',path])) : null
const tools = scout(lean)
const baseTokens = tools.pairedSummaries?.base.tokens.totalTokens
const candidateTokens = tools.pairedSummaries?.target.tokens.totalTokens
const repeatTokens = repetition?.repeat?.tokens.totalTokens
const observedSavings = tools.complete && baseTokens != null && candidateTokens != null ? baseTokens - candidateTokens : null
const measured = tools.complete && baseTokens != null && candidateTokens != null
  ? baseTokens + candidateTokens + (repeatTokens ?? 0) : null
const validationEconomics = {
  measuredValidationTokens: measured,
  observedSavingsVsFirstBaseline: observedSavings,
  acceptedSavings: null,
  hypotheticalBreakEvenBatches: measured !== null && observedSavings > 0 ? Math.ceil(measured/observedSavings) : null,
  limitation:'Not a forecast: the candidate may be rejected, and observed drift can dominate savings.',
}
const nemotronDir = runtime+'/scout-nemotron-readlabel-canarypaced1'
const nemotronProcessProfile = present(nemotronDir+'/observations.jsonl') && terminal(nemotronDir+'/receipts.jsonl')
  ? JSON.parse(run(process.execPath,['alaira/recipes/scout-interrupted-profile.mjs',nemotronDir])) : null
const reverseRun = present(receipt('tinsel-readlabel-reverse2')) ? 'tinsel-readlabel-reverse2' : 'tinsel-readlabel-reverse1'
const reverseReadReceipt = receipt(reverseRun)
const readPathReverseOrder = present(reverseReadReceipt)
  ? JSON.parse(run(process.execPath,['alaira/recipes/verify-read-replication.mjs','scout-'+reverseRun])) : {decision:'not-started'}
const readBatch = present(receipt('tinsel-read-batch1'))
  ? JSON.parse(run(process.execPath,['alaira/recipes/verify-read-batch.mjs'])) : {decision:'not-started'}
console.log(JSON.stringify({localWire,historical,tools,repetition,budgetReplay,validationEconomics,nemotronProcessProfile,readPathReverseOrder,readBatch,
  learnedPrompt:scout(enumeration),readPathDiagnostic:scout(receipt('tinsel-readlabel1')), readPathRecovery:scout(receipt('tinsel-readlabel2')), readPathLive:labelPart1, readPathRemaining:labelPart2, readPathIndividuals:labelIndividuals, readPathPaced:labelPaced, readPathPacedCombined:labelPacedCombined, readPathPacedBackup:labelPacedBackup, readPathPacedFull:labelPacedFull, readPathTransfer:scout(receipt('nemotron-readlabel-canarypaced1')), readPathCombined:labelCombined, transfer:scout(receipt('nemotron-cleanlean1'))},null,2))
