import { createHash } from 'node:crypto'
import { mkdir,mkdtemp,rm,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname,join } from 'node:path'
import { expect,it,onTestFinished } from '../harness.ts'
import { loadUserlandOverlays } from '../../src/userland/loader.ts'
import { ModelHarnessProfileStore } from '../../src/userland/profile-store.ts'

async function setup() {
  const root=await mkdtemp(join(tmpdir(),'alaira-loader-admission-'))
  onTestFinished(() => rm(root,{recursive:true,force:true}))
  const files={
    'userland/prompts/base.txt':'verified prompt',
    'userland/skills/status/skill.json':JSON.stringify({version:1,name:'status',description:'Fixture skill',grantedTools:['fixture-lookup']}),
  }
  const artifacts=[]
  for(const [path,body] of Object.entries(files)){
    await mkdir(dirname(join(root,path)),{recursive:true})
    await writeFile(join(root,path),body)
    artifacts.push({path,digest:createHash('sha256').update(body).digest('hex')})
  }
  const store=await ModelHarnessProfileStore.open(join(root,'archive'),root)
  const profile=await store.archive({version:1,identity:{driverId:'fixture',modelId:'loader'},revision:1,artifacts,context:{}})
  return {root,profile}
}

it('verifies and admits the entire overlay before registering any part of it',async()=>{
  const {root,profile}=await setup()
  let prompts=0,skills=0
  const ctx={
    systemPrompt:{ section(){ prompts++; return ()=>undefined } },
    skills:{ publish(){ skills++; return ()=>undefined } },
  }
  await expect(loadUserlandOverlays(ctx,profile,root,{})).rejects.toThrow('unapproved tool fixture-lookup')
  expect([prompts,skills]).toEqual([0,0])
  await writeFile(join(root,'userland/skills/status/skill.json'),'different bytes')
  await expect(loadUserlandOverlays(ctx,profile,root,{'fixture-lookup':'read-only'}))
    .rejects.toMatchObject({reason:'altered-artifact'})
  expect([prompts,skills]).toEqual([0,0])
})

it('rolls back an earlier registry effect if a later registration fails',async()=>{
  const {root,profile}=await setup()
  const effects:string[]=[]
  const ctx={
    systemPrompt:{ section(entry:{text:string}){ effects.push(entry.text); return ()=>{ effects.pop() } } },
    skills:{ publish(){ throw new Error('fixture registry unavailable') } },
  }
  await expect(loadUserlandOverlays(ctx,profile,root,{'fixture-lookup':'read-only'})).rejects.toThrow('fixture registry unavailable')
  expect(effects).toEqual([])
})

it('disposes successful registrations once in reverse order even if one diverges',async()=>{
  const {root,profile}=await setup()
  const releases:string[]=[]
  const ctx={
    systemPrompt:{ section(){ return ()=>{ releases.push('prompt') } } },
    skills:{ publish(){ return ()=>{ releases.push('skill'); throw new Error('fixture release failed') } } },
  }
  const loaded=await loadUserlandOverlays(ctx,profile,root,{'fixture-lookup':'read-only'})
  expect(loaded.sections).toHaveLength(1)
  expect(loaded.skills.map(skill=>skill.name)).toEqual(['status'])
  expect(() => loaded.dispose()).toThrow('Userland overlay disposal failed')
  loaded.dispose()
  expect(releases).toEqual(['skill','prompt'])
})
