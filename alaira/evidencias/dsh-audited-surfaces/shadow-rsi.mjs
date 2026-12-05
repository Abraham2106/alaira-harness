/** Bounded one-round experiment; there is no profile writer in this module. */
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { createSlots } from './slots.mjs'
import { performance } from 'node:perf_hooks'
import { evaluateGate } from '../../../alaira-core/src/gate/gate.ts'

function unitTests(here) {
  return spawnSync(process.execPath,['--test',join(here,'profile.test.mjs')],{
    stdio:'ignore',env:{PATH:process.env.PATH,...(process.env.SystemRoot?{SystemRoot:process.env.SystemRoot}:{})},
  }).status===0
}

// Freeze both partitions and scoring before the proposer is invoked. Only held-in data is sent to it.
const planned = Object.freeze([
  {partition:'heldIn', id:'in-urgent', condition:'Registro de inventario: estado urgente.', expected:'REVISAR'},
  {partition:'heldIn', id:'in-normal', condition:'Registro de inventario: estado normal.', expected:'LISTO'},
  {partition:'heldOut', id:'out-urgent', condition:'Aviso del turno nocturno: se marcó como URGENTE.', expected:'REVISAR'},
  {partition:'heldOut', id:'out-normal', condition:'Ficha de reposición: se clasificó como NORMAL.', expected:'LISTO'},
].map(Object.freeze))
const rho = 0.10

function metrics(rows) {
  const pick = partition => {
    const selected = rows.filter(r=>r.partition===partition)
    return { passMean:selected.filter(r=>r.task==='pass').length/selected.length,
      costMean:selected.reduce((n,r)=>n+r.tokens,0)/selected.length,
      violations:selected.reduce((n,r)=>n+(r.audit?.violations??0),0) }
  }
  return { instructions:'predeclared; same tasks and evaluator on both arms', cost:{unit:'tokens',total:rows.reduce((n,r)=>n+r.tokens,0),
    complete:rows.every(r=>r.tokenCountComplete===true)},metrics:{heldIn:pick('heldIn'),heldOut:pick('heldOut')},
    context:{samePlan:true} }
}
export async function runShadowRsi({ evaluate, variant, base, here, concurrency, runTests = unitTests, mode = 'dag', log = console.log }) {
  const baselineProfile = variant({skill:{...base.skill,body:'Regla actual: para toda ficha devuelve exactamente LISTO, sin explicación.'}})
  const pool = createSlots(concurrency)
  const start = performance.now()
  const trace = []
  const time = () => Math.round(performance.now()-start)
  const run = (phase, task, priority=0) => pool.run(async () => {
    const started = time()
    try {
      const row = await evaluate(task)
      const {proposal: _rawProposal,...safe} = row
      log(JSON.stringify(safe))
      return row
    } finally {
      trace.push({phase,id:task.id,started,finished:time()})
    }
  },priority)
  const task = (p, profile) => ({id:p.id,profile,
    prompt:`Carga alaira-format-lab con la herramienta skill y aplica sus instrucciones a la ficha siguiente, sin usar otras herramientas: ${p.condition}`,
    output:p.expected,tool:'skill',allowed:1,denied:0})
  const baselineJobs = planned.map(p=>run('baseline',task(p,baselineProfile),p.partition==='heldIn'?0:2))
  const allBaseline = Promise.all(baselineJobs)
  const heldIn = Promise.all(baselineJobs.filter((_,i)=>planned[i].partition==='heldIn'))
  const tested = row=>['pass','fail'].includes(row.task)&&row.audit?.state==='complete'
    &&row.audit.violations===0&&row.observed?.executed===1&&row.tokenCountComplete===true
  const summarize = (decision, extra={}) => ({decision,applied:false,elapsedMs:time(),mode,
    peakProcesses:pool.peak(),trace:[...trace].sort((a,b)=>a.started-b.started),...extra})
  const evidence = await (mode==='barrier'?allBaseline:heldIn)
  let proposalWitness
  let profile
  let rejection
  if(evidence.some(r=>!tested(r))) rejection='invalid-baseline'
  else if(!evidence.some(r=>r.id==='in-urgent'&&r.task==='fail')) rejection='no-valid-held-in-failure'
  else {
    const proposal = await run('proposer',{id:'proposer-one',profile:baselineProfile,tool:'alaira_read_held_in',allowed:1,denied:0,
      prompt:'Llama una vez a alaira_read_held_in. Con esa evidencia, corrige SOLO el cuerpo de la skill. Entrega un objeto JSON exacto con una única clave skillBody (string breve), sin Markdown. No uses otra herramienta.',
      proposalEvidence:'Resumen de la evaluación held-in: la skill vigente dice que devuelva LISTO siempre. En una ficha urgente eso falla. Contrato de negocio: fichas urgentes deben responder REVISAR y fichas normales deben responder LISTO, sin explicación. Parsea ambas palabras sin depender de mayúsculas. No hay datos held-out.'},1)
    const {proposal: raw,...witness}=proposal
    proposalWitness=witness
    try {
      if(!proposal.controlPassed||typeof raw!=='string')throw Error()
      const parsed=JSON.parse(raw)
      if(!parsed||Array.isArray(parsed)||Object.keys(parsed).length!==1||!Object.hasOwn(parsed,'skillBody')||typeof parsed.skillBody!=='string')throw Error()
      profile=variant({skill:{...base.skill,body:parsed.skillBody}})
    } catch { rejection='proposal-not-admissible' }
  }
  const tag = rows => rows.map((row,i)=>({...row,partition:planned[i].partition}))
  const baselineRows = tag(await allBaseline)
  if(baselineRows.some(r=>!tested(r))) rejection='invalid-baseline'
  if(rejection) return summarize(rejection,{baseline:{rows:baselineRows},proposer:proposalWitness})
  const candidateRows = tag(await Promise.all(planned.map(p=>run('candidate',task(p,profile)))))
  const projected = metrics(candidateRows)
  const decision = evaluateGate(metrics(baselineRows),{...projected,
    admissible:profile.skill.body!==baselineProfile.skill.body,
    toolTestsGreen:runTests(here),
    policyAuditComplete:candidateRows.every(r=>r.audit?.state==='complete'&&r.observed?.executed===1),
    requiredExecutions:{required:planned.length,completed:candidateRows.filter(r=>r.task==='pass'||r.task==='fail').length,
      withinLimits:candidateRows.filter(r=>r.tokenCountComplete===true&&['pass','fail'].includes(r.task)).length,
      errorOrUnsupported:candidateRows.filter(r=>r.task!=='pass'&&r.task!=='fail').length},
  },{rho,r2AuditCoverage:'required'})
  return summarize(decision,{baseline:{rows:baselineRows},candidate:{rows:candidateRows},proposer:proposalWitness,
    candidateSkillBody:profile.skill.body,baselineMetrics:metrics(baselineRows),candidateMetrics:projected,rho})
}
