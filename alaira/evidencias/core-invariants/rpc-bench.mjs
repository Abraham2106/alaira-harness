import { performance } from 'node:perf_hooks'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const [before,after]=await Promise.all(process.argv.slice(2).map(p=>import(pathToFileURL(p).href)))
const child=`require('node:readline').createInterface({input:process.stdin}).on('line', line=>{
 const m=JSON.parse(line);if(m.method==='shutdown'){process.exit(0);return}
 const rows=Array.from({length:4096},(_,i)=>JSON.stringify({method:'fixture/notice',params:i}));
 process.stdout.write(rows.join('\\n')+'\\n'+JSON.stringify({id:m.id,result:'ok'})+'\\n')
})`
const data={before:[],after:[]}
async function measure(transport,label){
 const rpc=new transport.RpcProcess({command:process.execPath,args:['-e',child],env:{}})
 try {
  for(let i=0;i<40;i++){
   const begin=performance.now()
   assert.equal(await rpc.request('probe',{},10_000),'ok')
   const ready=performance.now()
   const signal=AbortSignal.timeout(10_000)
   for(let j=0;j<4096;j++)assert.equal((await rpc.next(signal)).params,j)
   const end=performance.now()
   if(i>=10)data[label].push({drainMs:end-ready,wireAndParsingMs:ready-begin})
  }
 }finally{await rpc.close(50)}
}
for (let i=0;i<4;i++) for(const [m,l] of i%2?[[after,'after'],[before,'before']]:[[before,'before'],[after,'after']])await measure(m,l)
const median=v=>{v.sort((x,y)=>x-y);return (v[(v.length-1)>>1]+v[v.length>>1])/2}
console.log(JSON.stringify({kind:'fixture, no model',node:process.versions.node,notificationsPerBatch:4096,samplesPerArm:data.before.length,
 results:Object.fromEntries(Object.entries(data).map(([arm,rows])=>[arm, {
   drainMs:median(rows.map(x=>x.drainMs)),wireAndParsingMs:median(rows.map(x=>x.wireAndParsingMs)),
 }]))},null,2))
