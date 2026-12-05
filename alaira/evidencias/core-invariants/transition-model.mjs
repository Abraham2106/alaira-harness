/** Small exhaustive abstract models. No runtime process, local lock, network or profile writer is used. */
import assert from 'node:assert/strict'

function search(initial, next, violation) {
  const pending=[{state:initial,path:[]}], seen=new Set([JSON.stringify(initial)])
  for(let i=0;i<pending.length;i++){
    const {state,path}=pending[i]
    if(violation(state))return {counterexample:path,visited:seen.size}
    for(const [event,after] of next(state)){
      const key=JSON.stringify(after)
      if(!seen.has(key)){seen.add(key);pending.push({state:after,path:[...path,event]})}
    }
  }
  return {counterexample:null,visited:seen.size}
}

// A reclaimer may be rescheduled after observing an old generation but before removing it.
const lockInitial=()=>({lock:'stale',contenders:{A:'start',B:'start'},owners:[]})
function lockStep(compareAtomically) {
  return state=>Object.entries(state.contenders).flatMap(([who,phase])=>{
    const advance=(name,update,lock=state.lock,owners=state.owners)=>
      [[who+': '+name,{lock,owners,contenders:{...state.contenders,[who]:update}}]]
    if(phase==='start'&&state.lock==='stale')return advance('observe stale identity','observed')
    if(phase==='observed') {
      if(compareAtomically&&state.lock!=='stale')return advance('compare failed; preserve new owner','done')
      return advance('unlink at previously observed path','claim',null)
    }
    if((phase==='start'||phase==='claim')&&state.lock===null)
      return advance('exclusive create succeeds','done',who,[...state.owners,who])
    return []
  })
}
const gpuLoose=search(lockInitial(),lockStep(false),s=>s.owners.length>1)
const gpuGuarded=search(lockInitial(),lockStep(true),s=>s.owners.length>1)
assert.ok(gpuLoose.counterexample)
assert.equal(gpuGuarded.counterexample,null)

// Recovery reads an old durable snapshot and resumes after a newer promotion becomes active.
const pointerInitial=()=>({ledger:1,pointer:0,recovery:null,done:false})
function pointerStep(checkAtPublication) {
  return s=>{
    if(s.done)return []
    const events=[]
    if(s.recovery===null)events.push(['recovery captures latest mark',{...s,recovery:s.ledger}])
    if(s.ledger===1)events.push(['newer decision commits and activates',{...s,ledger:2,pointer:2}])
    if(s.recovery!==null)events.push(['recovery tries to apply its captured mark',
      {...s,pointer:!checkAtPublication||s.recovery===s.ledger?s.recovery:s.pointer,done:true}])
    return events
  }
}
const staleRecovery=s=>s.done&&s.ledger===2&&s.pointer===1
const pointerLoose=search(pointerInitial(),pointerStep(false),staleRecovery)
const pointerGuarded=search(pointerInitial(),pointerStep(true),staleRecovery)
assert.ok(pointerLoose.counterexample)
assert.equal(pointerGuarded.counterexample,null)
console.log(JSON.stringify({classification:'finite abstract transition systems; guarded step assumed atomic',
  staleExclusiveLock:{currentModel:gpuLoose,guardedModel:gpuGuarded},
  staleRecovery:{currentModel:pointerLoose,guardedModel:pointerGuarded}},null,2))

// A mark, a distinct promotion of the same archive, and a rollback can each be
// committed before their pointer projection. The commit's sequence distinguishes
// two legitimate marks referring to exactly the same content.
const transitions = [{kind:'promotion',profile:'A'},{kind:'promotion',profile:'A'},{kind:'rollback',profile:'B'}]
const publicationInitial={tip:0,generation:null,attempted:false,lastWrite:null}
function publicationSteps(mode) {
  return s=>{
    const events=[]
    if(s.tip<transitions.length-1)events.push(['commit newer decision',{...s,tip:s.tip+1}])
    if(s.generation===null)events.push(['prepare current decision',{...s,generation:s.tip}])
    if(s.generation!==null&&!s.attempted){
      const captured=transitions[s.generation], current=transitions[s.tip]
      const allowed=(mode==='unfenced')||(mode==='profile' && captured.profile===current.profile)
        ||(mode==='tip' && s.generation===s.tip)
      events.push([allowed?'publish under reservation':'refuse stale publication',
        {...s,attempted:true,lastWrite:allowed?{generation:s.generation,tip:s.tip}:null}])
    }
    return events
  }
}
const publishesStale=s=>s.lastWrite!==null&&s.lastWrite.generation!==s.lastWrite.tip
const unfencedPublication=search(publicationInitial,publicationSteps('unfenced'),publishesStale)
const profileOnlyPublication=search(publicationInitial,publicationSteps('profile'),publishesStale)
const tipFencedPublication=search(publicationInitial,publicationSteps('tip'),publishesStale)
const livePublication=search(publicationInitial,publicationSteps('tip'),s=>s.lastWrite!==null)
const refusedPublication=search(publicationInitial,publicationSteps('tip'),s=>s.attempted&&s.lastWrite===null)
assert.ok(unfencedPublication.counterexample)
assert.ok(profileOnlyPublication.counterexample)
assert.equal(tipFencedPublication.counterexample,null)
assert.ok(livePublication.counterexample)
assert.ok(refusedPublication.counterexample)
console.log(JSON.stringify({classification:'bounded proof for same-ledger writers with synchronous, atomic publication',
  unfencedPublication,profileOnlyPublication,tipFencedPublication,
  successfulPublicationWitness:livePublication.counterexample,refusalWitness:refusedPublication.counterexample},null,2))

