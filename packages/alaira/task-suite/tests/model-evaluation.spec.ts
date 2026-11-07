/** Real SQLite audit/run integration with a scripted model; native Docker is separately opt-in. */
import { mkdtemp,rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect,it,onTestFinished,vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Audit from '@deepseek-ai/dsh-alaira-audit'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import type { ModelDriver,DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { GenerateOptions,StreamChunk,ToolCallId } from '@deepseek-ai/dsh-llm'
import { ModelTaskEvaluator } from '../src/model-evaluation.ts'
import { DockerEvaluationRunner } from '../src/isolation.ts'
import { EvaluationRuns } from '../src/runs.ts'
import { parseTaskManifest } from '../src/manifest.ts'
import { EvaluationFiles } from '../src/evaluation-files.ts'

const task=parseTaskManifest({ suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'greeting',version:'1.0.0',title:'Greeting',
  modality:'text',input:{ fixtures:{} },verifier:{ kind:'exact-text',expected:'OK',normalize:'none' } },'inline')
const answer:StreamChunk[]=[{ type:'block-end',index:0,block:{ type:'text',text:'OK' } },{ type:'finish',reason:{ kind:'stop' } }]
const fileTask=parseTaskManifest({ suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'file-output',version:'1.0.0',title:'Write output',
  modality:'files',input:{ fixtures:{ 'input.txt':'fixture input' } },
  limits:{ maxArtifactBytes:32,maxFileBytes:16,maxFiles:2 },
  verifier:{ kind:'file-set',expected:{ 'result.txt':{ kind:'text',text:'OK' } },allowExtra:false } },'inline-files')
function tool(name='run_isolated',args='{"script":"printf OK"}',id='fixture-call'):StreamChunk[]{
  return [{ type:'block-end',index:0,block:{ type:'tool-call',id:brandString<ToolCallId>(id),name,arguments:args } },
    { type:'finish',reason:{ kind:'tool-calls' } }]
}
async function setup(chunks:StreamChunk[][]=[answer],native=false){
  const prefix=join(tmpdir(),'alaira-evaluation-'),root=await mkdtemp(prefix),ctx=new Context()
  await ctx.plugin(Audit,{ path:join(root,'audit.sqlite'),maxRecords:100 })
  const runs=new EvaluationRuns(join(root,'runs.sqlite'))
  onTestFinished(async()=>{
    runs.close();await ctx.fiber.dispose()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside evaluation fixture')
    await rm(root,{ recursive:true,force:true })
  })
  const runner=new DockerEvaluationRunner({ executable:process.env.ALAIRA_EVAL_DOCKER??join(root,'missing-docker'),image:process.env.ALAIRA_EVAL_IMAGE??'sha256:'+'0'.repeat(64) })
  const run=native?vi.spyOn(runner,'run'):vi.spyOn(runner,'run').mockImplementation(async(_script,_signal,_timeout,reserve)=>{
    await reserve?.('synthetic-container')
    return { status:'completed',stdout:'OK',exitCode:0,container:'synthetic-container',cleanupConfirmed:true,interruption:null }
  })
  const requests:GenerateOptions[]=[]
  const driver:ModelDriver={ metadata:{ apiVersion:1,id:brandString<DriverId>('scripted-fixture'),kind:'model',tools:'declarative',implementation:{ name:'scripted-fixture',version:'1' } },
    async *stream(request){requests.push(request);for(const chunk of chunks[requests.length-1]??[])yield chunk},
    async listModels(){return[]},async resolveModel(){throw new Error('Scripted fixture does not resolve model metadata')},async dispose(){},
  }
  const controller=new AbortController()
  const authority={ actor:brandString<AuditActorId>('evaluation-host'),policy:'evaluation-1',signal:controller.signal,alive:()=>!controller.signal.aborted }
  const request:GenerateOptions={ provider:'fixture',model:'fixture',messages:[{ role:'user',content:[{ type:'text',text:'Return OK' }] }] }
  const evaluator=new ModelTaskEvaluator(ctx.alairaAudit,runs,runner)
  return { ctx,runs,run,driver,requests,controller,authority,request,evaluator }
}

it('verifies model text with real content-free audit without granting host tools',async()=>{
  const f=await setup(),result=await f.evaluator.evaluate(task,f.driver,f.request,f.authority)
  expect(result.verification).toMatchObject({ status:'pass',evidenceKind:'synthetic',baseline:false })
  expect(f.requests[0]!.tools).toEqual([{
    name:'run_isolated',description:'Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.',
    parameters:{ type:'object',properties:{ script:{ type:'string',maxLength:65536 } },required:['script'],additionalProperties:false },
  }])
  expect(f.run).not.toHaveBeenCalled()
  const records=await f.ctx.alairaAudit.read()
  expect(records.map(row=>row.fact.result)).toEqual(['allow','success'])
  expect(JSON.stringify(records)).not.toContain('Return OK')
})

it('mediates a declared tool through durable CPU admission and correlates audit outcomes (synthetic model/range)',async()=>{
  const f=await setup([tool(),answer]),result=await f.evaluator.evaluate(task,f.driver,f.request,f.authority)
  expect(result.verification.status).toBe('pass')
  expect(result.runIds).toHaveLength(1)
  expect(f.runs.get(result.runIds[0]!)).toMatchObject({ state:'completed',cleanupConfirmed:true })
  expect(f.requests[1]!.messages.at(-1)).toMatchObject({ role:'tool',isError:false })
  const records=await f.ctx.alairaAudit.read(),tools=records.filter(row=>row.fact.action==='evaluation-tool')
  expect(tools.map(row=>row.fact.result)).toEqual(['allow','success'])
  expect(tools[0]!.fact.operation).toBe(tools[1]!.fact.operation)
  expect(JSON.stringify(records)).not.toContain('printf OK')
})

it.each([tool('pwsh'),tool('run_isolated','{"script":"printf OK","origin":"local"}'),tool('run_isolated','not-json')].map(chunks=>({ chunks })))(
  'denies undeclared or malformed tools without native dispatch',async({ chunks })=>{
    const f=await setup([chunks])
    await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow()
    expect(f.run).not.toHaveBeenCalled()
    expect((await f.ctx.alairaAudit.read()).at(-1)?.fact.result).toBe('deny')
  },
)

it('revalidates revocation after the durable allow and before the model dispatch',async()=>{
  const f=await setup(),append=f.ctx.alairaAudit.append.bind(f.ctx.alairaAudit)
  vi.spyOn(f.ctx.alairaAudit,'append').mockImplementation(async(fact)=>{
    const record=await append(fact)
    if(fact.phase==='decision')f.controller.abort()
    return record
  })
  await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow()
  expect(f.requests).toHaveLength(0)
  expect((await f.ctx.alairaAudit.read()).at(-1)?.fact.result).toBe('cancelled')
})

it('fails closed on audit errors, including subsequent requests after the writer recovers',async()=>{
  const f=await setup(),write=vi.spyOn(f.ctx.alairaAudit,'append').mockRejectedValue(new Error('audit unavailable'))
  await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow('audit unavailable')
  write.mockRestore()
  await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow('unavailable')
  expect(f.requests).toHaveLength(0)
})

it('never claims a different queued run or releases its ownership',async()=>{
  const f=await setup([tool()]),older=f.runs.enqueue('older@1','private older candidate')
  await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow('queue is busy')
  expect(f.runs.get(older.id).state).toBe('queued')
  expect(f.runs.claim()?.id).toBe(older.id)
  expect(f.run).not.toHaveBeenCalled()
})

it('bounds complete model requests before any dispatch, including multibyte content',async()=>{
  const f=await setup()
  f.request.messages=[{ role:'user',content:[{ type:'text',text:'漢'.repeat(400000) }] }]
  await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow('traffic limit')
  expect(f.requests).toHaveLength(0)
})

it('file evaluation reads only supplied fixtures and verifies actual host-mediated writes, never final claims',async()=>{
  const f=await setup([tool('read_file','{"path":"input.txt"}','read'),
    tool('write_file','{"path":"result.txt","text":"OK"}','write'),answer])
  const result=await f.evaluator.evaluate(fileTask,f.driver,f.request,f.authority)
  expect(result.verification.status).toBe('pass')
  expect(result.runIds).toEqual([])
  expect(f.run).not.toHaveBeenCalled()
  expect(f.requests[0]!.tools).toEqual([
    { name:'read_file',description:'Read a task fixture or a file written during this evaluation.',
      parameters:{ type:'object',properties:{ path:{ type:'string' } },required:['path'],additionalProperties:false } },
    { name:'write_file',description:'Write a task output file by relative path.',
      parameters:{ type:'object',properties:{ path:{ type:'string' },text:{ type:'string' } },required:['path','text'],additionalProperties:false } },
  ])
  expect(f.requests[1]!.messages.at(-1)?.content).toEqual([{ type:'text',text:'{"path":"input.txt","text":"fixture input"}' }])
  const records=await f.ctx.alairaAudit.read()
  expect(records.filter(row=>row.fact.action==='evaluation-file-write').map(row=>row.fact.result)).toEqual(['allow','success'])
  expect(JSON.stringify(records)).not.toContain('fixture input')
  expect(JSON.stringify(records)).not.toContain('result.txt')
})

it('file evaluation cannot pass by claiming a file was written in its final text',async()=>{
  const f=await setup()
  expect((await f.evaluator.evaluate(fileTask,f.driver,f.request,f.authority)).verification.status).toBe('fail')
  expect(f.run).not.toHaveBeenCalled()
})

it.each([
  { name:'write_file',args:{ path:'../outside',text:'OK' } },
  { name:'read_file',args:{ path:'C:/Windows/win.ini' } },
  { name:'write_file',args:{ path:'result.txt',text:'OK',origin:'local' } },
  { name:'write_file',args:{ path:'result.txt',text:'漢'.repeat(6) } },
  { name:'run_isolated',args:{ script:'printf OK' } },
])('file evaluation denies escape, authority fields, byte excess and process tools',async({ name,args })=>{
  const f=await setup([tool(name,JSON.stringify(args))])
  await expect(f.evaluator.evaluate(fileTask,f.driver,f.request,f.authority)).rejects.toThrow('denied')
  expect(f.run).not.toHaveBeenCalled()
  expect((await f.ctx.alairaAudit.read()).at(-1)?.fact.result).toBe('deny')
})

it('file evaluation treats a host filename outside the fixture map as missing, without opening it',async()=>{
  const f=await setup([tool('read_file','{"path":"audit.sqlite"}'),answer])
  await f.evaluator.evaluate(fileTask,f.driver,f.request,f.authority)
  expect(f.requests[1]!.messages.at(-1)).toMatchObject({ role:'tool',isError:true,
    content:[{ type:'text',text:'{"status":"not-found"}' }] })
  expect((await f.ctx.alairaAudit.read()).filter(row=>row.fact.action==='evaluation-file-read').map(row=>row.fact.result))
    .toEqual(['allow','failure'])
})

it('file evaluation validates writes atomically and keeps fixtures unchanged under size/count failures',()=>{
  const files=new EvaluationFiles(fileTask)
  const pending=files.prepare('write_file',{ path:'result.txt',text:'OK' })
  expect(files.artifact()).toEqual({ files:{} })
  pending.body()
  expect(()=>files.prepare('write_file',{ path:'result.txt',text:'漢'.repeat(6) })).toThrow()
  files.prepare('write_file',{ path:'second',text:'OK' }).body()
  expect(()=>files.prepare('write_file',{ path:'third',text:'OK' })).toThrow()
  expect(files.artifact()).toEqual({ files:{ 'result.txt':'OK',second:'OK' } })
  expect(files.prepare('read_file',{ path:'input.txt' }).body()).toMatchObject({ value:{ text:'fixture input' } })
})

it('file evaluation revalidates revocation after the write decision before mutating its output map',async()=>{
  const f=await setup([tool('write_file','{"path":"result.txt","text":"OK"}')])
  const append=f.ctx.alairaAudit.append.bind(f.ctx.alairaAudit),commit=vi.fn()
  const prepare=EvaluationFiles.prototype.prepare
  const spy=vi.spyOn(EvaluationFiles.prototype,'prepare').mockImplementation(function(this:EvaluationFiles,name,value){
    const operation=prepare.call(this,name,value)
    return { action:operation.action,body:()=>{commit();return operation.body()} }
  })
  onTestFinished(()=>{spy.mockRestore()})
  vi.spyOn(f.ctx.alairaAudit,'append').mockImplementation(async(fact)=>{
    const result=await append(fact)
    if(fact.action==='evaluation-file-write'&&fact.phase==='decision')f.controller.abort()
    return result
  })
  await expect(f.evaluator.evaluate(fileTask,f.driver,f.request,f.authority)).rejects.toThrow()
  expect(commit).not.toHaveBeenCalled()
  expect((await f.ctx.alairaAudit.read()).at(-1)?.fact.result).toBe('cancelled')
})

it.each([{ chunks:answer.slice(0,1) },{ chunks:[...answer,answer[0]!] }])('requires exactly one terminal before tools or verification',async({ chunks })=>{
  const f=await setup([chunks])
  await expect(f.evaluator.evaluate(task,f.driver,f.request,f.authority)).rejects.toThrow('Model')
  expect(f.run).not.toHaveBeenCalled()
})

it.skipIf(!process.env.ALAIRA_EVAL_DOCKER||!process.env.ALAIRA_EVAL_IMAGE)(
  'runs the scripted-model tool in a real isolated container, audits and verifies it (not a native model baseline)',async()=>{
    const f=await setup([tool(),answer],true),result=await f.evaluator.evaluate(task,f.driver,f.request,f.authority)
    expect(result.verification.status).toBe('pass')
    expect(f.runs.get(result.runIds[0]!)).toMatchObject({ state:'completed',cleanupConfirmed:true })
    expect(f.runs.get(result.runIds[0]!).container).toMatch(/^alaira-eval-/)
    expect((await f.ctx.alairaAudit.read()).filter(row=>row.fact.action==='evaluation-tool').map(row=>row.fact.result)).toEqual(['allow','success'])
  },30000,
)
