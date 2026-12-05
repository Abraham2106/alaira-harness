import assert from 'node:assert/strict'

function search(initial, next, observe) {
  const seen = new Set(), queue = [{ state:initial, path:[] }]
  for (let i=0; i<queue.length; i++) {
    const {state,path}=queue[i]
    const key=JSON.stringify(state)
    if(seen.has(key))continue
    seen.add(key)
    if(observe(state))return {states:seen.size,witness:path}
    for(const [event,future] of next(state))queue.push({state:future,path:[...path,event]})
  }
  return {states:seen.size,witness:null}
}

const mergeInitial={built:false,live:false,checked:false,observedMissing:false,green:false,released:false,dispatch:false}
function mergeSteps(mode) {
  return s=>{
    const next=[]
    if(!s.built)next.push(['build merge worktree',{...s,built:true,live:true}])
    const mayRelease=mode==='premature'?s.built:s.checked
    if(s.live&&mayRelease)next.push(['release worktree',{...s,live:false,released:true}])
    const mayCheck=mode==='premature'?s.released:s.live
    if(mayCheck&&!s.checked&&!s.dispatch) {
      next.push(['preflight passes if the directory is live',{...s,checked:true,observedMissing:!s.live,green:s.live}])
      next.push(['preflight rejects',{...s,checked:true,observedMissing:!s.live,green:false}])
    }
    if(s.checked&&s.released&&!s.dispatch&&(mode!=='fenced'||s.green)){
      next.push(['dispatch merge evaluation',{...s,dispatch:true}])
    }
    return next
  }
}
const missing = search(mergeInitial,mergeSteps('premature'),s=>s.observedMissing)
const rejectedDispatch = search(mergeInitial,mergeSteps('dispatch-anyway'),s=>s.dispatch&&!s.green)
const forbiddenMerge = search(mergeInitial,mergeSteps('fenced'),s=>s.observedMissing||s.dispatch&&(!s.green||!s.released))
const successfulMerge = search(mergeInitial,mergeSteps('fenced'),s=>s.dispatch&&s.green&&s.released)
const deniedMerge = search(mergeInitial,mergeSteps('fenced'),s=>s.checked&&!s.green&&s.released&&!s.dispatch)
assert.ok(missing.witness&&rejectedDispatch.witness&&successfulMerge.witness&&deniedMerge.witness)
assert.equal(forbiddenMerge.witness,null)

const verifierInitial={now:0,reply:false,closed:false,accepted:false,timerFired:false}
function verifierSteps(fenced) {
  return s=>{
    if(s.closed)return []
    const next=[]
    if(s.now<2)next.push(['advance monotonic time',{...s,now:s.now+1}])
    if(s.now>=2&&!s.timerFired)next.push(['deliver cancellation timer',{...s,timerFired:true}])
    if(!s.reply&&!s.timerFired&&(!fenced||s.now<2))next.push(['receive valid reply',{...s,reply:true}])
    if(s.reply)next.push(['successful child close',{...s,closed:true,accepted:!s.timerFired&&(!fenced||s.now<2)}])
    return next
  }
}
const oldDeadline=search(verifierInitial,verifierSteps(false),s=>s.accepted&&s.now>=2)
const fencedDeadline=search(verifierInitial,verifierSteps(true),s=>s.accepted&&s.now>=2)
const timelyWitness=search(verifierInitial,verifierSteps(true),s=>s.accepted)
assert.ok(oldDeadline.witness&&timelyWitness.witness)
assert.equal(fencedDeadline.witness,null)
const reservationInitial={staged:0,committed:0,dispatched:0,rolledBack:false}
function reservationSteps(waitForCommit){
  return s=>{
    const out=[]
    if(!s.rolledBack&&s.committed===0){
      if(s.staged<2)out.push(['stage a reservation',{...s,staged:s.staged+1}])
      else out.push(['commit both reservations atomically',{...s,committed:2}])
      if(s.staged>0)out.push(['roll back the group',{...s,staged:0,rolledBack:true}])
    }
    const ready=waitForCommit?s.committed:s.staged
    if(s.dispatched<ready&&!s.rolledBack)out.push(['dispatch one ready task',{...s,dispatched:s.dispatched+1}])
    return out
  }
}
const prematureDispatch=search(reservationInitial,reservationSteps(false),s=>s.dispatched>s.committed)
const durableDispatch=search(reservationInitial,reservationSteps(true),s=>s.dispatched>s.committed)
const committedWitness=search(reservationInitial,reservationSteps(true),s=>s.dispatched===2)
const rollbackWitness=search(reservationInitial,reservationSteps(true),s=>s.rolledBack&&s.dispatched===0)
assert.ok(prematureDispatch.witness&&committedWitness.witness&&rollbackWitness.witness)
assert.equal(durableDispatch.witness,null)
const publicationInitial={visible:false,synced:false,mark:false,crashed:false}
function publicationSteps(requireSync){
  return s=>{
    if(s.crashed)return []
    const out=[]
    if(!s.visible)out.push(['complete bytes become visible',{...s,visible:true}])
    if(s.visible&&!s.synced)out.push(['durability barrier confirms bytes and names',{...s,synced:true}])
    if(s.visible&&!s.mark&&(!requireSync||s.synced))out.push(['commit durable mark',{...s,mark:true}])
    if(s.mark)out.push(['lose unflushed names on simulated crash',{...s,crashed:true,visible:s.synced}])
    return out
  }
}
const danglingMark=s=>s.mark&&s.crashed&&!s.visible
const oldPublication=search(publicationInitial,publicationSteps(false),danglingMark)
const newPublication=search(publicationInitial,publicationSteps(true),danglingMark)
const recoveredArchive=search(publicationInitial,publicationSteps(true),s=>s.crashed&&s.visible&&s.mark)
assert.ok(oldPublication.witness&&recoveredArchive.witness)
assert.equal(newPublication.witness,null)
console.log(JSON.stringify({kind:'finite abstract protocols, not an exhaustive proof for distributed execution',
  merge:{missing,rejectedDispatch,forbiddenMerge,successfulMerge,deniedMerge},
  verifier:{oldDeadline,fencedDeadline,timelyWitness},
  evidence:{prematureDispatch,durableDispatch,committedWitness,rollbackWitness},
  publication:{oldPublication,newPublication,recoveredArchive}},null,2))