// Campaign observes the original pointer before evaluation. A newer ledger
// commit can exist without its pointer projection, or reuse the same archive.
const baselineInitial={mark:0,active:0,captured:null,prepared:null,attempted:false,accepted:null}
function baselineSteps(mode) {
  return s=>{
    const events=[]
    if(s.captured===null)events.push(['capture baseline mark',{...s,captured:s.active}])
    if(s.mark===0)events.push(['commit a different mark for the same archive',{...s,mark:1}])
    if(s.mark!==s.active)events.push(['project latest mark',{...s,active:s.mark}])
    if(s.captured!==null&&s.prepared===null&&!s.attempted){
      const allowed=s.active===s.captured&&(mode==='pointer'||s.mark===s.captured)
      events.push([allowed?'prepare at current ledger tip':'refuse changed baseline',
        {...s,prepared:allowed?s.mark:null,attempted:true}])
    }
    if(s.prepared!==null&&s.accepted===null&&s.prepared===s.mark){
      events.push(['append acceptance at prepared tip',{...s,accepted:{captured:s.captured,tip:s.mark}}])
    }
    return events
  }
}
const staleBaseline=s=>s.accepted!==null&&s.accepted.captured!==s.accepted.tip
const pointerOnlyBaseline=search(baselineInitial,baselineSteps('pointer'),staleBaseline)
const ledgerBoundBaseline=search(baselineInitial,baselineSteps('ledger'),staleBaseline)
const acceptedBaseline=search(baselineInitial,baselineSteps('ledger'),s=>s.accepted!==null)
assert.ok(pointerOnlyBaseline.counterexample)
assert.equal(ledgerBoundBaseline.counterexample,null)
assert.ok(acceptedBaseline.counterexample)
console.log(JSON.stringify({classification:'finite model; one baseline and one intervening same-archive mark',
  pointerOnlyBaseline,ledgerBoundBaseline,acceptedBaselineWitness:acceptedBaseline.counterexample},null,2))

function resumeSteps(guarded) {
  return s => {
    const events=[]
    if (!s.reopened) events.push(['restart from verified journal',{...s,reopened:true}])
    if (!s.reopened || s.dispatched) return events
    const exhausted=s.completedKeeps>=s.patience
    if (!guarded || !exhausted) events.push(['dispatch a new baseline',{...s,dispatched:true}])
    return events
  }
}
const pausedCampaign={completedKeeps:2,patience:2,reopened:false,dispatched:false}
const resetStreak=search(pausedCampaign,resumeSteps(false),s=>s.reopened&&s.dispatched)
const retainedStreak=search(pausedCampaign,resumeSteps(true),s=>s.reopened&&s.dispatched)
const allowedResume=search({...pausedCampaign,completedKeeps:1},resumeSteps(true),s=>s.reopened&&s.dispatched)
assert.ok(resetStreak.counterexample)
assert.equal(retainedStreak.counterexample,null)
assert.ok(allowedResume.counterexample)

function settlementSteps(accountFirst) {
  return s=>{
    if(s.phase==='initial')return [['provider error carries known usage',{...s,phase:'cost-known',actual:7}]]
    if(s.phase==='cost-known'){
      if(accountFirst)return [['capture known usage',{...s,phase:'ready',credited:s.actual}]]
      return [['attempt evidence write',{...s,phase:'write'}]]
    }
    if(s.phase==='ready')return [['attempt evidence write',{...s,phase:'write'}]]
    if(s.phase==='write')return [
      ['evidence write succeeds',{...s,phase:'closed',credited:s.actual}],
      ['evidence write throws',{...s,phase:'closed'}],
    ]
    return []
  }
}
const settlementInitial={phase:'initial',actual:0,credited:0}
const missingKnownCost=s=>s.phase==='closed'&&s.actual!==s.credited
const settleFirst=search(settlementInitial,settlementSteps(false),missingKnownCost)
const accountFirst=search(settlementInitial,settlementSteps(true),missingKnownCost)
assert.ok(settleFirst.counterexample)
assert.equal(accountFirst.counterexample,null)
console.log(JSON.stringify({classification:'bounded restart and evidence error paths; no runtime or provider in the model',
  resetStreak,retainedStreak,allowedResumeWitness:allowedResume.counterexample,settleFirst,accountFirst},null,2))

