import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join,resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
const module=pathToFileURL(join(resolve(process.argv[2]??'.'),'alaira-core/src/loop/journal.ts')).href
const {SelfImprovingJournal}=await import(module)
const root=await mkdtemp(join(tmpdir(),'alaira-journal-workers-'))
const path=join(root,'journal.sqlite')
const perWriter=96, writers=4
const env={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TMP:process.env.TMP,TEMP:process.env.TEMP}
try{
  (await SelfImprovingJournal.open(path)).close()
  const worker=(index)=>new Promise((ok,failed)=>{
    const proc=spawn(process.execPath,['--experimental-transform-types','--no-warnings','--input-type=module','-e',
      `import {SelfImprovingJournal} from ${JSON.stringify(module)}
       const [path,index,n]=process.argv.slice(1)
       const log=await SelfImprovingJournal.open(path)
       try {
         for(let i=0;i<Number(n);i++){
           log.appendStep('local-stress',1,'evaluate',{worker:Number(index),attempt:i})
           if(i%9===0)await new Promise(resolve=>setImmediate(resolve))
         }
         log.commitPromotion(log.promotionKey('local-stress',1,'promote','a'.repeat(64)),1)
       } finally { log.close() }`,path,String(index),String(perWriter)],{env,stdio:['ignore','ignore','pipe']})
    let error=''
    proc.stderr.setEncoding('utf8').on('data',data=>{error+=data})
    proc.once('error',failed)
    proc.once('exit',code=>code===0?ok():failed(new Error(`Journal worker ${index} exited (${code}): ${error}`)))
  })
  const settled=await Promise.allSettled(Array.from({length:writers},(_,i)=>worker(i)))
  for(const result of settled)if(result.status==='rejected')throw result.reason
  const journal=await SelfImprovingJournal.open(path)
  try{
    const rows=journal.readSteps()
    assert.equal(rows.length,writers*perWriter)
    assert.ok(rows.every((row,i)=>row.sequence===i+1))
    for(let who=0;who<writers;who++)
      assert.deepEqual(rows.filter(row=>row.payload.worker===who).map(row=>row.payload.attempt),Array.from({length:perWriter},(_,i)=>i))
    assert.equal(journal.listPromotionKeys().length,1)
    console.log(JSON.stringify({node:process.versions.node,fixture:'real local processes, one SQLite journal, no model',
      writers,appendCallsPerWriter:perWriter,verifiedRows:rows.length,promotionAttempts:writers,retainedPromotionKeys:journal.listPromotionKeys().length},null,2))
  } finally { journal.close() }
} finally { await rm(root,{recursive:true,force:true}) }
