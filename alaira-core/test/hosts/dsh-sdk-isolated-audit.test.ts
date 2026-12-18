/** Direct host-controlled deployment boundaries; no real provider. */
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import { IsolatedDshPolicyAudit } from '../../src/hosts/dsh-sdk/isolated-audit.ts'
import { DshSdkTaskEvaluator } from '../../src/hosts/dsh-sdk/index.ts'
import { profilePatchText } from '../../src/hosts/dsh-sdk/profile-patch.ts'

it('separates job storage, copies canonical prompt bytes, and refuses unpinned inputs', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-isolated-test-'))
  onTestFinished(() => rm(root, { recursive:true,force:true }))
  const path = join(root, 'fixture.mjs')
  await writeFile(path, 'export {}\n')
  const config = { auditModule:path,policyModule:path,lockedBridge:path,sdkServer:path,revision:'fixture',maxRecords:100 }
  const signal = new AbortController().signal
  const preset = new IsolatedDshPolicyAudit(path, config)
  const evaluator = new DshSdkTaskEvaluator({ workRoot:root,launch:{ dshBin:path,nodePath:process.execPath },isolatedAudit:config })
  expect(evaluator.concurrentSessionIsolation).toBe(true)
  const candidate = join(root, 'prompt.yml'), text = profilePatchText('A literal quoted "prompt".')
  await writeFile(candidate, text)
  const jobs = await Promise.all(['one','two'].map(async name => {
    const job = join(root, name)
    await mkdir(job)
    const [profile,host] = await preset.prepare(job,[candidate],signal)
    expect(await readFile(profile!,'utf8')).toBe(text)
    const audit = await readFile(host!,'utf8')
    expect(audit).toContain(JSON.stringify(join(job,'policy.sqlite')))
    return audit
  }))
  expect(jobs[0]).not.toBe(jobs[1])
  const rejected = join(root,'rejected')
  await mkdir(rejected)
  await writeFile(candidate,text+'# not canonical\n')
  await expect(preset.prepare(rejected,[candidate],signal)).rejects.toThrow('canonical prompt profile')
  await writeFile(path, 'export const changed = true\n')
  await expect(preset.prepare(rejected,[],signal)).rejects.toThrow('pinned audit deployment entry changed')
})

it('refuses drift in an explicitly supplied host launch overlay', async () => {
  const root = await mkdtemp(join(tmpdir(),'alaira-isolated-launch-pin-'))
  onTestFinished(()=>rm(root,{recursive:true,force:true}))
  const entry=join(root,'module.mjs'), patch=join(root,'launch.yml'), job=join(root,'job')
  await writeFile(entry,'export {}\n')
  await writeFile(patch,'[]\n')
  await mkdir(job)
  const deployment={auditModule:entry,policyModule:entry,lockedBridge:entry,sdkServer:entry,revision:'fixture',maxRecords:100}
  const preset=new IsolatedDshPolicyAudit(entry,deployment,[patch])
  await writeFile(patch,'# changed host overlay\n[]\n')
  await expect(preset.prepare(job,[],new AbortController().signal)).rejects.toThrow('pinned audit deployment entry changed')
})

it('pins classified read tools into the fingerprint and the generated policy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-isolated-classes-'))
  onTestFinished(() => rm(root, { recursive:true,force:true }))
  const path = join(root, 'fixture.mjs')
  await writeFile(path, 'export {}\n')
  const base = { auditModule:path,policyModule:path,lockedBridge:path,sdkServer:path,revision:'fixture',maxRecords:100 }
  const locked = new IsolatedDshPolicyAudit(path, base)
  const reads = new IsolatedDshPolicyAudit(path, { ...base, classes:{ read:'read-only',grep:'read-only' } })
  expect(locked.readsFiles).toBe(false)
  expect(reads.readsFiles).toBe(true)
  expect(reads.fingerprint).not.toBe(locked.fingerprint)
  expect(new IsolatedDshPolicyAudit(path, { ...base, classes:{} }).fingerprint).toBe(locked.fingerprint)
  expect(() => new IsolatedDshPolicyAudit(path, { ...base, classes:{ bash:'process' as never } })).toThrow('tool class')
  const job = join(root, 'job')
  await mkdir(job)
  const [host] = await reads.prepare(job, [], new AbortController().signal)
  expect(await readFile(host!, 'utf8')).toContain('classes: {"grep":"read-only","read":"read-only"}')
})

