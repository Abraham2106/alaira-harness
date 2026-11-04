import { Context } from '@deepseek-ai/cordis'
import Loader,{ type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import { mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { mkdtemp,writeFile,readFile,rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect,it,onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { AuditActorId,AuditOperationId } from '../src/types.ts'
import Audit from '../src/index.ts'
import { AuditLedger } from '../src/ledger.ts'

it('boots host audit through Loader and retains a committed observation after fiber disposal',async()=>{
  const prefix=join(tmpdir(),'alaira-audit-loader-'),root=await mkdtemp(prefix),ctx=new Context()
  onTestFinished(async()=>{
    await ctx.fiber.dispose()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned audit fixture')
    await rm(root,{ recursive:true,force:true })
  })
  const path=join(root,'cordis.yml'),database=join(root,'audit.sqlite')
  await writeFile(path,JSON.stringify([{ id:'audit',name:'fixture-audit',config:{ path:database,maxRecords:10 } }]))
  ctx.baseUrl=pathToFileURL(root).href+'/'
  await ctx.plugin(Loader)
  const importer:ModuleLoaderV2={
    version:'v2',loadCache:new Map(),import:async(name)=>{
      if(name!=='fixture-audit')throw new Error('Unexpected audit fixture module')
      return Audit
    },
    register():never{throw new Error('Unexpected module hook')},
    getOrCreateModuleJob():never{throw new Error('Unexpected module job')},
    resolveSync():never{throw new Error('Unexpected module resolution')},
    load():never{throw new Error('Unexpected module load')},
  }
  ctx.loader.internal=importer
  await mountRootInclude(ctx,path)
  await ctx.loader.await()
  const service=ctx.alairaAudit
  const record=await service.append({
    actor:brandString<AuditActorId>('fixture-owner'),operation:brandString<AuditOperationId>('fixture-operation'),
    origin:'local',action:'read_file',
    policy:'policy-1',phase:'decision',result:'deny',
  })
  expect(await service.read()).toEqual([record])
  expect(await service.status()).toEqual({
    records:1,capacity:10,remaining:9,head:record.digest,reconciliation:[],
  })
  const unfinished=await service.append({ ...record.fact,phase:'decision',result:'allow' })
  expect((await service.status()).reconciliation).toEqual([record.fact.operation])
  const exported=await service.exportSnapshot('checkpoint.jsonl')
  const contents=await readFile(join(root,'checkpoint.jsonl'),'utf8')
  expect(contents.trim().split('\n').map(line=>JSON.parse(line) as unknown)).toEqual([record,unfinished])
  expect(exported).toEqual({ records:2,sha256:createHash('sha256').update(contents).digest('hex') })
  await expect(service.exportSnapshot('checkpoint.jsonl')).rejects.toThrow()
  await expect(service.exportSnapshot('../escape.jsonl')).rejects.toThrow('basename')
  await service.append({ ...record.fact,phase:'outcome',result:'unavailable' })
  expect((await service.status()).reconciliation).toEqual([record.fact.operation])
  await service.append({ ...record.fact,phase:'outcome',result:'failure' })
  expect((await service.status()).reconciliation).toEqual([])
  await ctx.fiber.dispose()
  await expect(service.read()).rejects.toThrow('closed')
  const reopened=await AuditLedger.open(database,10)
  try{expect(reopened.read()).toHaveLength(4)}finally{reopened.close()}
})
