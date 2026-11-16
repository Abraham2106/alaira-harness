/** Real OS boundary proof; enabled only with an explicit immutable Docker image. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished } from 'vitest'
import { DockerEvaluationRunner } from '../../task-suite/src/isolation.ts'
import { EvaluationRuns } from '../../task-suite/src/runs.ts'
import { ExperimentLedger, type ExperimentEntry } from '@deepseek-ai/dsh-alaira-experiment-ledger'
const compiledUserland = await import(new URL('../lib/index.js', import.meta.url).href) as typeof import('../src/index.ts')
const { computeProfileDigest, openIsolatedEvaluationOverlays, sha256File } = compiledUserland
import type { ModelHarnessProfile, UserlandIsolatedExecutor } from '../src/index.ts'

const docker = process.env.ALAIRA_EVAL_DOCKER
const image = process.env.ALAIRA_EVAL_IMAGE
const configured = typeof docker === 'string' && docker.length > 0 && typeof image === 'string'
  && /^sha256:[a-f0-9]{64}$/.test(image)

async function artifact(root: string, path: string, contents: string): Promise<{ path: string; digest: string }> {
  const absolute = join(root, ...path.split('/'))
  await mkdir(dirname(absolute), { recursive: true })
  await writeFile(absolute, contents, 'utf8')
  return { path, digest: await sha256File(absolute) }
}

function profileOf(artifacts: { path: string; digest: string }[]): ModelHarnessProfile {
  const body = {
    version: 1 as const,
    identity: { driverId: 'docker-isolation-test', modelId: 'node-24' },
    revision: 1,
    artifacts,
    context: {},
  }
  return { ...body, digest: computeProfileDigest(body) }
}

it.skipIf(!configured)('runs tool preflight and invocation in networkless Node container with durable hash-only run receipts', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-docker-userland-'))
  onTestFinished(async () => {
    if (!root.startsWith(join(tmpdir(), 'alaira-docker-userland-'))) throw new Error('Refusing cleanup outside owned fixture')
    await rm(root, { recursive: true, force: true })
  })

  await mkdir(join(root, 'private'), { recursive: true })
  await writeFile(join(root, 'private', 'D_ho.json'), 'held-out-private-marker', 'utf8')
  await writeFile(join(root, 'private', 'D_sl.json'), 'sealed-private-marker', 'utf8')
  const hostLedgerPath = join(root, 'private', 'ledger.sqlite')
  const zero = '0'.repeat(64)
  const hostLedger = await ExperimentLedger.open(hostLedgerPath, 10)
  onTestFinished(() => hostLedger.close())
  const hostEntry: ExperimentEntry = {
    roundId: 'round-b8', candidateId: 'host-ledger-record', diffDigest: zero,
    auditRecord: {
      runId: 'run-b8', driverId: 'fixture', origin: 'evaluation', phase: 'completed', at: '1970-01-01T00:00:00.000Z',
      native: { engine: 'fixture', version: '1.0.0', modelDigest: zero },
      usage: { inputTokens: 1, outputTokens: 0, latencyMs: 1 },
    },
    partitionMetrics: { heldIn: { meanP: 0.5, cost: 1, violations: 0 }, heldOut: { meanP: 0.5, cost: 1, violations: 0 } },
    gateVersion: 'gamma-1', driverVersion: '1.0.0', driverFingerprint: zero,
    seeds: { heldIn: zero, heldOut: zero, sealed: zero }, decision: 'keep', reasonCodes: ['b8-fixture'],
  }
  const hostLedgerTip = hostLedger.appendCandidate(hostEntry).digest
  hostLedger.close()
  const hostLedgerDigest = await sha256File(hostLedgerPath)

  const hostSecretKey = 'ALAIRA_TEST_HOST_SECRET'
  const oldSecret = process.env[hostSecretKey]
  process.env[hostSecretKey] = 'host-only-secret'
  onTestFinished(() => {
    if (oldSecret === undefined) Reflect.deleteProperty(process.env, hostSecretKey)
    else process.env[hostSecretKey] = oldSecret
  })

  const manifest = await artifact(root, 'userland/tools/probe/manifest.json', `${JSON.stringify({
    version: 1, name: 'probe', effect: 'read-only', test: 'test.mjs', handler: 'handler.mjs',
    description: 'Report which runtime restrictions are enforced.',
  })}\n`)
  const test = await artifact(root, 'userland/tools/probe/test.mjs', [
    'if (process.env.ALAIRA_TEST_HOST_SECRET || process.env.NODE_OPTIONS) process.exit(2)',
    'if (process.env.ALAIRA_USERLAND_TOOL_TEST !== "1") process.exit(3)',
    '',
  ].join('\n'))
  const handler = await artifact(root, 'userland/tools/probe/handler.mjs', [
    "import { spawnSync } from 'node:child_process'",
    "import { readFileSync, writeFileSync } from 'node:fs'",
    "import { connect } from 'node:net'",
    'const chunks = []; for await (const chunk of process.stdin) chunks.push(chunk);',
    'JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}")',
    'let processDenied = false; try { const result = spawnSync("/bin/true"); processDenied = result.error?.code === "ERR_ACCESS_DENIED" } catch (error) { processDenied = error.code === "ERR_ACCESS_DENIED" }',
    'let readDenied = false; try { readFileSync("/etc/passwd", "utf8") } catch (error) { readDenied = error.code === "ERR_ACCESS_DENIED" }',
    'const unavailable = path => { try { readFileSync(path, "utf8"); return false } catch (error) { return error.code === "ENOENT" || error.code === "ERR_ACCESS_DENIED" } }',
    'const privateDataUnavailable = ["/work/private/D_ho.json", "/work/private/D_sl.json", "/work/private/ledger.sqlite", "/work/runs.sqlite"].every(unavailable)',
    'let privateWriteDenied = false; try { writeFileSync("/work/private/ledger.sqlite", "attempted-host-ledger-overwrite") } catch (error) { privateWriteDenied = error.code === "ERR_ACCESS_DENIED" }',
    'const networkDenied = await new Promise(resolve => { try { const socket = connect({ host: "192.0.2.1", port: 80 }); socket.once("error", error => resolve(error.code === "ERR_ACCESS_DENIED" || error.code === "ENETUNREACH")); setTimeout(() => { socket.destroy(); resolve(false) }, 1000) } catch (error) { resolve(error.code === "ERR_ACCESS_DENIED" || error.code === "ENETUNREACH") } })',
    'process.stdout.write(JSON.stringify({ hostSecret: process.env.ALAIRA_TEST_HOST_SECRET ?? null, processDenied, readDenied, privateDataUnavailable, privateWriteDenied, networkDenied }))',
    '',
  ].join('\n'))
  const guardManifest = await artifact(root, 'userland/guards/preflight/guard.json', `${JSON.stringify({
    version: 1, name: 'preflight', hook: 'agent/pre-step', handler: 'handler.mjs',
  })}\n`)
  const guardHandler = await artifact(root, 'userland/guards/preflight/handler.mjs', [
    'export async function runGuard(context) {',
    '  if (context.profileDigest.length !== 64) throw new Error("missing profile identity")',
    '  return { kind: "allow" }',
    '}',
    '',
  ].join('\n'))
  const verifierManifest = await artifact(root, 'userland/verifiers/projection/verifier.json', `${JSON.stringify({
    version: 1, name: 'projection', handler: 'handler.mjs',
  })}\n`)
  const verifierHandler = await artifact(root, 'userland/verifiers/projection/handler.mjs', [
    'export async function review(context) {',
    '  if (context.heldOut || context.dsl || context.sealed) throw new Error("partition payload leaked")',
    '  return { stance: "supports", notes: `profile:${context.profileDigest}` }',
    '}',
    '',
  ].join('\n'))

  const runs = new EvaluationRuns(join(root, 'runs.sqlite'))
  onTestFinished(() => runs.close())
  const runner = new DockerEvaluationRunner({ executable: docker!, image: image! })
  const runIds: string[] = []
  const executor: UserlandIsolatedExecutor = async ({ kind, script, timeoutMs, signal }) => {
    const intent = runs.enqueue(`alaira-userland-${kind}@1`, script, 'user')
    runIds.push(intent.id)
    const lease = runs.claim(intent.id)
    if (!lease) {
      runs.cancelQueued(intent.id)
      return { status: 'unsupported', stdout: '', exitCode: null, cleanupConfirmed: true }
    }
    return await runs.execute(lease, script, runner, signal, timeoutMs)
  }

  const profile = profileOf([manifest, test, handler, guardManifest, guardHandler, verifierManifest, verifierHandler])
  const overlay = await openIsolatedEvaluationOverlays({
    workspaceRoot: root,
    profile,
    policyClasses: {},
    executor,
  }).catch((error: unknown) => {
    if (error !== null && typeof error === 'object' && 'results' in error) {
      console.error('Compiled userland preflight results:', JSON.stringify(error.results))
    }
    throw error
  })
  try {
    await overlay.assertPreStep()
    await expect(overlay.consultVerifiers(profile.digest)).resolves.toEqual([{
      stance: 'supports', notes: `profile:${profile.digest}`,
    }])
    const [tool] = overlay.callableTools
    expect(tool?.name).toBe('probe')
    const result = await tool?.invoke({ check: true })
    expect(result).toEqual({
      isError: false,
      value: {
        hostSecret: null, processDenied: true, readDenied: true,
        privateDataUnavailable: true, privateWriteDenied: true, networkDenied: true,
      },
    })
    expect(await sha256File(hostLedgerPath)).toBe(hostLedgerDigest)
    const verifiedHostLedger = await ExperimentLedger.open(hostLedgerPath, 10)
    try {
      const records = verifiedHostLedger.read()
      expect(records).toHaveLength(1)
      expect(records[0]?.digest).toBe(hostLedgerTip)
    } finally {
      verifiedHostLedger.close()
    }
    expect(runIds.map(id => runs.get(id).state)).toEqual(['completed', 'completed', 'completed', 'completed'])
    expect(runIds).toHaveLength(4)
    for (const id of runIds) {
      const record = runs.get(id)
      expect(record.state).toBe('completed')
      expect(record.cleanupConfirmed).toBe(true)
      expect(record.scriptHash).toMatch(/^[a-f0-9]{64}$/)
      expect(record).not.toHaveProperty('script')
    }
  } finally {
    overlay.dispose()
  }
}, 120_000)
