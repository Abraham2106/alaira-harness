import { Context } from '@deepseek-ai/cordis'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brandString } from '@deepseek-ai/dsh-brand'
import Audit, { type AuditActorId } from '@deepseek-ai/dsh-alaira-audit'
import { expect, it, onTestFinished } from 'vitest'
import HarnessProfileAdmission, { loadHarnessProfile } from '../src/index.ts'

const inlineProfile = loadHarnessProfile({
  version: 1 as const,
  id: 'alaira-local-default',
  surfaces: [
    'userland/prompts',
    'userland/skills',
    'userland/tools',
    'userland/guards',
    'userland/verifiers',
    'userland/profiles',
  ],
  fixed: { prompts: [] as string[], tools: [] as string[], guards: [] as string[] },
})

it('admitEdit allows declared surfaces, denies kernel paths, and audits harness-edit decisions', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-admission-audit-'))
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })
  await ctx.plugin(Audit, { path: join(root, 'audit.sqlite'), maxRecords: 64 })
  const service = new HarnessProfileAdmission(ctx, inlineProfile)
  expect(await service.admitEdit(['userland/prompts/system.txt'])).toEqual({ decision: 'allow' })
  expect(await service.admitEdit(['kernel/gate.ts'])).toEqual({ decision: 'deny', path: 'kernel/gate.ts' })
  const facts = (await ctx.alairaAudit.read()).map(record => record.fact)
  expect(facts[0]).toEqual(expect.objectContaining({
    actor: brandString<AuditActorId>('harness-evaluation'),
    origin: 'evaluation',
    action: 'harness-edit',
    phase: 'decision',
    result: 'allow',
    policy: 'alaira-local-default',
  }))
  expect(facts[1]).toEqual(expect.objectContaining({
    actor: brandString<AuditActorId>('harness-evaluation'),
    origin: 'evaluation',
    action: 'harness-edit',
    phase: 'decision',
    result: 'deny',
    policy: 'alaira-local-default',
  }))
  expect(facts[1]!.operation).toEqual(expect.any(String))
  expect(facts[1]!.operation).not.toEqual(facts[0]!.operation)
  await expect(service.beforeTool({ file_path: 'kernel/gate.ts' })).rejects.toThrow('outside the declared surfaces')
  await expect(service.beforeTool({ file_path: 'src/app.ts' })).resolves.toBeUndefined()
  await expect(service.beforeTool({ file_path: 'userland/prompts/system.txt' })).resolves.toBeUndefined()
})
