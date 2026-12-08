/** Offline adequacy probe of the four existing developer-task verifiers.
 * Only counts and booleans leave this process. No artifact answers are persisted.
 */
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {parseTaskManifest} from '../../alaira-core/src/tasks/manifest.ts'
import {evaluateTask} from '../../alaira-core/src/tasks/runner.ts'

const locked={
  'ah-chain-01-canary':'1d49c61cab6de29be4cf03dbab20584968e7917a90347cb3c5bfb03847532ae7',
  'ah-count-02-flush':'f835e7ede27211b4e40348c27684938ce1c9709e2856b5d14c1028d94a68a2d2',
  'ah-sum-01-dispatch':'3e508cb92f2100cd486c4ec79b1b13c698df75e8c94f6698368229f29be7eb8b',
  'ah-time-01-backup':'a5323b82eef6843da583e395a921ed7bee27ca88a2f2e8505e5f5bab31258aab',
}
function* mutations(value: unknown): Generator<unknown> {
  if(value===null){yield false;return}
  if(typeof value==='boolean'){yield !value;return}
  if(typeof value==='number'){yield value===0?1:0;yield String(value);return}
  if(typeof value==='string'){yield value+'#';yield null;return}
  if(Array.isArray(value)){
    for(let i=0;i<value.length;i++){
      yield value.filter((_,j)=>i!==j)
      for(const next of mutations(value[i])) yield value.map((x,j)=>i===j?next:x)
    }
    return
  }
  if(typeof value==='object'){
    const record=value as Record<string,unknown>
    for(const [key,val] of Object.entries(record)){
      yield Object.fromEntries(Object.entries(record).filter(([k])=>key!==k))
      for(const next of mutations(val)) yield {...record,[key]:next}
    }
  }
}
const reports=[]
for(const [id,digest] of Object.entries(locked)){
  const path=join('alaira-core/catalogs/agent-v1-hard',id+'.task.json')
  const task=parseTaskManifest(JSON.parse(readFileSync(path,'utf8')),path)
  const v=task.manifest.verifier
  if(task.manifestHash!==digest||task.manifest.id!==id||v.kind!=='json-subset')throw Error('Unexpected verifier')
  const assess=async (text:string)=>(await evaluateTask(task,{text})).status==='pass'
  const valid=JSON.stringify(v.expected)
  if(!await assess(valid))throw Error('Known good control did not pass')
  const cases=[...new Set([...mutations(v.expected)].map(x=>JSON.stringify(x)))].filter(s=>s!==valid)
  cases.push('{invalid')
  let rejected=0
  for(const text of cases) if(!await assess(text))rejected++
  const key=v.expected!==null&&typeof v.expected==='object'&&!Array.isArray(v.expected)?Object.keys(v.expected)[0]:undefined
  const duplicate=key===undefined?null:await assess('{'+JSON.stringify(key)+':null,'+valid.slice(1))
  reports.push({task:id,mutations:cases.length,rejected,duplicateKeyAccepted:duplicate,manifestHash:digest})
}
console.log(JSON.stringify({scope:'offline-mutation-adequacy-only',reports,usedForGate:false},null,2))
