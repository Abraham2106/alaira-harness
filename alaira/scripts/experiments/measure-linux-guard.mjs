/** Linux-only, keyless benchmark of the protected guard and its normal Docker runner. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { access, mkdir, mkdtemp, rm, stat, writeFile } from 'node:fs/promises'
import { cpus, release, tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { DockerEvaluationRunner } from '../../../alaira-core/src/tasks/isolation.ts'
import { EvaluationRuns } from '../../../alaira-core/src/tasks/runs.ts'
import { createDockerUserlandExecutor } from '../../../alaira-core/src/tasks/userland-executor.ts'
import { openIsolatedEvaluationOverlays } from '../../../alaira-core/src/userland/evaluation-overlays.ts'
import { computeProfileDigest } from '../../../alaira-core/src/userland/profile-store.ts'

const socket = '/var/run/docker.sock'
const guardRoot = 'userland/guards/probe'
const manifestPath = `${guardRoot}/guard.json`
const handlerPath = `${guardRoot}/probe.mjs`
const records = '__ALAI_USERLAND_RESULT__'
const fixtureCases = [
  { name: 'allow', code: 'return {kind:"allow"}' },
  { name: 'deny', code: 'return {kind:"deny",reason:"fixture-denial"}', error: /fixture-denial/ },
  { name: 'invalid-input', code: 'return {kind:"allow"}', manifest: '{', error: SyntaxError },
  { name: 'invalid-output', code: 'return {kind:"unknown"}', error: /invalid decision/ },
  {
    name: 'partial-output',
    code: `process.stdout.write('${records}:{"kind":"allow"}', () => process.exit(3)); await new Promise(resolve => setInterval(resolve, 1000))`,
    error: /isolated execution failed; exit 3; cleanup confirmed/,
  },
]

/** Check host prerequisites, without starting a process or consulting a remote Docker endpoint. */
export async function checkLinuxGuardPrerequisites({ executable, image, platform = process.platform }) {
  if (platform !== 'linux') throw new Error('Linux guard benchmark is Linux-only')
  if (!executable || !isAbsolute(executable)) throw new Error('Set ALAIRA_EVAL_DOCKER to an absolute Docker executable')
  if (!/^sha256:[a-f0-9]{64}$/.test(image ?? '')) throw new Error('Set ALAIRA_EVAL_IMAGE to an immutable local sha256 image ID')
  try {
    if (!(await stat(executable)).isFile()) throw new Error('Not a regular file')
    await access(executable, constants.X_OK)
  } catch (cause) {
    throw new Error('ALAIRA_EVAL_DOCKER is not an executable file', { cause })
  }
  try {
    if (!(await stat(socket)).isSocket()) throw new Error('Not a socket')
    await access(socket, constants.R_OK | constants.W_OK)
  } catch (cause) {
    throw new Error('The local Docker socket /var/run/docker.sock is not accessible', { cause })
  }
}

async function prepare(root, fixture) {
  await mkdir(join(root, guardRoot), { recursive: true })
  const files = {
    [manifestPath]: fixture.manifest ?? JSON.stringify({
      version: 1, name: 'probe', hook: 'agent/pre-step', handler: 'probe.mjs',
    }),
    [handlerPath]: `export async function runGuard(input) {
      if (!/^24[.]/.test(process.versions.node)) {
        return {kind:"deny", reason:"Linux guard benchmark requires container Node 24; observed " + process.versions.node}
      }
      if (!/^[a-f0-9]{64}$/.test(input.profileDigest) || input.surfaces.join(',') !== 'guard'
        || input.skillDigests.length !== 0 || Object.keys(input).length !== 3) {
        throw new Error('invalid guard projection')
      }
      ${fixture.code}
    }\n`,
  }
  const artifacts = []
  for (const [path, source] of Object.entries(files)) {
    await writeFile(join(root, path), source)
    artifacts.push({ path, digest: createHash('sha256').update(source).digest('hex') })
  }
  const body = { version: 1, identity: { driverId: 'linux-guard', modelId: 'fixture' }, revision: 1, artifacts, context: {} }
  return { ...body, digest: computeProfileDigest(body) }
}

function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return {
    n: sorted.length,
    medianMs: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
    p95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1],
  }
}

