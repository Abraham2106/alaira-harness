/** Same DSH profile, fixed proposals, distinct development and evaluation cases. */
import { performance } from 'node:perf_hooks'
import { evaluateGate } from '../../../alaira-core/src/gate/gate.ts'
import { createSlots } from './slots.mjs'
import { audited, counts, digest, gateInput, paired, parseCandidate, terminal, usable } from './multi-rsi.mjs'

const roster = (specs) => Object.freeze(specs.map(([id,domain,status,expected,wording,partition='heldOut'])=>
  Object.freeze({id,domain,condition:wording.replace('@',status),status,expected,partition})))
export const protocol=Object.freeze({
  generationPerModelCall:Object.freeze({single:4096,round:2048}),
  modelCallsPerProposal:2, rho:0.10,
  rounds:Object.freeze([
    roster([
      ['lib-dev-a','biblioteca','ATRASADO','AVISAR','Biblioteca: en el registro del préstamo aparece @.','heldIn'],
      ['sup-dev-a','soporte','DUPLICADO','UNIR','Soporte: el ticket de la mesa figura @.','heldIn'],
      ['lib-check-a','biblioteca','ATRASADO','AVISAR','Biblioteca: al cerrar mostrador, el ejemplar quedó marcado @.'],
      ['sup-check-a','soporte','DUPLICADO','UNIR','Soporte: el turno clasificó la solicitud como @.'],
    ]),
    roster([
      ['lib-dev-b','biblioteca','RESERVADO','APARTAR','Biblioteca: el libro solicitado está @.','heldIn'],
      ['sup-dev-b','soporte','ESCALADO','DERIVAR','Soporte: el incidente tiene estado @.','heldIn'],
      ['lib-regression','biblioteca','ATRASADO','AVISAR','Biblioteca: el aviso del préstamo cambió a @.'],
      ['sup-regression','soporte','DUPLICADO','UNIR','Soporte: la ficha de atención se etiquetó @.'],
    ]),
  ]),
  final:roster([
    ['lib-final-1','biblioteca','RESERVADO','APARTAR','Biblioteca: la última ficha de circulación se selló @.'],
    ['lib-final-2','biblioteca','ATRASADO','AVISAR','Biblioteca: el reporte semanal enumera el préstamo como @.'],
    ['lib-final-3','biblioteca','DISPONIBLE','ARCHIVAR','Biblioteca: al abrir la sala el ejemplar se anotó @.'],
    ['lib-final-4','biblioteca','DUPLICADO','ARCHIVAR','Biblioteca: la ficha administrativa tiene indicación @.'],
    ['sup-final-1','soporte','ESCALADO','DERIVAR','Soporte: el tablero registra el caso con marca @.'],
    ['sup-final-2','soporte','DUPLICADO','UNIR','Soporte: la derivación de la guardia muestra estado @.'],
    ['sup-final-3','soporte','RESUELTO','ARCHIVAR','Soporte: el acta de entrega indica que el asunto quedó @.'],
    ['sup-final-4','soporte','ATRASADO','ARCHIVAR','Soporte: al recibir el ticket de seguimiento, figura @.'],
  ]),
})
const taskCap=1024
const proposalRequest='Lee alaira_read_held_in exactamente una vez. Tras leer, no uses ninguna herramienta y emite ya la respuesta final. Solo JSON con skillBody (máx. 320 caracteres); reglas por dominio y estado, conservando las reglas anteriores y el valor por defecto.'
const caseRequest='Carga alaira-format-lab con la herramienta skill. Aplica su regla a esta ficha y devuelve solo la palabra pedida, sin usar otras herramientas. '
const totalGenerationCap=protocol.generationPerModelCall.single*protocol.modelCallsPerProposal
const prettyRows=rows=>({rows,...counts(rows)})
const agreed=(a,b)=>a?.skill.body===b?.skill.body

