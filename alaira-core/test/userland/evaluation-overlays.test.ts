/** Isolated evaluation consumes skills, preflights tools, and fail-closes guards/verifiers. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, onTestFinished } from '../harness.ts'
import {
  ToolPreflightRejectedError,
  UserlandGuardRejectedError,
  UserlandVerifierDisputedError,
  computeProfileDigest,
  evaluationSurfaceOf,
  openIsolatedEvaluationOverlays,
  sha256File,
  type ModelHarnessProfile,
  type UserlandExecutionKind,
  type UserlandIsolatedExecutor,
} from '../../src/userland/index.ts'

async function ownedTemp(prefix: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), prefix))
  onTestFinished(async () => {
    await rm(root, { recursive: true, force: true })
  })
  return root
}

async function artifact(root: string, relative: string, content: string): Promise<{ path: string; digest: string }> {
  const absolute = join(root, ...relative.split('/'))
  await mkdir(dirname(absolute), { recursive: true })
  await writeFile(absolute, content, 'utf8')
  return { path: relative, digest: await sha256File(absolute) }
}

function profileOf(artifacts: { path: string; digest: string }[]): ModelHarnessProfile {
  const body = {
    version: 1 as const,
    identity: { driverId: 'overlay-driver', modelId: 'overlay-model' },
    revision: 1,
    artifacts,
    context: {},
  }
  return { ...body, digest: computeProfileDigest(body) }
}

function isolatedExecutor(
  reply: (kind: UserlandExecutionKind, script: string) => { stdout: string; exitCode?: number; status?: 'completed' | 'failed' } = () => ({ stdout: '' }),
): UserlandIsolatedExecutor {
  return async ({ kind, script }) => {
    const result = reply(kind, script)
    return {
      status: result.status ?? 'completed',
      stdout: result.stdout,
      exitCode: result.exitCode ?? 0,
      cleanupConfirmed: true,
    }
  }
}

it('classifies known surfaces and rejects unknown prefixes', () => {
  expect(evaluationSurfaceOf('userland/prompts/a.txt')).toBe('prompt')
  expect(evaluationSurfaceOf('userland/skills/format/skill.json')).toBe('skill')
  expect(evaluationSurfaceOf('userland/tools/echo/manifest.json')).toBe('tool')
  expect(evaluationSurfaceOf('userland/guards/deny/guard.json')).toBe('guard')
  expect(evaluationSurfaceOf('userland/verifiers/diag/verifier.json')).toBe('verifier')
  expect(evaluationSurfaceOf('userland/profiles/x.json')).toBeNull()
  expect(evaluationSurfaceOf('kernel/gate.ts')).toBeNull()
})

it('injects skill text and rejects an invalid skill layout', async () => {
  const root = await ownedTemp('alaira-overlay-skill-')
  const prompt = await artifact(root, 'userland/prompts/base.txt', 'BASE_PROMPT\n')
  const skill = await artifact(root, 'userland/skills/format/skill.json', `${JSON.stringify({
    version: 1, name: 'format', description: 'SKILL_MARKER answer token-ok', grantedTools: [],
  })}\n`)
  const note = await artifact(root, 'userland/skills/format/note.md', 'BODY_MARKER\n')
  const overlay = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, skill, note]),
    policyClasses: { run_isolated: 'process' },
  })
  expect(overlay.systemText).toContain('BASE_PROMPT')
  expect(overlay.systemText).toContain('SKILL_MARKER')
  expect(overlay.systemText).toContain('BODY_MARKER')
  expect(overlay.surfaces).toEqual(['prompt', 'skill'])
  overlay.dispose()

  const bogus = await artifact(root, 'userland/skills/unwired.json', '{}\n')
  await expect(openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, bogus]),
    policyClasses: {},
  })).rejects.toThrow(/invalid skill overlay path/)
})

it('preflights tools, exposes read-only and workspace-write snapshot handlers, and fail-closes a denying guard', async () => {
  const root = await ownedTemp('alaira-overlay-tool-guard-')
  const prompt = await artifact(root, 'userland/prompts/base.txt', 'BASE\n')
  const manifest = await artifact(root, 'userland/tools/echo/manifest.json', `${JSON.stringify({
    version: 1, name: 'echo', effect: 'read-only', test: 'test.mjs',
  })}\n`)
  const test = await artifact(root, 'userland/tools/echo/test.mjs', 'process.exit(0)\n')
  const tools = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, manifest, test]),
    policyClasses: {},
    executor: isolatedExecutor(),
    toolPreflightTimeoutMs: 5_000,
  })
  expect(tools.toolNames).toEqual(['echo'])
  expect(tools.callableTools).toEqual([])
  expect(tools.systemText).toContain('BASE')
  expect(tools.systemText).not.toContain('echo')
  tools.dispose()

  const formatHandler = await artifact(root, 'userland/tools/format_token/handler.mjs', [
    'const chunks=[];for await (const chunk of process.stdin) chunks.push(chunk);',
    'JSON.parse(Buffer.concat(chunks).toString(\'utf8\')||\'{}\');',
    'process.stdout.write(JSON.stringify({ text: \'token-ok\' }))',
    '',
  ].join('\n'))
  const callableManifest = await artifact(root, 'userland/tools/format_token/manifest.json', `${JSON.stringify({
    version: 1, name: 'format_token', effect: 'read-only', test: 'test.mjs', handler: 'handler.mjs',
    description: 'Return the evaluation token.',
  })}\n`)
  const callableTest = await artifact(root, 'userland/tools/format_token/test.mjs', 'process.exit(0)\n')
  const callable = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf([prompt, callableManifest, callableTest, formatHandler]),
    policyClasses: {},
    executor: isolatedExecutor(kind => ({
      stdout: kind === 'tool' ? JSON.stringify({ text: 'token-ok' }) : '',
    })),
    toolPreflightTimeoutMs: 5_000,
  })
  expect(callable.callableTools.map(tool => tool.name)).toEqual(['format_token'])
  expect(await callable.callableTools[0]!.invoke({})).toEqual({ isError: false, value: { text: 'token-ok' } })
  callable.dispose()

  const processManifest = await artifact(root, 'userland/tools/shellish/manifest.json', `${JSON.stringify({
    version: 1, name: 'shellish', effect: 'process', test: 'test.mjs', handler: 'handler.mjs',
    description: 'Must not become model-callable.',
  })}\n`)
  const processTest = await artifact(root, 'userland/tools/shellish/test.mjs', 'process.exit(0)\n')
  const processHandler = await artifact(root, 'userland/tools/shellish/handler.mjs', 'process.stdout.write("{}")\n')
  await expect(openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf([prompt, processManifest, processTest, processHandler]),
    policyClasses: {},
    executor: isolatedExecutor(),
    toolPreflightTimeoutMs: 5_000,
  })).rejects.toBeInstanceOf(ToolPreflightRejectedError)

  const writeHandler = await artifact(root, 'userland/tools/stamp_ok/handler.mjs', [
    'process.stdout.write(JSON.stringify({ writes: [{ path: \'result.txt\', text: \'OK\' }] }))',
    '',
  ].join('\n'))
  const writeManifest = await artifact(root, 'userland/tools/stamp_ok/manifest.json', `${JSON.stringify({
    version: 1, name: 'stamp_ok', effect: 'workspace-write', test: 'test.mjs', handler: 'handler.mjs',
    description: 'Stamp the isolated result file.',
  })}\n`)
  const writeTest = await artifact(root, 'userland/tools/stamp_ok/test.mjs', 'process.exit(0)\n')
  const writeOverlay = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf([prompt, writeManifest, writeTest, writeHandler]),
    policyClasses: {},
    executor: isolatedExecutor(kind => ({
      stdout: kind === 'tool' ? JSON.stringify({ writes: [{ path: 'result.txt', text: 'OK' }] }) : '',
    })),
    toolPreflightTimeoutMs: 5_000,
  })
  expect(writeOverlay.callableTools.map(tool => ({ name: tool.name, effect: tool.effect, digest: tool.digest }))).toEqual([{
    name: 'stamp_ok', effect: 'workspace-write', digest: writeManifest.digest,
  }])
  expect(await writeOverlay.callableTools[0]!.invoke({})).toEqual({
    isError: false, value: { writes: [{ path: 'result.txt', text: 'OK' }] },
  })
  writeOverlay.dispose()

  const broken = await artifact(root, 'userland/tools/broken-echo/manifest.json', `${JSON.stringify({
    version: 1, name: 'broken-echo', effect: 'read-only', test: 'test.mjs',
  })}\n`)
  const brokenTest = await artifact(root, 'userland/tools/broken-echo/test.mjs', 'process.exit(2)\n')
  await expect(openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, broken, brokenTest]),
    policyClasses: {},
    executor: isolatedExecutor((kind, script) => kind === 'preflight'
      && script.includes(Buffer.from('process.exit(2)\n', 'utf8').toString('base64'))
      ? { stdout: '', status: 'failed', exitCode: 2 }
      : { stdout: '' }),
    toolPreflightTimeoutMs: 5_000,
  })).rejects.toThrow(/Userland tool preflight rejected/)

  const guard = await artifact(root, 'userland/guards/block/guard.json', `${JSON.stringify({
    version: 1, name: 'block', hook: 'agent/pre-step', handler: 'handler.mjs',
  })}\n`)
  const handler = await artifact(root, 'userland/guards/block/handler.mjs', [
    'export async function runGuard() { return { kind: "deny", reason: "blocked-by-guard" } }',
    '',
  ].join('\n'))
  const denied = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, guard, handler]),
    policyClasses: {},
    executor: isolatedExecutor(kind => ({
      stdout: kind === 'guard' ? '__ALAI_USERLAND_RESULT__:{"kind":"deny","reason":"blocked-by-guard"}\n' : '',
    })),
  })
  await expect(denied.assertPreStep()).rejects.toBeInstanceOf(UserlandGuardRejectedError)
  denied.dispose()
})

it('consults verifiers without partition payloads and rejects a dispute', async () => {
  const root = await ownedTemp('alaira-overlay-verifier-')
  const prompt = await artifact(root, 'userland/prompts/base.txt', 'BASE\n')
  const support = await artifact(root, 'userland/verifiers/ok/verifier.json', `${JSON.stringify({
    version: 1, name: 'ok', handler: 'handler.mjs',
  })}\n`)
  const supportHandler = await artifact(root, 'userland/verifiers/ok/handler.mjs', [
    'export async function review(context) {',
    '  if (context.heldOut || context.dsl) throw new Error("partition leak")',
    '  return { stance: "supports", notes: "ok" }',
    '}',
    '',
  ].join('\n'))
  const overlay = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, support, supportHandler]),
    policyClasses: {},
    executor: isolatedExecutor(kind => ({
      stdout: kind === 'verifier' ? '__ALAI_USERLAND_RESULT__:{"stance":"supports","notes":"ok"}\n' : '',
    })),
  })
  await expect(overlay.consultVerifiers('a'.repeat(64))).resolves.toEqual([{ stance: 'supports', notes: 'ok' }])
  overlay.dispose()

  const dispute = await artifact(root, 'userland/verifiers/no/verifier.json', `${JSON.stringify({
    version: 1, name: 'no', handler: 'handler.mjs',
  })}\n`)
  const disputeHandler = await artifact(root, 'userland/verifiers/no/handler.mjs', [
    'export async function review() { return { stance: "disputes", notes: "no" } }',
    '',
  ].join('\n'))
  const disputed = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile: profileOf( [prompt, dispute, disputeHandler]),
    policyClasses: {},
    executor: isolatedExecutor(kind => ({
      stdout: kind === 'verifier' ? '__ALAI_USERLAND_RESULT__:{"stance":"disputes","notes":"no"}\n' : '',
    })),
  })
  await expect(disputed.consultVerifiers('b'.repeat(64))).rejects.toBeInstanceOf(UserlandVerifierDisputedError)
  disputed.dispose()
})