// The coordinator observes a failure before refusing further admission, but it
// must retain consumption for every task already handed off to a worker.
const queueInitial={phase:['waiting','waiting','waiting'],spent:0,failed:false,closed:false,missed:0}
const tokenCost=[7,10,11]
function workerSteps(guarded) {
  return s=>{
    if(s.closed)return []
    const events=[]
    const inFlight=s.phase.filter(x=>x==='running').length
    const start=s.phase.indexOf('waiting')
    const set=(index,value)=>s.phase.map((entry,i)=>i===index?value:entry)
    if(start!==-1&&inFlight<2&&(!guarded||!s.failed)){
      events.push(['admit next task',{...s,phase:set(start,'running'),missed:s.missed+(s.failed?1:0)}])
    }
    for(const [i,phase] of s.phase.entries()){
      if(phase!=='running')continue
      events.push([`finish task ${i+1}`,{...s,phase:set(i,'settled'),spent:s.spent+tokenCost[i]}])
      if(i===0&&!s.failed)events.push(['first task fails with known usage',{...s,phase:set(i,'failed'),spent:s.spent+tokenCost[i],failed:true}])
    }
    if (s.failed&&(!guarded||inFlight===0)||!s.failed&&s.phase.every(x=>x==='settled')){
      events.push(['publish terminal result',{...s,closed:true}])
    }
    return events
  }
}
const unsafeWorkerOutcome=s=>s.missed>0||s.closed&&(s.phase.includes('running')
  ||s.spent!==s.phase.reduce((sum,phase,i)=>sum+(phase==='settled'||phase==='failed'?tokenCost[i]:0),0))
const eagerQueue=search(queueInitial,workerSteps(false),unsafeWorkerOutcome)
const drainingQueue=search(queueInitial,workerSteps(true),unsafeWorkerOutcome)
const parallelSuccess=search(queueInitial,workerSteps(true),s=>s.closed&&!s.failed&&s.spent===28)
const drainedFailure=search(queueInitial,workerSteps(true),s=>s.closed&&s.failed&&s.spent===17)
assert.ok(eagerQueue.counterexample)
assert.equal(drainingQueue.counterexample,null)
assert.ok(parallelSuccess.counterexample)
assert.ok(drainedFailure.counterexample)
console.log(JSON.stringify({classification:'finite worker model; three tasks, two slots, known integer costs',
  eagerQueue,drainingQueue,successfulRunWitness:parallelSuccess.counterexample,drainedFailureWitness:drainedFailure.counterexample},null,2))

// The journal has a connection-local witness. External edits invalidate the
// cached sequence and are accepted only if they preserve the observed prefix.
const journalInitial={rows:['A'],cache:['A'],version:1,cacheVersion:1,attempted:false,written:null}
function journalSteps(checkPrefix) {
  return s=>{
    if(s.attempted)return []
    const events=[]
    if(s.version===1){
      events.push(['another connection appends',{...s,rows:['A','B'],version:2}])
      events.push(['another connection restores an older file',{...s,rows:[],version:2}])
      events.push(['another connection changes the witnessed prefix',{...s,rows:['B'],version:2}])
    }
    const prefixMatches=s.cache.every((record,index)=>record===s.rows[index])
    if(checkPrefix&&s.version!==s.cacheVersion&&!prefixMatches)
      events.push(['reject: observed prefix differs',{...s,attempted:true}])
    else events.push(['append at verified sequence',{...s,attempted:true,written:[...s.rows,'C']}])
    return events
  }
}
const changedWitness=s=>s.written!==null&&!s.cache.every((row,index)=>row===s.written[index])
const looseJournal=search(journalInitial,journalSteps(false),changedWitness)
const fencedJournal=search(journalInitial,journalSteps(true),changedWitness)
const appendAfterPeer=search(journalInitial,journalSteps(true),s=>s.written?.join('')==='ABC')
assert.ok(looseJournal.counterexample)
assert.equal(fencedJournal.counterexample,null)
assert.ok(appendAfterPeer.counterexample)
console.log(JSON.stringify({classification:'finite same-connection journal witness with one external change',
  looseJournal,fencedJournal,peerProgressWitness:appendAfterPeer.counterexample},null,2))
