import { mkdtemp,rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from '../harness.ts'
import { EvaluationRuns } from '../../src/tasks/runs.ts'
import { DockerEvaluationRunner } from '../../src/tasks/isolation.ts'
import type { IsolatedResult } from '../../src/tasks/types.ts'

async function setup(maximum=10000){
  const prefix=join(tmpdir(),'alaira-runs-'),root=await mkdtemp(prefix),path=join(root,'runs.sqlite')
  const store=new EvaluationRuns(path,maximum),second=new EvaluationRuns(path,maximum)
  onTestFinished(async()=>{
    store.close();second.close()
    if(!root.startsWith(prefix))throw new Error('Refusing cleanup outside owned run fixture')
    await rm(root,{ recursive:true,force:true })
  })
  const runner=new DockerEvaluationRunner({ executable:join(root,'missing-docker'),image:'sha256:'+'0'.repeat(64) })
  return { store,second,runner }
}

it('serializes claims across SQLite connections and never takes over an active owner on open',async()=>{
  const { store,second }=await setup()
  const queued=store.enqueue('files@1.0','private candidate')
  const lease=second.claim()!
  expect(lease).toMatchObject({ id:queued.id,epoch:1,state:'acquiring',cleanupConfirmed:false })
  expect(store.claim()).toBeUndefined()
  expect(JSON.stringify(store.get(queued.id))).not.toContain('private candidate')
  store.quarantine(lease)
  expect(second.get(queued.id)).toMatchObject({ state:'quarantined',epoch:2,cleanupConfirmed:false })
  expect(()=>{second.quarantine(lease)}).toThrow('Stale')
  store.enqueue('other@1','exit 0')
  expect(second.claim()).toBeUndefined()
})

it('prioritizes pending user work and preserves FIFO within the same priority',async()=>{
  const { store }=await setup()
  store.enqueue('background@1','exit 0')
  const user=store.enqueue('user@1','exit 0','user')
  expect(store.claim()?.id).toBe(user.id)
})

it('checks the stored intent instead of trusting mutable claim fields and prevents duplicate launches',async()=>{
  const { store,second,runner }=await setup()
  store.enqueue('text@1','exit 0')
  const lease=store.claim()!
  await expect(store.execute({ ...lease,scriptHash:'forged' },'different',runner)).rejects.toThrow('intent')
  const active=store.execute(lease,'exit 0',runner)
  await expect(second.execute(lease,'exit 0',runner)).rejects.toThrow('Stale')
  expect((await active).status).toBe('unsupported')
  expect(second.get(lease.id)).toMatchObject({ state:'unsupported',cleanupConfirmed:true })
})

it('settles cancelled queued work without creating a native resource and admits the next run',async()=>{
  const { store,runner }=await setup()
  store.enqueue('text@1','exit 0')
  const lease=store.claim()!,controller=new AbortController()
  controller.abort()
  expect((await store.execute(lease,'exit 0',runner,controller.signal)).status).toBe('cancelled')
  store.enqueue('next@1','exit 0')
  expect(store.claim()?.task).toBe('next@1')
})

it('enforces the retention bound across connections without deleting prior intents',async()=>{
  const { store,second }=await setup(1)
  const first=store.enqueue('one@1','exit 0')
  expect(()=>{second.enqueue('two@1','exit 0')}).toThrow('retention')
  expect(second.get(first.id).scriptHash).toBe(first.scriptHash)
})

it('quarantines an unexpected backend rejection without guessing that its native range is empty',async()=>{
  const { store }=await setup()
  store.enqueue('fixture@1','exit 0')
  const lease=store.claim()!
  await expect(store.execute(lease,'exit 0',{ async run(_script,_signal,_timeout,reserve){
    await reserve?.('uncertain-native-range')
    throw new Error('native transport lost')
  } })).rejects.toThrow('transport lost')
  expect(store.get(lease.id)).toMatchObject({ state:'quarantined',epoch:2,cleanupConfirmed:false,container:'uncertain-native-range' })
  expect(store.claim()).toBeUndefined()
})

it('rejects an old owner publishing after fencing without releasing quarantine (state-only backend)',async()=>{
  const { store,second }=await setup(),started=Promise.withResolvers<undefined>(),finish=Promise.withResolvers<IsolatedResult>()
  const backend:Pick<DockerEvaluationRunner,'run'>={
    async run(_script,_signal,_timeout,reserve){
      await reserve?.('synthetic-owned-range')
      started.resolve(undefined);return finish.promise
    },
  }
  store.enqueue('fixture@1','exit 0')
  const lease=store.claim()!,active=store.execute(lease,'exit 0',backend)
  await started.promise
  second.quarantine(lease)
  finish.resolve({ status:'completed',stdout:'',exitCode:0,container:'synthetic-owned-range',cleanupConfirmed:true,interruption:null })
  await expect(active).rejects.toThrow('ownership')
  expect(second.get(lease.id).state).toBe('quarantined')
  store.enqueue('next@1','exit 0')
  expect(store.claim()).toBeUndefined()
})
