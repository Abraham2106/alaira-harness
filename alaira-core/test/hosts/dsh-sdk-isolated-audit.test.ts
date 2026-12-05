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
