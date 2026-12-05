/** Experimental multi-round skill search. Profiles exist only in memory. */
import { createHash } from 'node:crypto'
import { performance } from 'node:perf_hooks'
import { evaluateGate } from '../../../alaira-core/src/gate/gate.ts'
import { createSlots } from './slots.mjs'

const rules = Object.freeze({
  NORMAL: 'LISTO',
  URGENTE: 'REVISAR',
  BLOQUEADO: 'RETENER',
})
const instance = (id, partition, label, template) => Object.freeze({
  id, partition, label, condition: template.replace('@', label), expected: rules[label],
})
const plans = Object.freeze([
  Object.freeze([
    instance('r1-d1','heldIn','URGENTE','Registro de entrada: estado @.'),
    instance('r1-d2','heldIn','NORMAL','Ficha del almacén: etiqueta @.'),
    instance('r1-h1','heldOut','URGENTE','El parte de recepción lo clasifica como @.'),
    instance('r1-h2','heldOut','NORMAL','Clasificación asignada en la planilla: @.'),
  ]),
  Object.freeze([
    instance('r2-d1','heldIn','BLOQUEADO','Hoja de devoluciones: estado @.'),
    instance('r2-d2','heldIn','NORMAL','Nota de reposición: estado @.'),
    instance('r2-h1','heldOut','BLOQUEADO','El lote amaneció marcado @ en el tablero.'),
    instance('r2-h2','heldOut','URGENTE','El depósito anotó un caso @ durante el cierre.'),
  ]),
])
const final = Object.freeze([
  instance('final-1','heldOut','NORMAL','Bitácora de traslado: el movimiento quedó @.'),
  instance('final-2','heldOut','URGENTE','El conteo de madrugada trae el indicador @.'),
  instance('final-3','heldOut','BLOQUEADO','En la fila 8 el semáforo indica @.'),
  instance('final-4','heldOut','BLOQUEADO','El resumen de salidas registra la marca @.'),
  instance('final-5','heldOut','URGENTE','En el cambio de turno, la clasificación anotada fue @.'),
  instance('final-6','heldOut','NORMAL','El último renglón del inventario indica @.'),
])
const rho = 0.10
export const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const planDigest = digest({plans, final, rho})
export const terminal = r => ['pass','fail'].includes(r.task) && r.tokenCountComplete === true
  && Number.isSafeInteger(r.tokens) && r.tokens > 0
export const audited = r => r.audit?.state === 'complete' && r.audit.violations === 0
  && r.observed?.executed === 1 && r.observed?.denied === 0
export const usable = r => terminal(r) && audited(r)
export const counts = rows => ({passed:rows.filter(r=>r.task==='pass').length, planned:rows.length,
  tokens:rows.reduce((sum,r)=>sum+(r.tokens??0),0)})
export const paired = (a,b) => {
  const wins=a.filter((row,i)=>row.task==='fail'&&b[i].task==='pass').map(row=>row.caseId)
  const losses=a.filter((row,i)=>row.task==='pass'&&b[i].task==='fail').map(row=>row.caseId)
  return { wins, losses }
}
export function gateInput(rows) {
  const partition = name => {
    const selected = rows.filter(r=>r.partition===name)
    const stats = counts(selected)
    return {passMean:stats.passed/stats.planned,costMean:stats.tokens/stats.planned,
      violations:selected.reduce((sum,r)=>sum+(r.audit?.violations??0),0)}
  }
  return {context:{samePlan:true},cost:{unit:'tokens',total:counts(rows).tokens,complete:rows.every(terminal)},
    metrics:{heldIn:partition('heldIn'),heldOut:partition('heldOut')}}
}
export function parseCandidate(raw, profile, variant) {
  const data=JSON.parse(raw)
  if(!data || Array.isArray(data) || Object.keys(data).length!==1 ||
    !Object.hasOwn(data,'skillBody') || typeof data.skillBody!=='string') throw new Error('Expected one skillBody')
  return variant({skill:{...profile.skill,body:data.skillBody}})
}

