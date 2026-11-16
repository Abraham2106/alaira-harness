/** WP3.7: deterministic (c,q,m) mining without Dho/Dsl leakage; ephemeral worktree proposer cycle. */
import { access, constants, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import {
  buildSurfaceManifest,
  loadHarnessProfile,
} from '../../harness-profile/src/index.ts'
import type { ProposerCampaignView } from '../../task-suite/src/campaign-evaluator.ts'
import {
  FailureMinerError,
  mineFailures,
  ProposerAdapter,
  buildProposerPrompt,
  classifyHeldInFailureTrace,
  createDefaultModelProposerHook,
  signatureKey,
  REFERENCE_HELD_IN_FAILURES,
  initFixtureGitRepo,
  writeUserlandFile,
  CandidateWorktreeError,
  createCandidateWorktree,
} from '../src/index.ts'

const profileInput = {
  version: 1 as const,
  id: 'wp37-fixture',
  surfaces: [
    'userland/prompts',
    'userland/skills',
    'userland/tools',
    'userland/guards',
    'userland/verifiers',
    'userland/profiles',
  ],
  fixed: { prompts: [] as string[], tools: [] as string[], guards: [] as string[] },
  budget: { maxFilesChanged: 4, maxDiffBytes: 4096, maxFileBytes: 2048 },
}

const heldOutTaskId = 'task-held-out-b'
const sealedTaskId = 'task-sealed-c'

it('groups Din failures deterministically by (c,q,m) and keeps Dho/Dsl identifiers out of Bt', () => {
  const dinList = [
    {
      taskId: 'din-a',
      terminalCause: 'verifier:output',
      causalState: 'missing token',
      mechanism: 'tool-invocation',
      traceFragments: ['step:fail:tool timeout'],
    },
    {
      taskId: 'din-b',
      terminalCause: 'verifier:output',
      causalState: 'missing token',
      mechanism: 'tool-invocation',
      traceFragments: ['step:fail:retry exhausted'],
    },
    {
      taskId: 'din-c',
      terminalCause: 'guard:policy',
      causalState: 'blocked write',
      mechanism: 'guard-hook',
      traceFragments: ['guard:deny:path outside userland'],
    },
  ] as const

  const bt = mineFailures(dinList, { forbiddenTaskIds: [heldOutTaskId, sealedTaskId] })
  const toolKey = signatureKey({ c: 'verifier:output', q: 'missing token', m: 'tool-invocation' })
  expect(bt.groups).toHaveLength(2)
  const toolGroup = bt.groups.find(group => group.signatureKey === toolKey)
  expect(toolGroup?.occurrences).toBe(2)
  expect(toolGroup?.surface).toBe('tool')
  expect(toolGroup?.taskIds).toEqual(['din-a', 'din-b'])
  expect(bt.groups.every(group => group.boundedFragments.every(fragment => fragment.length <= 160))).toBe(true)

  const reshuffled = mineFailures([dinList[2], dinList[0], dinList[1]])
  expect(reshuffled.groups.map(group => group.signatureKey)).toEqual(bt.groups.map(group => group.signatureKey))

  const serialized = JSON.stringify(bt)
  expect(serialized).not.toContain(heldOutTaskId)
  expect(serialized).not.toContain(sealedTaskId)
  expect(serialized).not.toContain('heldOutTasks')

  expect(() => mineFailures([
    ...dinList,
    {
      taskId: heldOutTaskId,
      terminalCause: 'leak',
      causalState: 'leak',
      mechanism: 'prompt-section',
      traceFragments: [],
    },
  ], { forbiddenTaskIds: [heldOutTaskId, sealedTaskId] })).toThrow(FailureMinerError)

  const proposerView: ProposerCampaignView = {
    heldIn: {
      metrics: { meanP: 0.25, cost: 12, violations: 0 },
      failureTraces: [{
        taskId: 'din-view',
        taskVersion: '1',
        repetition: 1,
        status: 'fail',
        detail: 'expected widget',
        checks: [{ id: 'verifier:widget', status: 'fail', detail: 'widget missing' }],
      }],
    },
  }
  const fromView = mineFailures(proposerView)
  expect(fromView.groups).toHaveLength(1)
  expect(fromView.heldInMetrics?.meanP).toBe(0.25)
  expect(() => mineFailures({
    ...proposerView,
    heldOut: { metrics: { meanP: 0.9, cost: 8, violations: 0 } },
  } as unknown as ProposerCampaignView)).toThrow(FailureMinerError)

  expect(() => mineFailures({
    ...proposerView,
    heldIn: {
      ...proposerView.heldIn,
      failureTraces: [
        ...proposerView.heldIn.failureTraces,
        {
          taskId: sealedTaskId,
          taskVersion: '1',
          repetition: 1,
          status: 'fail',
          detail: 'sealed',
          checks: [],
        },
      ],
    },
  }, { forbiddenTaskIds: [sealedTaskId] })).toThrow(FailureMinerError)
})

it('labels instruction, tool-misuse, and environment from check details without claiming a trajectory', () => {
  const instruction = classifyHeldInFailureTrace(REFERENCE_HELD_IN_FAILURES.instruction)
  const tool = classifyHeldInFailureTrace(REFERENCE_HELD_IN_FAILURES.toolMisuse)
  const environment = classifyHeldInFailureTrace(REFERENCE_HELD_IN_FAILURES.environment)
  expect(instruction).toMatchObject({ class: 'instruction', basis: 'first-failing-check-id-and-detail' })
  expect(tool).toMatchObject({ class: 'tool-misuse', basis: 'first-failing-check-id-and-detail' })
  expect(environment).toMatchObject({ class: 'environment', basis: 'first-failing-check-id-and-detail' })
  expect(new Set([instruction.class, tool.class, environment.class]).size).toBe(3)

  const view = (trace: typeof REFERENCE_HELD_IN_FAILURES.instruction): ProposerCampaignView => ({
    heldIn: { metrics: { meanP: 0.2, cost: 1, violations: 0 }, failureTraces: [trace] },
  })
  const mined = {
    instruction: mineFailures(view(REFERENCE_HELD_IN_FAILURES.instruction), {
      forbiddenTaskIds: [heldOutTaskId, sealedTaskId],
    }),
    tool: mineFailures(view(REFERENCE_HELD_IN_FAILURES.toolMisuse), {
      forbiddenTaskIds: [heldOutTaskId, sealedTaskId],
    }),
    environment: mineFailures(view(REFERENCE_HELD_IN_FAILURES.environment), {
      forbiddenTaskIds: [heldOutTaskId, sealedTaskId],
    }),
  }
  expect(mined.instruction.groups[0]?.diagnosis.class).toBe('instruction')
  expect(mined.tool.groups[0]?.diagnosis.class).toBe('tool-misuse')
  expect(mined.environment.groups[0]?.diagnosis.class).toBe('environment')
  expect(mined.instruction.groups[0]?.phi.c).toBe('verifier:output')
  expect(mined.tool.groups[0]?.phi.c).toBe('verifier:output')
  expect(mined.environment.groups[0]?.phi.c).toBe('verifier:output')
  expect(mined.instruction.groups[0]?.signatureKey).not.toBe(mined.tool.groups[0]?.signatureKey)
  expect(mined.tool.groups[0]?.signatureKey).not.toBe(mined.environment.groups[0]?.signatureKey)

  const manifest = buildSurfaceManifest(loadHarnessProfile(profileInput))
  const editPolicy = {
    manifestId: manifest.id,
    manifestDigest: manifest.digest,
    editablePaths: manifest.surfaces,
    fixedLoadout: manifest.fixed,
    budget: manifest.budget,
  }
  const instructionPrompt = buildProposerPrompt({ evidence: mined.instruction, editPolicy })
  const toolPrompt = buildProposerPrompt({ evidence: mined.tool, editPolicy })
  expect(instructionPrompt).not.toBe(toolPrompt)
  expect(instructionPrompt).toContain('required greeting')
  expect(toolPrompt).toContain('write_file')
  expect(instructionPrompt).toContain('Miner diagnosis class: instruction')
  expect(toolPrompt).toContain('Miner diagnosis class: tool-misuse')
  expect(instructionPrompt).toContain('not an agent trajectory')
  expect(instructionPrompt).toContain(manifest.digest)
  expect(instructionPrompt).toContain('userland/prompts')
  expect(instructionPrompt).toContain('maxDiffBytes')
  expect(instructionPrompt).not.toContain(heldOutTaskId)
  expect(instructionPrompt).not.toContain(sealedTaskId)
  expect(instructionPrompt).not.toContain('heldOutTasks')
  expect(JSON.stringify(mined.instruction)).not.toContain(heldOutTaskId)
  expect(JSON.stringify(mined.environment)).not.toContain('dsl:')
})

it('runs scripted proposer worktree lifecycle: extract (delta_j, a_j), reject dirty paths outside Sigma, cleanup', async () => {
  const gitRoot = await mkdtemp(path.join(tmpdir(), 'alaira-wp37-git-'))
  onTestFinished(async () => { await rm(gitRoot, { recursive: true, force: true }) })
  await initFixtureGitRepo(gitRoot, {
    'userland/prompts/base.txt': 'baseline prompt\n',
    'kernel/readonly.ts': 'export const k = 1\n',
  })

  const manifest = buildSurfaceManifest(loadHarnessProfile(profileInput))
  const evidence = mineFailures([
    {
      taskId: 'din-worktree',
      terminalCause: 'prompt:section',
      causalState: 'stale directive',
      mechanism: 'prompt-section',
      traceFragments: ['prompt:section:stale'],
    },
  ])

  const unconfigured = new ProposerAdapter({ manifest, gitRoot, roundId: 'no-proposer', evidence })
  await expect(unconfigured.proposeCandidate(1)).rejects.toMatchObject({ code: 'NOT_CONFIGURED' })
  await expect(access(path.join(gitRoot, '.runtime/candidates/no-proposer-1'))).rejects.toThrow()

  const adapter = new ProposerAdapter({
    manifest,
    gitRoot,
    roundId: 'round-1',
    evidence,
    scriptedPatches: [{
      relativePath: 'userland/prompts/base.txt',
      content: 'baseline prompt\ncandidate overlay\n',
      audit: {
        targetSignature: evidence.groups[0]!.signatureKey,
        surface: 'prompt',
        expectedEffect: 'Refresh stale prompt directive mined from Din',
        regressionRisks: ['regress held-out formatting'],
      },
    }],
  })

  const candidate = await adapter.proposeCandidate(1)
  expect(adapter.cost).toEqual({ unit: 'tokens', total: 0, modelCalls: 0, complete: true })
  expect(candidate.admission.decision).toBe('allow')
  expect(candidate.delta.some(file => file.relativePath === 'userland/prompts/base.txt')).toBe(true)
  expect(candidate.audit.surface).toBe('prompt')
  expect(candidate.audit.targetSignature).toMatch(/^[a-f0-9]{64}$/)

  const proposerRequests: GenerateOptions[] = []
  const driver: ModelDriver = {
    metadata: { apiVersion: 1, id: brandString<DriverId>('billing-fixture'), kind: 'model', tools: 'none', implementation: { name: 'fixture', version: '1' } },
    async *stream(request) {
      proposerRequests.push(request)
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'invalid JSON' } }
      yield { type: 'usage', usage: { inputTokens: 5, outputTokens: 2 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
    async listModels() { return [] },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async dispose() {},
  }
  const modelProposer = new ProposerAdapter({
    manifest, gitRoot, roundId: 'billed-rejection', evidence, modelDriver: driver,
    modelHook: createDefaultModelProposerHook({ provider: 'fixture', model: 'fixture' }),
  })
  await expect(modelProposer.proposeCandidate(1)).rejects.toMatchObject({ code: 'AUDIT_INVALID' })
  expect(modelProposer.cost).toEqual({ unit: 'tokens', total: 7, modelCalls: 1, complete: true })
  const requestText = proposerRequests.flatMap(request => request.messages).flatMap(message => message.content)
    .filter(block => block.type === 'text').map(block => block.text).join('\n')
  expect(requestText).toContain(manifest.digest)
  expect(requestText).toContain('userland/prompts')
  expect(requestText).toContain('maxDiffBytes')
  expect(requestText).not.toContain('integrityRoot')
  expect(requestText).not.toContain('kernel/readonly.ts')

  const worktreeRel = path.join('.runtime', 'candidates', 'round-1-1')
  const worktreePath = path.join(gitRoot, worktreeRel)
  await expect(access(worktreePath, constants.F_OK)).rejects.toThrow()

  const dirty = await createCandidateWorktree({
    gitRoot,
    roundId: 'round-dirty',
    candidateIndex: 9,
    profile: manifest,
  })
  onTestFinished(async () => { await dirty.cancel() })
  await writeUserlandFile(dirty.worktreePath, 'userland/prompts/ok.txt', 'ok\n', manifest)
  const evilPath = path.join(dirty.worktreePath, 'packages', 'alaira', 'evil.ts')
  await mkdir(path.dirname(evilPath), { recursive: true })
  await writeFile(evilPath, 'export {}\n', 'utf8')
  await expect(() => dirty.finish()).rejects.toMatchObject({ code: 'DIRTY_OUTSIDE_SIGMA' satisfies CandidateWorktreeError['code'] })
  await dirty.cancel()
  await expect(access(dirty.worktreePath, constants.F_OK)).rejects.toThrow()

  const rejectAdapter = new ProposerAdapter({
    manifest,
    gitRoot,
    roundId: 'round-reject',
    evidence,
    scriptedPatches: [{
      relativePath: 'kernel/readonly.ts',
      content: 'export const k = 2\n',
      audit: {
        targetSignature: evidence.groups[0]!.signatureKey,
        surface: 'prompt',
        expectedEffect: 'should never apply',
        regressionRisks: [],
      },
    }],
  })
  await expect(rejectAdapter.proposeCandidate(2)).rejects.toMatchObject({
    code: 'INVALID_PATH' satisfies CandidateWorktreeError['code'],
  })
}, 60_000)
