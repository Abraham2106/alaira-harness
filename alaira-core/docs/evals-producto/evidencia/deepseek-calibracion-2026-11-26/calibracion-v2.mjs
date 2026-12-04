import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {buildJudgeMessages,parseVerdict,JUDGE_SCHEMA,JUDGE_PROMPT_VERSION} from 'file:///C:/ah/wt/alaira-evals/src/evals/judge-prompt.ts'
import {calibrateJudge} from 'file:///C:/ah/wt/alaira-evals/src/evals/calibration.ts'
import {hashValue} from 'file:///C:/ah/wt/alaira-evals/src/tasks/canonical.ts'
const root='C:/ah/wt/alaira-evals/catalogs/product-v1'
const src=JSON.parse(readFileSync(root+'/calibration/judge-labels-v2.json','utf8'))
const model='deepseek/deepseek-v4.1-flash-1017'
const out='${USERPROFILE}/AppData/Local/Temp/alaira-deepseek-calibration-v2.json'
const stored=existsSync(out)?JSON.parse(readFileSync(out,'utf8')):{model,rows:[]}
const hash=x=>createHash('sha256').update(x).digest('hex')
const rubrics=Object.fromEntries(['top-risk','live-task'].map(id=>[id,readFileSync(root+'/rubrics/'+id+'.rubric.md','utf8').replace(/\r\n/g,'\n').replace(/^---\nid: [^\n]+\nversion: [^\n]+\n---\n/,'').trim()]))
for(const item of src.labels.slice(stored.rows.length)){
 try{
  const messages=buildJudgeMessages({input:item.input,answer:item.answer,rubric:rubrics[item.rubricId]})
  const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+process.env.OPENROUTER_API_KEY,'content-type':'application/json'},body:JSON.stringify({model,temperature:0,max_tokens:1024,stream:false,messages,response_format:{type:'json_schema',json_schema:{name:'judge_verdict',strict:true,schema:JUDGE_SCHEMA}}}),signal:AbortSignal.timeout(120000)})
  if(!r.ok)throw Error('HTTP '+r.status)
  const data=await r.json(), choice=data.choices?.[0]
  let verdict='unknown',explanation=null,parseError=null
  try { if(choice?.finish_reason!=='stop')throw Error('finish: '+choice?.finish_reason); const parsed=parseVerdict(choice.message.content);verdict=parsed.verdict;explanation=parsed.explanation }catch(e){parseError=e.message}
  stored.rows.push({id:item.id,rubricId:item.rubricId,expected:item.label,verdict,explanation,parseError,usage:data.usage,reportedModel:data.model,finish:choice?.finish_reason})
  writeFileSync(out,JSON.stringify(stored,null,2))
  console.log(JSON.stringify({progress:stored.rows.length,total:src.labels.length,id:item.id,verdict}))
 }catch(e){console.log(JSON.stringify({error:e.message,next:item.id}));break}
}
if(stored.rows.length===src.labels.length){
 const labels={format:'alaira-judge-labels',formatVersion:1,labeler:src.labeler,labels:src.labels.map(x=>({taskId:x.id,artifactHash:hashValue({input:x.input,answer:x.answer,rubric:rubrics[x.rubricId]}),label:x.label}))}
 const observations=stored.rows.map((r,i)=>({taskId:r.id,artifactHash:labels.labels[i].artifactHash,verdict:r.verdict}))
 const rubricHashes=['top-risk','live-task'].map(id=>hashValue({id,version:1,text:rubrics[id]}))
 const fingerprint=hash(JSON.stringify({model,prompt:JUDGE_PROMPT_VERSION,maxTokens:1024,temperature:0,endpoint:'openrouter'}))
 stored.calibration=calibrateJudge(labels,observations,{judgeFingerprint:fingerprint,judgeIdentity:'openrouter/'+model,rubricHashes,date:'2026-11-26'})
 writeFileSync(out,JSON.stringify(stored,null,2))
 console.log(JSON.stringify({done:true,metrics:stored.calibration.metrics,calibrated:stored.calibration.calibrated}))
}

