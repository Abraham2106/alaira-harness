import {readFileSync,writeFileSync} from 'node:fs'
import {buildJudgeMessages,parseVerdict,JUDGE_SCHEMA} from 'file:///C:/ah/wt/alaira-evals/src/evals/judge-prompt.ts'
import {rubricSource} from 'file:///C:/ah/wt/alaira-evals/src/evals/judging.ts'
import {loadProductSuite} from 'file:///C:/ah/wt/alaira-evals/src/evals/suite-loader.ts'
import {readPointer} from 'file:///C:/ah/wt/alaira-evals/src/evals/pointer.ts'
const model='deepseek/deepseek-v4.1-flash-1017'
const root='C:/ah/wt/alaira-evals'
const results=JSON.parse(readFileSync('${USERPROFILE}/AppData/Local/Temp/alaira-inkling-test.json','utf8'))
const suite=await loadProductSuite(root+'/catalogs/product-v1',root+'/catalogs/confirmatory-alaira-owned')
const ids=['test-f7-01-archivo-museo','test-f7-03-estacion-costera','test-f8-01-inscripcion-taller']
const rows=[]
for(const id of ids){
 const entry=suite.cases.find(x=>x.meta.taskId===id), row=results.rows.find(x=>x.id===id)
 const rubric=suite.rubrics.find(x=>x.id===entry.meta.judge.rubricId)
 const answer=readPointer(JSON.parse(row.artifact.text),entry.meta.judge.pointer)
 const messages=buildJudgeMessages({input:rubricSource(entry),answer,rubric:rubric.text})
 try{
  const r=await fetch('https://openrouter.ai/api/v1/chat/completions',{method:'POST',headers:{authorization:'Bearer '+process.env.OPENROUTER_API_KEY,'content-type':'application/json'},body:JSON.stringify({model,temperature:0,max_tokens:1024,stream:false,messages,response_format:{type:'json_schema',json_schema:{name:'judge_verdict',strict:true,schema:JUDGE_SCHEMA}}}),signal:AbortSignal.timeout(120000)})
  if(!r.ok)throw Error('HTTP '+r.status)
  const data=await r.json(),choice=data.choices?.[0]
  if(choice?.finish_reason!=='stop')throw Error('incomplete '+choice?.finish_reason)
  rows.push({id,answer,verdict:parseVerdict(choice.message.content),usage:data.usage,reportedModel:data.model})
 }catch(e){rows.push({id,error:e.message})}
 writeFileSync('${USERPROFILE}/AppData/Local/Temp/alaira-inkling-judged.json',JSON.stringify({model,rows},null,2))
 console.log(JSON.stringify({id,verdict:rows.at(-1).verdict?.verdict??rows.at(-1).error}))
}
