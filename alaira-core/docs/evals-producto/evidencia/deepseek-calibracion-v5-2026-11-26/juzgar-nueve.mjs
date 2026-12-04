import {readFileSync,writeFileSync,existsSync} from 'node:fs'
import {loadProductSuite} from 'file:///C:/ah/wt/alaira-evals/src/evals/suite-loader.ts'
import {rubricSource} from 'file:///C:/ah/wt/alaira-evals/src/evals/judging.ts'
import {buildJudgeMessages,parseVerdict,JUDGE_SCHEMA} from 'file:///C:/ah/wt/alaira-evals/src/evals/judge-prompt.ts'
const root='C:/ah/wt/alaira-evals'
const ev=root+'/docs/evals-producto/evidencia/inkling-v5-2026-11-26'
const rows=JSON.parse(readFileSync(ev+'/executions.json','utf8')).filter(x=>x.reason==='judge-pending')
const suite=await loadProductSuite(root+'/catalogs/product-v5',root+'/catalogs/confirmatory-alaira-owned')
const rubric=suite.rubrics.find(x=>x.id==='grounded-summary')?.text
if(rows.length!==9 || !rubric)throw Error('unexpected pending cases or missing rubric')
const out='${USERPROFILE}/AppData/Local/Temp/alaira-judge-v5-nine.json'
const result=existsSync(out)?JSON.parse(readFileSync(out,'utf8')):[]
for(const row of rows.slice(result.length)){
 const entry=suite.cases.find(x=>x.meta.taskId===row.key.taskId && x.meta.taskVersion===row.key.taskVersion)
 if(!entry || entry.meta.judge?.rubricId!=='grounded-summary' || entry.meta.judge.pointer || typeof row.artifact?.text!=='string')throw Error('unexpected judging target')
 const messages=buildJudgeMessages({input:rubricSource(entry),answer:row.artifact.text,rubric})
 const response=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+process.env.OPENROUTER_API_KEY,'content-type':'application/json'},body:JSON.stringify({model:'deepseek/deepseek-v4.1-flash-1017',temperature:0,max_tokens:1024,stream:false,messages,response_format:{type:'json_schema',json_schema:{name:'judge_verdict',strict:true,schema:JUDGE_SCHEMA}}}),signal:AbortSignal.timeout(120000)})
 if(!response.ok){console.log(JSON.stringify({error:'HTTP '+response.status,next:row.key}));break}
 const data=await response.json(), choice=data.choices?.[0]
 let verdict='unknown',explanation=null,parseError=null
 try{if(choice?.finish_reason!=='stop')throw Error('finish: '+choice?.finish_reason);const x=parseVerdict(choice.message.content);verdict=x.verdict;explanation=x.explanation}catch(e){parseError=e.message}
 result.push({key:row.key,verdict,explanation,parseError,usage:data.usage,reportedModel:data.model,finish:choice?.finish_reason})
 writeFileSync(out,JSON.stringify(result,null,2))
 console.log(JSON.stringify({progress:result.length,total:rows.length,key:row.key,verdict}))
}