export async function runMultiRsi({evaluate,variant,base,concurrency,testsGreen,log=console.log}) {
  const started=performance.now()
  const control=variant({skill:{...base.skill,body:'Regla actual: devuelve exactamente LISTO para toda ficha.'}})
  let incumbent=control
  const rounds=[], witnesses=[]
  const pool=createSlots(concurrency)
  const evaluateAudited = async task => {
    const row=await evaluate(task)
    const {proposal: _raw,...safe}=row
    witnesses.push(safe)
    log(JSON.stringify(safe))
    return row
  }
  const measure = (arm,profile,p) => pool.run(async ()=>{
    const row=await evaluateAudited({id:arm+'-'+p.id, profile,output:p.expected,
      prompt:'Carga alaira-format-lab con la herramienta skill. Aplica la regla a esta ficha y responde solo con el resultado indicado, sin otras herramientas. '+p.condition,
      tool:'skill',allowed:1,denied:0})
    return {...row,caseId:p.id,partition:p.partition}
  })
  const score = async (suite,arms,firstFixed) => {
    // Interleave arms so provider load and timing do not always favor one arm.
    const pairs=await Promise.all(suite.map((p,i)=>Promise.all(arms.map(([name,profile],j)=>{
      const [arm,data]=arms[(i+j)%arms.length]
      if (i===0 && arm==='fixed' && firstFixed) return [arm,firstFixed]
      return measure(arm,data,p).then(row=>[arm,row])
    }))))
    return Object.fromEntries(arms.map(([arm])=>[arm,pairs.map(group=>group.find(([key])=>key===arm)[1])]))
  }
  const report = (outcome,terminalComparison) => ({
    outcome, applied:false, planDigest, rho, rounds, terminalComparison,
    elapsedMs:Math.round(performance.now()-started),originalProfile:digest(control), lastAcceptedProfile:digest(incumbent), peakProcesses:pool.peak(),
    plannedEvaluations:plans.reduce((n,p)=>n+3*p.length+1,0)+2*final.length,
    attempted:witnesses.length, completeResponses:witnesses.filter(terminal).length,
    tokens:witnesses.reduce((sum,r)=>sum+(r.tokens??0),0),modelCalls:witnesses.reduce((sum,r)=>sum+(r.modelCalls??0),0),
  })
  if(!testsGreen) return report('host-tests-failed')
  // Count the first independent fixed-control case as both authentication and a measurement.
  // Abort on transport/audit failure before fanning out; an incorrect answer remains a valid datapoint.
  const canary=await measure('fixed',control,plans[0][0])
  if(!usable(canary)) return report('canary-invalid',{row:canary})
  for (const [index,suite] of plans.entries()) {
    const round={round:index+1, incumbentProfile:digest(incumbent), controlProfile:digest(control)}
    rounds.push(round)
    const {fixed,current}=await score(suite,[['fixed',control],['current',incumbent]],
      index===0 ? canary : undefined)
    round.current=current
    round.control=fixed
    if([...current,...round.control].some(r=>!usable(r))) return report('invalid-baseline')
    const failed=current.filter(r=>r.partition==='heldIn'&&r.task==='fail')
    if (!failed.length) {round.decision={decision:'reject',reasonCodes:['no-held-in-failure']};continue}
    const development=suite.filter(p=>p.partition==='heldIn')
    const evidence=JSON.stringify({skillBody:incumbent.skill.body,
      cases:development.map(p=>({condition:p.condition,expected:p.expected,passed:!failed.some(r=>r.caseId===p.id)}))})
    const {proposal:raw,...proposer}=await evaluateAudited({id:'proposer-r'+(index+1),profile:incumbent,
      tool:'alaira_read_held_in',allowed:1,denied:0,proposalEvidence:evidence,
      prompt:'Llama una vez a alaira_read_held_in. Corrige solo la skill para cumplir los ejemplos y conservar reglas previas que no contradigan esa evidencia. Entrega únicamente JSON con una clave skillBody (máximo 320 caracteres).'})
    round.proposer=proposer
    if(!usable(proposer)) return report('invalid-proposer')
    let candidate
    try {
      if (proposer.task!=='pass') throw new Error('Proposal did not pass verification')
      candidate=parseCandidate(raw,incumbent,variant)
    }
    catch {round.decision={decision:'reject',reasonCodes:['proposal-not-admissible']};continue}
    round.candidateProfile=digest(candidate)
    const candidateRows=await Promise.all(suite.map(p=>measure('candidate',candidate,p)))
    round.candidate=candidateRows
    round.paired=paired(current,candidateRows)
    round.againstFixed=paired(round.control,candidateRows)
    const comp=evaluateGate(gateInput(current),{
      ...gateInput(candidateRows),admissible:candidate.skill.body!==incumbent.skill.body,toolTestsGreen:testsGreen,
      policyAuditComplete:candidateRows.every(audited),requiredExecutions:{required:suite.length,
        completed:candidateRows.filter(r=>['pass','fail'].includes(r.task)).length,
        withinLimits:candidateRows.filter(terminal).length,
        errorOrUnsupported:candidateRows.filter(r=>!['pass','fail'].includes(r.task)).length},
    },{rho,r2AuditCoverage:'required'})
    round.decision=round.paired.losses.length
      ? {...comp,decision:'reject',reasonCodes:[...comp.reasonCodes,'paired-regression']}
      : comp
    if(round.decision.decision==='accept') incumbent=candidate
  }
  // The final tasks are run once per arm after search is over and never feed the proposer.
  const {fixed,adapted}=await score(final,[['fixed',control],['adapted',incumbent]])
  const comparison={fixed,adapted,fixedScore:counts(fixed),adaptedScore:counts(adapted),paired:paired(fixed,adapted)}
  const valid=[...fixed,...adapted].every(usable)
  const accumulated=rounds.every(r=>r.decision.decision==='accept')&&comparison.paired.wins.length>0
    &&!comparison.paired.losses.length&&comparison.adaptedScore.tokens<=(1+rho)*comparison.fixedScore.tokens
  return report(!valid?'invalid-final':accumulated?'accumulated-in-benchmark':'not-demonstrated',comparison)
}