/** Measure the real guard around an inert evaluation continuation. No candidate code or model call. */
export async function measureLinuxGuard({ executable, image, iterations, signal }) {
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > 200) throw new Error('Iterations must be 1–200')
  await checkLinuxGuardPrerequisites({ executable, image })
  const root = await mkdtemp(join(tmpdir(), 'alaira-linux-guard-'))
  let runs
  let uncertainCleanup = false
  try {
    runs = new EvaluationRuns(join(root, 'runs.sqlite'))
    const runner = new DockerEvaluationRunner({ executable, image })
    const admitted = createDockerUserlandExecutor(() => runs, runner, signal)
    let executorMs
    let invocationObserved
    const executor = async input => {
      const start = performance.now()
      try {
        const result = await admitted(input).catch(error => {
          uncertainCleanup = true
          throw error
        })
        uncertainCleanup ||= !result.cleanupConfirmed
        assert.equal(result.cleanupConfirmed, true, 'the runner did not confirm cleanup')
        if (result.status === 'unsupported') {
          throw new Error('Local Docker daemon or immutable image unavailable; no fallback')
        }
        invocationObserved = true
        return result
      } finally {
        executorMs = performance.now() - start
      }
    }
    const prepared = await Promise.all(fixtureCases.map(async fixture => {
      const dir = join(root, fixture.name)
      return { ...fixture, dir, profile: await prepare(dir, fixture) }
    }))
    async function step(fixture) {
      signal?.throwIfAborted()
      executorMs = undefined
      invocationObserved = false
      let entered = false
      const start = performance.now()
      const overlay = await openIsolatedEvaluationOverlays({
        workspaceRoot: fixture.dir, profile: fixture.profile, policyClasses: {}, executor, signal, strictLinuxGuards: true,
      })
      try {
        const evaluate = async () => {
          await overlay.assertPreStep()
          entered = true
        }
        if (fixture.error) await assert.rejects(evaluate(), fixture.error)
        else await evaluate()
        assert.equal(entered, fixture.name === 'allow', `continuation parity for ${fixture.name}`)
        assert.equal(invocationObserved, fixture.name !== 'invalid-input', `executor parity for ${fixture.name}`)
      } finally {
        overlay.dispose()
      }
      return { protectedStepMs: performance.now() - start, executorMs: executorMs ?? null }
    }
    // The initial observed launch is not a promise that daemon/image caches were cold.
    const initialAllow = await step(prepared[0])
    const deadlineDir = join(root, 'deadline')
    const deadline = {
      name: 'deadline',
      code: 'await new Promise(resolve => setInterval(resolve, 1000))',
      error: /userland guard exceeded 8000ms/,
      dir: deadlineDir,
    }
    const deadlineProbe = await step({ ...deadline, profile: await prepare(deadlineDir, deadline) })
    const samples = new Map(prepared.map(fixture => [fixture.name, []]))
    for (let i = 0; i < iterations; i++) {
      for (let j = 0; j < prepared.length; j++) {
        const fixture = prepared[(j + i) % prepared.length]
        samples.get(fixture.name).push(await step(fixture))
      }
    }
    return {
      platform: process.platform, arch: process.arch, kernel: release(), cpu: cpus()[0]?.model, node: process.version,
      image, initialAllow, deadlineProbe,
      repeated: Object.fromEntries([...samples].map(([name, timings]) => [
        name,
        {
          protectedStep: summarize(timings.map(row => row.protectedStepMs)),
          executor: name === 'invalid-input' ? null : summarize(timings.map(row => row.executorMs)),
        },
      ])),
    }
  } finally {
    try {
      runs?.close()
    } finally {
      if (uncertainCleanup) console.error(`Unconfirmed cleanup: retained queue at ${join(root, 'runs.sqlite')}`)
      else await rm(root, { recursive: true, force: true })
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const controller = new AbortController()
  const stop = () => controller.abort(new Error('Linux guard benchmark interrupted'))
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    const result = await measureLinuxGuard({
      executable: process.env.ALAIRA_EVAL_DOCKER,
      image: process.env.ALAIRA_EVAL_IMAGE,
      iterations: Number(process.argv[2] ?? '10'),
      signal: controller.signal,
    })
    console.log(JSON.stringify(result, null, 2))
  } catch (error) {
    console.error(`Linux guard benchmark stopped: ${error.message}`)
    process.exitCode = 1
  } finally {
    process.removeListener('SIGINT', stop)
    process.removeListener('SIGTERM', stop)
  }
}
