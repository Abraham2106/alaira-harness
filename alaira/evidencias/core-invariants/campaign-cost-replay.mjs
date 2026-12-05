// Validate the accounting fold separately from journal I/O. The before arm is the fold from c3084ad0f7.
import assert from 'node:assert/strict'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const { replayCampaignCost } = await import(pathToFileURL(join(resolve(process.argv[2]),'alaira-core/src/loop/campaign-cost.ts')))
function previous(steps) {
  let spentCost=0,costComplete=true
  const priorCosts=steps.filter(row=>row.step==='cost_observation'||row.step==='evaluation_interrupted')
  for(const row of priorCosts) {
    const {unit,total,complete}=row.payload
    if(unit!=='tokens'||typeof total!=='number'||!Number.isSafeInteger(total)||total<0||typeof complete!=='boolean')throw new Error('invalid')
    spentCost+=total
    costComplete=costComplete&&complete&&Number.isSafeInteger(spentCost)
  }
  const settled=new Set(priorCosts.map(row=>row.payload.operation))
  if(steps.some(row=>row.step==='cost_start'&&!settled.has(row.sequence))
    ||(steps.length>0&&priorCosts.length===0&&steps.some(row=>row.step==='evaluate'||row.step==='propose')))costComplete=false
  return {spentCost,costComplete,interrupted:steps.some(row=>row.step==='evaluation_interrupted')}
}
const median=xs=>[...xs].sort((a,b)=>a-b)[Math.floor(xs.length/2)]
const results=[]
for(const rounds of [128,1024,8192]) {
  const rows=[]
  let spent=0
  const add=(roundNumber,step,payload)=>rows.push({sequence:rows.length+1,roundNumber,step,payload})
  for(let i=1;i<=rounds;i++){
    add(i,'round_start',{})
    for(const [stage,output] of [['baseline','evaluate'],['proposer','candidate_preflight'],['candidate','candidate_evaluate']]){
      if(stage==='proposer')add(i,'propose',{})
      const operation=rows.length+1
      add(i,'cost_start',{stage,unit:'tokens'})
      spent+=7
      add(i,'cost_observation',{stage,unit:'tokens',operation,total:7,modelCalls:1,complete:true,spentCost:spent})
      add(i,output,{})
    }
    add(i,'round_complete',{})
  }
  const expected=previous(rows)
  assert.deepEqual(replayCampaignCost(rows),expected)
  const times=[]
  const measure=fn=>{
    const start=performance.now()
    for(let i=0;i<45;i++){
      const value=fn(rows)
      assert.equal(value.spentCost,spent)
      assert.equal(value.costComplete,true)
    }
    return performance.now()-start
  }
  for(let i=0;i<2;i++){measure(previous);measure(replayCampaignCost)}
  for(let i=0;i<7;i++){
    let before,after
    if(i%2){after=measure(replayCampaignCost);before=measure(previous)}
    else{before=measure(previous);after=measure(replayCampaignCost)}
    times.push({before,after})
  }
  const beforeMs=median(times.map(row=>row.before)),afterMs=median(times.map(row=>row.after))
  results.push({rounds,rows:rows.length,scansPerSample:45,beforeMs,afterMs,speedup:beforeMs/afterMs,expected,times})
}
console.log(JSON.stringify({node:process.versions.node,scope:'CPU fold of already verified campaign rows; no SQLite or model',results},null,2))
