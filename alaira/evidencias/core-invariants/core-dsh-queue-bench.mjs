// Keyless wall-time comparison of the actual CampaignEvaluator queue through the same source DSH deployment.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'

const implementation = resolve(process.argv[2] ?? '.')
if (!process.argv[3]) throw new Error('Supply a local DSH source checkout with dependencies')
const dsh = resolve(process.argv[3])
const built = process.argv[5] === undefined ? undefined : resolve(process.argv[5])
const repetitions = Number(process.argv[4] ?? 3)
assert.ok(Number.isSafeInteger(repetitions) && repetitions >= 1 && repetitions <= 6)
const source = (path) => import(pathToFileURL(join(implementation, 'alaira-core/src', path)).href)
const [
  { DshSdkTaskEvaluator }, { CampaignEvaluator }, { CampaignEvidenceStore },
  { parseTaskManifest }, { TaskCatalog }, { splitTaskCatalog },
] = await Promise.all([
  source('hosts/dsh-sdk/evaluator.ts'), source('tasks/campaign-evaluator.ts'), source('tasks/campaign-evidence.ts'),
  source('tasks/manifest.ts'), source('tasks/catalog.ts'), source('tasks/partitions.ts'),
])
const root = await mkdtemp(join(tmpdir(), 'alaira-core-dsh-parity-'))
const fixture = join(implementation, 'alaira-core/test/fixtures/dsh-audit/runtime-model.mjs')
const store = new CampaignEvidenceStore(join(root, 'evidence.sqlite'))
try {
  const createRuntime = async (mode, taskRoot = root) => {
  const compiled = mode === 'compiled'
  const patch = join(taskRoot, `audit-${mode}.patch.yml`)
  await writeFile(patch, `- insert:
    - id: alaira-conformance-mock
      name: ${JSON.stringify(fixture)}
    - id: alaira-audit
      name: ${JSON.stringify((compiled ? join(built, 'packages/alaira/audit/lib/index.js') : join(dsh, 'packages/alaira/audit/src/index.ts')))}
      config:
        path: ${JSON.stringify(join(taskRoot, `policy-${mode}.sqlite`))}
        maxRecords: 1000
    - id: alaira-tool-policy
      name: ${JSON.stringify((compiled ? join(built, 'packages/alaira/tool-policy/lib/index.js') : join(implementation, 'packages/alaira/tool-policy/src/index.ts')))}
      config:
        revision: locked-keyless-bench
        classes: {}
    - id: alaira-sdk-locked-evaluation-policy
      name: ${JSON.stringify(join(implementation, 'alaira-core/hosts-patches/sdk-locked-evaluation-policy.mjs'))}
    - id: alaira-audited-sdk-server
      name: ${JSON.stringify((compiled ? join(built, 'packages/sdk/server/lib/index.js') : join(implementation, 'packages/sdk/server/src/index.ts')))}
      inject: [sdkAppStartup, loader, sdkEvaluationPolicy]
      config:
        requireEvaluationPolicy: true
- id: sdk-jsonrpc-server
  disabled: true
- id: schedule
  disabled: true
- id: tool-plugin-manager
  disabled: true
- id: plugin-manager
  disabled: true
- id: session-log-deepseek
  config:
    enabled: false
`)
  return new DshSdkTaskEvaluator({
    launch: {
      nodePath: process.execPath, ...(compiled ? {} : { nodeArgs: ['--import', pathToFileURL(join(dsh, 'node_modules/tsx/dist/esm/index.mjs')).href] }),
      dshBin: compiled ? join(built, 'apps/cli/lib/bin.js') : join(dsh, 'apps/cli/src/bin.ts'),
      patches: [...(compiled ? [] : [join(dsh, 'apps/cli/src/sdk-source.cordis.patch.yml')]), patch],
      env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP,
        DSH_TELEMETRY_DISABLED: '1', ...(compiled ? {} : { TSX_TSCONFIG_PATH: join(dsh, 'apps/cli/tsconfig.json') }) },
    },
    workRoot: taskRoot, noDelegationPatch: join(implementation, 'alaira-core/hosts-patches/evaluation-no-delegation.cordis.patch.yml'),
    timeouts: { initializeMs: 90_000 }, turnTimeoutMs: 90_000, readPolicyAudit: true,
  })
  }
  const catalog = TaskCatalog.from(Array.from({length:8}, (_, i) => parseTaskManifest({
    suite:'alaira-task-suite', suiteVersion:'1.0.0', id:`audited-task-${i+1}`, version:'1.0.0', title:'Keyless audited task',
    modality:'text', input:{instructions:'Give the fixture response.',fixtures:{}},
    verifier:{kind:'exact-text',expected:i%3===0?'different reference response':'audited fixture response'},
    metric:{name:'fixture',unit:'ratio'},requires:['text'],
  }, 'keyless-core-dsh-bench')))
  const split = splitTaskCatalog(catalog,{seed:'audited-core-queue-bench'})
  const driver={metadata:{apiVersion:1,id:'fixture',kind:'model',tools:'declarative',implementation:{name:'fixture',version:'1.0'}}}
  const request={provider:'alaira-sdk-audit-fixture',model:'clean',maxTokens:128}
  const authority={signal:new AbortController().signal,alive:()=>true}
  const noLegacyAudit={read:async()=>{throw new Error('Unexpected legacy audit source')}}
  const strategies = built === undefined
    ? [{mode:'source',width:1},{mode:'source',width:3}]
    : [{mode:'source',width:1},{mode:'compiled',width:1},{mode:'compiled',width:3}]
  const modeRuntimes={source:await createRuntime('source'),
    ...(built===undefined?{}:{compiled:await createRuntime('compiled')})}
  const identity = strategy => built === undefined ? String(strategy.width) : `${strategy.mode}-${strategy.width}`
  let parity
  const samples=[]
  // Rotate arm order between passes. Every task still starts a fresh and isolated process.
  for(let pass=0;pass<repetitions;pass++) {
    for(let offset=0;offset<strategies.length;offset++){
      const strategy=strategies[(offset+pass)%strategies.length]
      const { mode,width:maxConcurrentTasks }=strategy
      const runtime=modeRuntimes[mode]
      let inFlight=0,peak=0
      const isolated={concurrentSessionIsolation:true,fingerprint:()=>runtime.fingerprint(),evaluate:async (...args)=>{
        peak=Math.max(peak,++inFlight)
        try {
          if (built === undefined) return await runtime.evaluate(...args)
          // The deployment is fixed; only the per-invocation scratch paths differ.
          // Never make parallel subprocesses own the same SQLite audit writer.
          const taskRoot = await mkdtemp(join(root, `task-${mode}-`))
          try { return await (await createRuntime(mode, taskRoot)).evaluate(...args) }
          finally { await rm(taskRoot, {recursive:true,force:true,maxRetries:5,retryDelay:200}) }
        } finally { inFlight-- }
      }}
      const arm=identity(strategy)
      const evaluationId=`bench-${pass+1}-${arm}`
      const evaluator=new CampaignEvaluator(catalog,isolated,noLegacyAudit,{
        split,repetitions:1,requireTaskPolicyAudit:true,maxConcurrentTasks,
        evidence:{store,evaluationId,profileDigest:'1'.repeat(64)},
      })
      const at=performance.now()
      const {evaluationId:_id,...result}=await evaluator.evaluateHeldPartitions(driver,request,authority)
      const elapsedMs=performance.now()-at
      assert.equal(result.executions.completed,6)
      assert.equal(result.policyAuditComplete,true)
      assert.equal(result.totalViolations,0)
      assert.equal(result.cost.complete,true)
      const evidence=store.read(evaluationId).map(({key:{evaluationId:_id,...key},...row})=>({key,...row}))
      assert.equal(evidence.length,6)
      assert.ok(evidence.every(row=>row.state==='completed'&&row.policyAudit?.state==='complete'&&row.policyAudit.violations===0))
      // Deployments keep their own evaluator fingerprint. Only compare outputs for this fixture across modes.
      const comparisons=({evaluatorDigest:_evaluatorDigest,...other})=>other
      const observation=built===undefined?{result,evidence}:{
        result:{...result,comparison:comparisons(result.comparison)},
        evidence:evidence.map(row=>({...row,key:{...row.key,comparison:comparisons(row.key.comparison)}})),
      }
      if(parity===undefined)parity=observation
      else assert.deepEqual(observation,parity)
      assert.equal(peak,maxConcurrentTasks)
      samples.push({pass:pass+1,maxConcurrentTasks,peak,elapsedMs,...(built===undefined?{}:{arm,mode,
        evaluatorFingerprint:result.comparison.evaluatorDigest})})
    }
  }
  const medians=Object.fromEntries(strategies.map(strategy=>{
    const k=identity(strategy)
    const xs=samples.filter(s=>built===undefined?String(s.maxConcurrentTasks)===k:s.arm===k).map(s=>s.elapsedMs).sort((a,b)=>a-b)
    return [k, xs.length%2===1 ? xs[Math.floor(xs.length/2)] : (xs[xs.length/2-1]+xs[xs.length/2])/2]
  }))
  const { result, evidence }=parity
  console.log(JSON.stringify({node:process.versions.node,kind:built===undefined?'source DSH audited SDK, scoped fixture, no real model':'source vs bundled DSH with the audited core task scheduler and SQLite per task, no real model',
    samples,medians,speedRatio:built===undefined?medians[1]/medians[3]:medians['source-1']/medians['compiled-3'],casesPerSample:evidence.length,
    observed:result.executions,heldPass:{heldIn:result.heldIn.metrics.meanP,heldOut:result.heldOut.metrics.meanP},
    cost:result.cost,policyAuditComplete:result.policyAuditComplete,violations:result.totalViolations,
    taskReceiptDigest:createHash('sha256').update(JSON.stringify(evidence.map(({key:{comparison:_comparison,...identity},...row})=>({identity,...row})))).digest('hex'),
  },null,2))
} finally { store.close(); await rm(root,{recursive:true,force:true,maxRetries:5,retryDelay:200}) }
