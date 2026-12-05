import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {resolve,join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {performance} from 'node:perf_hooks'
const [before,after]=process.argv.slice(2)
if(!before||!after)throw new Error('Provide the before and after audit ledger modules in a built dependency environment')
const ledgers=Object.fromEntries(await Promise.all(Object.entries({before,after}).map(async ([key,path])=>[key,(await import(pathToFileURL(resolve(path)).href)).AuditLedger])))
const results=[]
for(const n of [128,512,2048]){
  const samples=[]
  let witness
  for(let pair=0;pair<3;pair++){
    for(const arm of(pair%2===0?['before','after']:['after','before'])){
      const root=await mkdtemp(join(tmpdir(),'alaira-policy-audit-bench-'))
      const db=join(root,'audit.sqlite')
      let ledger=await ledgers[arm].open(db,n)
      try{
        const start=performance.now()
        for(let i=0;i<n;i++){
          ledger.append({operation:'fixture-op-'+Math.floor(i/2),actor:'fixture-actor',session:'fixture-session',
            action:'fixture-observation',policy:'fixture-rule',origin:'evaluation',
            phase:i%2===0?'decision':'outcome',result:i%2===0?'allow':'success'})
        }
        const elapsedMs=performance.now()-start
        ledger.close()
        ledger=await ledgers[arm].open(db,n)
        const retained=ledger.read()
        assert.equal(retained.length,n)
        const digest=createHash('sha256').update(JSON.stringify(retained.map(({sequence,fact})=>({sequence,fact})))).digest('hex')
        if(witness===undefined)witness=digest
        else assert.equal(digest,witness)
        samples.push({arm,pair:pair+1,elapsedMs})
      }finally{ledger.close();await rm(root,{recursive:true,force:true})}
    }
  }
  const median=arm=>samples.filter(s=>s.arm===arm).sort((a,b)=>a.elapsedMs-b.elapsedMs)[1].elapsedMs
  const beforeMs=median('before'),afterMs=median('after')
  results.push({n,samples,beforeMs,afterMs,speedRatio:beforeMs/afterMs,reopenedFactsSha256:witness})
}
console.log(JSON.stringify({node:process.versions.node,kind:'content-free policy audit SQLite appends; durability enabled; reopen parity outside timed phase',results},null,2))
