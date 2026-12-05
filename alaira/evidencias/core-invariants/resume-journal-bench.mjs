import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'
const [base,candidate]=process.argv.slice(2)
if(!base||!candidate)throw new Error('Pass before and after checkouts')
const variants={before:resolve(base),after:resolve(candidate)}
const results=[]
for(const steps of [1024,8192]){
  const cases=[]
  for(let pass=0;pass<3;pass++){
    for(const variant of(pass%2===0?['before','after']:['after','before'])){
      const checkout=variants[variant]
      const local=path=>import(pathToFileURL(join(checkout,'alaira-core/src',path)).href)
      const [{SelfImprovingJournal},{runSelfImprovingCampaignWith}]
        =await Promise.all([local('loop/journal.ts'),local('loop/campaign.ts')])
      const root=await mkdtemp(join(tmpdir(),'alaira-resume-journal-'))
      const path=join(root,'journal.sqlite')
      let journal=await SelfImprovingJournal.open(path)
      try{
        for(let i=1;i<=steps;i++)journal.appendStep('resume-bench',i,'round_complete',{decision:'promoted'})
        journal.close()
        journal=await SelfImprovingJournal.open(path)
        const read=journal.readSteps.bind(journal)
        let snapshots=0
        journal.readSteps=()=>{snapshots++;return read()}
        const noWork=()=>{throw new Error('benchmark must not dispatch any new work')}
        const at=performance.now()
        const result=await runSelfImprovingCampaignWith({
          config:{enabled:true,maxRounds:steps,candidateCount:1,tauPar:2,rho:0.1}, gateConfig:{rho:0.1},
          campaignId:'resume-bench',hooks:{evaluateBaseline:noWork},createProposer:noWork,
          journal,ledger:{read:()=>[]},adapters:{},
        })
        const elapsedMs=performance.now()-at
        assert.deepEqual(result,{campaignId:'resume-bench',roundsCompleted:0,summaries:[],stopReason:'max_rounds'})
        const records=read()
        assert.equal(records.length,steps+1)
        assert.deepEqual(records.at(-1)?.payload.reason,'max_rounds')
        cases.push({variant,pass:pass+1,elapsedMs,snapshots})
      }finally{journal.close();await rm(root,{recursive:true,force:true})}
    }
  }
  const med=variant=>cases.filter(s=>s.variant===variant).sort((a,b)=>a.elapsedMs-b.elapsedMs)[1]
  const before=med('before'),after=med('after')
  results.push({steps,cases,beforeMs:before.elapsedMs,afterMs:after.elapsedMs,
    beforeSnapshots:before.snapshots,afterSnapshots:after.snapshots,speedRatio:before.elapsedMs/after.elapsedMs})
}
console.log(JSON.stringify({node:process.versions.node,kind:'resume already-completed rounds and record terminal stop; setup/reopen excluded; no inference',
  results},null,2))
