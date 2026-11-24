/** Executable userland surfaces require a host-provided OS-confined runner. */
import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from '../harness.ts'
import { readFileSync } from 'node:fs'
import {
  ToolPreflightRejectedError,
  UserlandGuardRejectedError,
  assertUserlandToolsPreflight,
  computeProfileDigest,
  invokeUserlandGuard,
  mergeKernelAndUserlandToolDecision,
  preflightUserlandTools,
  runUserlandVerifierSubagent,
  sha256File,
  type ModelHarnessProfile,
  type UserlandIsolatedExecutor,
} from '../../src/userland/index.ts'

function sha256Utf8(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

async function workspaceRoot() {
  const prefix = join(tmpdir(), 'alaira-userland-wp33-')
  const root = await mkdtemp(prefix)
  onTestFinished(async () => {
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside owned fixture')
    await rm(root, { recursive: true, force: true })
  })
  return root
}

async function artifact(root: string, path: string, contents: string): Promise<{ path: string; digest: string }> {
  const absolute = join(root, ...path.split('/'))
  await mkdir(dirname(absolute), { recursive: true })
  await writeFile(absolute, contents, 'utf8')
  return { path, digest: await sha256File(absolute) }
}

function profileOf(artifacts: { path: string; digest: string }[]): ModelHarnessProfile {
  const body = {
    version: 1 as const,
    identity: { driverId: 'userland-test', modelId: 'fixture' },
    revision: 1,
    artifacts,
    context: {},
  }
  return { ...body, digest: computeProfileDigest(body) }
}

function sandboxReply(
  reply: (script: string) => { stdout: string; exitCode?: number; status?: 'completed' | 'failed' },
) {
  const requests: Parameters<UserlandIsolatedExecutor>[0][] = []
  const executor: UserlandIsolatedExecutor = async (request) => {
    requests.push(request)
    const result = reply(request.script)
    return {
      status: result.status ?? 'completed',
      stdout: result.stdout,
      exitCode: result.exitCode ?? 0,
      cleanupConfirmed: true,
    }
  }
  return { executor, requests }
}

it('rejects a candidate whose sandboxed tool self-test fails before campaign evaluation', async () => {
  const workspace = await workspaceRoot()
  const manifest = await artifact(workspace, 'userland/tools/broken-echo/manifest.json', `${JSON.stringify({
    version: 1, name: 'broken-echo', effect: 'read-only', test: 'test.mjs',
  })}\n`)
  const test = await artifact(workspace, 'userland/tools/broken-echo/test.mjs', 'process.exit(2)\n')
  const { executor, requests } = sandboxReply(() => ({ stdout: '', status: 'failed', exitCode: 2 }))
  await expect(assertUserlandToolsPreflight(workspace, {
    tools: ['broken-echo'], profile: profileOf([manifest, test]), executor, timeoutMs: 5_000,
  })).rejects.toBeInstanceOf(ToolPreflightRejectedError)
  expect(requests).toHaveLength(1)
  expect(requests[0]?.script).toContain('--permission')
  expect(requests[0]?.script).toContain(Buffer.from('process.exit(2)\n', 'utf8').toString('base64'))
})

it.each(['process', 'network', 'admin'] as const)('refuses %s tools before dispatching their self-test', async (effect) => {
  const workspace = await workspaceRoot()
  const marker = join(workspace, 'self-test-ran')
  const manifest = await artifact(workspace, 'userland/tools/forbidden/manifest.json', `${JSON.stringify({
    version: 1, name: 'forbidden', effect, test: 'test.mjs',
  })}\n`)
  const test = await artifact(workspace, 'userland/tools/forbidden/test.mjs', [
    `await import('node:fs/promises').then(fs => fs.writeFile(${JSON.stringify(marker)}, 'ran'))`,
    '',
  ].join('\n'))
  const { executor, requests } = sandboxReply(() => ({ stdout: '' }))

  const [result] = await preflightUserlandTools(workspace, {
    tools: ['forbidden'], profile: profileOf([manifest, test]), executor,
  })
  expect(result?.effect).toBe(effect)
  expect(result?.passed).toBe(false)
  expect(result?.detail).toContain('not authorized by policy')
  expect(requests).toHaveLength(0)
  await expect(access(marker)).rejects.toThrow()
})

it('fails closed without a runner and keeps host environment values out of the invocation script', async () => {
  const workspace = await workspaceRoot()
  const marker = join(workspace, 'host-execution-marker')
  const manifest = await artifact(workspace, 'userland/tools/safe-test/manifest.json', `${JSON.stringify({
    version: 1, name: 'safe-test', effect: 'read-only', test: 'test.mjs',
  })}\n`)
  const test = await artifact(workspace, 'userland/tools/safe-test/test.mjs', [
    `if (process.env.ALAIRA_TEST_HOST_SECRET || process.env.NODE_OPTIONS) await import('node:fs/promises').then(fs => fs.writeFile(${JSON.stringify(marker)}, 'leaked'))`,
    '',
  ].join('\n'))
  const profile = profileOf([manifest, test])
  const [unavailable] = await preflightUserlandTools(workspace, { tools: ['safe-test'], profile })
  expect(unavailable?.passed).toBe(false)
  expect(unavailable?.detail).toContain('OS-confined userland runner is not configured')
  await expect(access(marker)).rejects.toThrow()

  const oldSecret = process.env.ALAIRA_TEST_HOST_SECRET
  const oldNodeOptions = process.env.NODE_OPTIONS
  process.env.ALAIRA_TEST_HOST_SECRET = 'fixture-host-secret'
  process.env.NODE_OPTIONS = '--require=fixture-host-injection'
  try {
    const { executor, requests } = sandboxReply(() => ({ stdout: '' }))
    const [result] = await preflightUserlandTools(workspace, { tools: ['safe-test'], profile, executor })
    expect(result?.passed).toBe(true)
    expect(requests[0]?.script).toContain('env -i')
    expect(requests[0]?.script).not.toContain('fixture-host-secret')
    expect(requests[0]?.script).not.toContain('fixture-host-injection')
  } finally {
    if (oldSecret === undefined) delete process.env.ALAIRA_TEST_HOST_SECRET
    else process.env.ALAIRA_TEST_HOST_SECRET = oldSecret
    if (oldNodeOptions === undefined) delete process.env.NODE_OPTIONS
    else process.env.NODE_OPTIONS = oldNodeOptions
  }
})

it('keeps userland guards below kernel ToolPolicy denials and waits for sandbox cancellation', async () => {
  const kernelDeny = { kind: 'deny', reason: 'Tool has no configured effect classification' } as const
  const userlandAllow = { kind: 'allow' } as const
  expect(mergeKernelAndUserlandToolDecision(kernelDeny, userlandAllow)).toEqual(kernelDeny)
  const kernelAllow = { kind: 'allow' } as const
  const userlandDeny = { kind: 'deny', reason: 'userland tightened' } as const
  expect(mergeKernelAndUserlandToolDecision(kernelAllow, userlandDeny)).toEqual(userlandDeny)
  await expect(invokeUserlandGuard(async signal => await new Promise<string>((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('sandbox stopped')), { once: true })
  }), 25)).rejects.toBeInstanceOf(UserlandGuardRejectedError)
})