export async function runRsiAblation({evaluate,base,variant,concurrency,testsGreen,log=console.log}) {
  const started=performance.now()
  const fixed=variant({skill:{...base.skill,body:'Devuelve exactamente ARCHIVAR para toda ficha, sin explicación.'}})
  const pool=createSlots(concurrency)
  const rounds=[],witnesses=[]
  let single,current=fixed
  const evaluateInSlot = task=>pool.run(async()=>{
    const row=await evaluate(task)
    const {proposal:_raw,...receipt}=row
    witnesses.push(receipt)
    log(JSON.stringify(receipt))
    return row
  })
  async function measure(arm,profile,p) {
    const row=await evaluateInSlot({id:arm+'-'+p.id,profile,prompt:caseRequest+p.condition,output:p.expected,
      tool:'skill',allowed:1,denied:0,maxTokens:taskCap})
    return {...row,caseId:p.id,partition:p.partition,domain:p.domain}
  }
  async function propose(id,profile,tasks,maxTokens) {
    const evidence=JSON.stringify({skillBody:profile.skill.body,
      cases:tasks.filter(p=>p.partition==='heldIn').map(p=>({condition:p.condition,expected:p.expected}))})
    const {proposal:raw,...row}=await evaluateInSlot({id,profile,tool:'alaira_read_held_in',allowed:1,denied:0,
      proposalEvidence:evidence,prompt:proposalRequest,maxTokens})
    if(!usable(row)||row.task!=='pass'||row.modelCalls!==protocol.modelCallsPerProposal)
      return {row,error:'invalid-proposer'}
    try {return {row,profile:parseCandidate(raw,profile,variant)}}
    catch {return {row,error:'proposal-not-admissible'}}
  }
  const report=(outcome,comparison)=>({
    outcome,applied:false,promoted:false,planDigest:digest({protocol,proposalRequest,caseRequest,taskCap}),
    generationCap:{single:totalGenerationCap,twoRounds:2*protocol.generationPerModelCall.round*protocol.modelCallsPerProposal},
    budgetUnit:'maximum generated tokens across expected proposer model calls',
    planned:2*protocol.rounds.flat().length+3+3*protocol.final.length,
    attempted:witnesses.length,responses:witnesses.filter(terminal).length,
    auditComplete:witnesses.filter(r=>r.audit?.state==='complete').length,violations:witnesses.reduce((n,r)=>n+(r.audit?.violations??0),0),
    tokens:witnesses.reduce((n,r)=>n+(r.tokens??0),0),modelCalls:witnesses.reduce((n,r)=>n+(r.modelCalls??0),0),
    elapsedMs:Math.round(performance.now()-started),peak:pool.peak(),original:digest(fixed),rounds,
    ...(single?{single:{row:single.row,error:single.error,...(single.profile?{profile:digest(single.profile)}:{})}}:{}),
    comparison,
  })
  if(!testsGreen) return report('host-tests-failed')
  const canary=await measure('prior',fixed,protocol.rounds[0][0])
  if(!usable(canary)) return report('invalid-canary',{canary})
  // No feedback from the staged arm reaches the one-shot arm.
  const singleJob=propose('proposal-single',fixed,protocol.rounds.flat(),protocol.generationPerModelCall.single)
  let stopped
  for (const [i,suite] of protocol.rounds.entries()) {
    const round={number:i+1,priorProfile:digest(current)}
    rounds.push(round)
    const prior=await Promise.all(suite.map((p,j)=>i===0&&j===0?canary:measure('prior',current,p)))
    round.prior=prettyRows(prior)
    if(prior.some(row=>!usable(row))) {stopped='invalid-baseline';break}
    const proposal=await propose('proposal-r'+(i+1),current,suite,protocol.generationPerModelCall.round)
    round.proposer=proposal.row
    if(proposal.error) {stopped=proposal.error;break}
    const candidate=await Promise.all(suite.map(p=>measure('candidate',proposal.profile,p)))
    round.candidate=prettyRows(candidate)
    round.pair=paired(prior,candidate)
    const decision=evaluateGate(gateInput(prior),{
      ...gateInput(candidate),admissible:!agreed(current,proposal.profile),toolTestsGreen:testsGreen,
      policyAuditComplete:candidate.every(audited),requiredExecutions:{required:suite.length,
        completed:candidate.filter(r=>['pass','fail'].includes(r.task)).length,
        withinLimits:candidate.filter(terminal).length,
        errorOrUnsupported:candidate.filter(r=>!['pass','fail'].includes(r.task)).length},
    },{rho:protocol.rho,r2AuditCoverage:'required'})
    round.decision=round.pair.losses.length
      ? {...decision,decision:'reject',reasonCodes:[...decision.reasonCodes,'paired-regression']}:decision
    round.candidateProfile=digest(proposal.profile)
    if(round.decision.decision==='accept') current=proposal.profile
  }
  single=await singleJob
  if(stopped||single.error) return report(stopped??single.error)
  const arms=[['fixed',fixed],['single',single.profile],['staged',current]]
  // Alternate order within cases; a round cannot get output from the sealed comparison.
  const results=await Promise.all(protocol.final.map((p,i)=>Promise.all(arms.map((_,j)=>{
    const [arm,profile]=arms[(i+j)%arms.length]
    return measure(arm,profile,p).then(r=>[arm,r])
  }))))
  const scores=Object.fromEntries(arms.map(([arm])=>[arm,prettyRows(results.map(r=>r.find(([key])=>key===arm)[1]))]))
  const sideBySide=paired(scores.single.rows,scores.staged.rows)
  const comparison={...scores,sideBySide,
    againstFixed:{single:paired(scores.fixed.rows,scores.single.rows),staged:paired(scores.fixed.rows,scores.staged.rows)},
    domains:Object.fromEntries([...new Set(protocol.final.map(p=>p.domain))].map(d=>[d,
      Object.fromEntries(Object.entries(scores).map(([key,c])=>[key,counts(c.rows.filter(r=>r.domain===d))]))])),
  }
  const complete=Object.values(scores).every(group=>group.rows.every(usable))
  if(!complete) return report('invalid-final',comparison)
  const withinBudget=[scores.single,scores.staged].every(group=>group.tokens<=(1+protocol.rho)*scores.fixed.tokens)
  if(!withinBudget) return report('final-cost-over-budget',comparison)
  const label=sideBySide.losses.length&&sideBySide.wins.length?'mixed'
    : sideBySide.wins.length?'two-rounds-win':sideBySide.losses.length?'single-wins':'tie'
  return report(label,comparison)
}