it('refuses audited fixture tasks unless the deployment authorizes reads', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-isolated-fixtures-'))
  onTestFinished(() => rm(root, { recursive:true,force:true }))
  const path = join(root, 'fixture.mjs')
  await writeFile(path, 'export {}\n')
  const config = { auditModule:path,policyModule:path,lockedBridge:path,sdkServer:path,revision:'fixture',maxRecords:100 }
  const evaluator = new DshSdkTaskEvaluator({ workRoot:root,launch:{ dshBin:path,nodePath:process.execPath },isolatedAudit:config })
  const task = { unsupportedReason:null, manifest:{ id:'t',version:'1.0.0',modality:'text',
    input:{ instructions:'Read data.txt',fixtures:{ 'data.txt':'1\n' } },verifier:{ kind:'exact-text',expected:'1' } } }
  const driver = { metadata:{ apiVersion:1,id:'d',kind:'model',tools:'declarative',implementation:{ name:'dsh-sdk',version:'1' } } }
  await expect(evaluator.evaluate(task as never, driver as never, { provider:'p',model:'m' },
    { signal:new AbortController().signal,alive:() => true })).rejects.toThrow('authorized read tool')
})

it('authorizes only workspace-relative classified calls in the workspace bridge', async () => {
  const { authorizeWorkspaceCall, isWorkspaceRelative } = await import('../../hosts-patches/sdk-workspace-evaluation-policy.mjs')
  const call = (args: unknown) => ({ name:'read',arguments:args,signal:new AbortController().signal })
  expect(authorizeWorkspaceCall(call({ file_path:'logs/a.txt' }), 'read-only')).toBe(true)
  expect(authorizeWorkspaceCall(call({ pattern:'**/*.log' }), 'read-only')).toBe(true)
  for (const bad of ['C:/x', '/etc/passwd', '../x', 'a/../../x', '//server/x', String.raw`\\server\x`,'~/x', '']) {
    expect(isWorkspaceRelative(bad)).toBe(false)
    expect(authorizeWorkspaceCall(call({ file_path:bad }), 'read-only')).toBe(false)
  }
  expect(authorizeWorkspaceCall(call({ file_path:'a.txt' }), 'process')).toBe(false)
  expect(authorizeWorkspaceCall(call(null), 'read-only')).toBe(false)
  expect(authorizeWorkspaceCall({ ...call({ file_path:'a.txt' }), parent:'x' }, 'read-only')).toBe(false)
})

it('writes the input-token budget into the bridge config and the fingerprint only when set', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-isolated-budget-'))
  onTestFinished(() => rm(root, { recursive:true,force:true }))
  const path = join(root, 'fixture.mjs')
  await writeFile(path, 'export {}\n')
  const base = { auditModule:path,policyModule:path,lockedBridge:path,sdkServer:path,revision:'fixture',maxRecords:100 }
  const plain = new IsolatedDshPolicyAudit(path, base)
  const budgeted = new IsolatedDshPolicyAudit(path, { ...base, inputTokenBudget:40_000 })
  expect(budgeted.fingerprint).not.toBe(plain.fingerprint)
  for (const invalid of [0, -1, 1.5]) expect(() => new IsolatedDshPolicyAudit(path, { ...base, inputTokenBudget:invalid })).toThrow('input-token budget')
  const yaml = async (preset: IsolatedDshPolicyAudit, name: string) => {
    const job = join(root, name)
    await mkdir(job)
    const [host] = await preset.prepare(job, [], new AbortController().signal)
    return readFile(host!, 'utf8')
  }
  expect(await yaml(plain, 'plain')).not.toContain('inputTokenBudget')
  expect(await yaml(budgeted, 'budgeted')).toContain(`name: ${JSON.stringify(path)}\n      config:\n        inputTokenBudget: 40000\n`)
  // The evaluator passes its own budget to the deployment; a different one in the deployment is refused.
  const launch = { dshBin:path,nodePath:process.execPath }
  expect(() => new DshSdkTaskEvaluator({ workRoot:root,launch,isolatedAudit:{ ...base, inputTokenBudget:5 },taskTokenBudget:6 }))
    .toThrow('must be the evaluator taskTokenBudget')
  const evaluator = new DshSdkTaskEvaluator({ workRoot:root,launch,isolatedAudit:base,taskTokenBudget:40_000 })
  expect(evaluator.fingerprint()).not.toBe(new DshSdkTaskEvaluator({ workRoot:root,launch,isolatedAudit:base }).fingerprint())
})