it('returns a typed isolated verifier opinion without issuing VerificationMarks or accepting held-out/sealed keys', async () => {
  // The verifier module has no access to verification marks: it imports nothing from the ledger.
  const verifierSource = readFileSync(new URL('../../src/userland/verifier-subagent.ts', import.meta.url), 'utf8')
  expect(verifierSource).not.toContain('ledger')
  const workspace = await workspaceRoot()
  const context = { signal: sha256Utf8('held-in only') }
  const manifest = await artifact(workspace, 'userland/verifiers/diag/verifier.json', `${JSON.stringify({
    version: 1, name: 'diag', handler: 'handler.mjs',
  })}\n`)
  const handler = await artifact(workspace, 'userland/verifiers/diag/handler.mjs', [
    'export async function review(context) {',
    '  return { stance: "supports", notes: `seen:${context.signal}` }',
    '}',
  ].join('\n'))
  const profile = profileOf([manifest, handler])
  const { executor, requests } = sandboxReply(() => ({
    stdout: '__ALAI_USERLAND_RESULT__:{"stance":"supports","notes":"seen:fixture"}\n',
  }))
  const opinion = await runUserlandVerifierSubagent({
    workspaceRoot: workspace,
    verifierName: 'diag',
    projectedContext: context,
    profile,
    executor,
  })
  expect(opinion).toEqual({ stance: 'supports', notes: 'seen:fixture' })
  expect(requests[0]?.kind).toBe('verifier')
  expect(requests[0]?.script).toContain(Buffer.from(JSON.stringify(context), 'utf8').toString('base64'))
  await expect(runUserlandVerifierSubagent({
    workspaceRoot: workspace,
    verifierName: 'diag',
    projectedContext: { nested: { heldOut: { tasks: ['private'] } } },
    profile,
    executor,
  })).rejects.toThrow(/forbidden partition key/)
  await expect(runUserlandVerifierSubagent({
    workspaceRoot: workspace,
    verifierName: 'diag',
    projectedContext: { dsl: 'forbidden' },
    profile,
    executor,
  })).rejects.toThrow(/forbidden partition key/)
})
