/**
 * Compare default and minimal DSH requests against a loopback model on three held-in tasks.
 * Replay the minimal frames through the audited persona projection. This measures UTF-8 request
 * sizes, not provider token counts or task accuracy. No credentials or external calls.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/testing/minimal-profile-check.mts
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseHarnessComponents } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'
import { minimalPersonaRequest } from '../egress/guarded-evaluator.ts'
import { EgressProxy } from '../egress/proxy.ts'
import { FixtureIndex } from '../egress/provenance.ts'
import { parseOutboundRequest } from '../egress/request.ts'
import { EvaluationEnvironment } from '../round/environment.ts'
import { startScriptedToolModel } from './scripted-model.mjs'

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const MODEL = 'stealth/tinsel-alpha'
const profiles = join(root, 'alaira/campanas/dsh-api-v1')
const minimal = parseHarnessComponents(JSON.parse(readFileSync(join(profiles, 'minimal/userland/harness/components.json'), 'utf8')))
const parent = join(root, '.runtime/efficiency')
mkdirSync(parent, { recursive: true })
const dir = mkdtempSync(join(parent, 'minimal-profile-check-'))
const catalog = loadTaskCatalog(join(root, 'alaira-core/catalogs/agent-v1-hard'))
const split = splitTaskCatalog(catalog, { seed: 'agent-v1-hard' })
const tasks = split.heldIn.tasks.slice(0, 3)
assert.equal(tasks.length, 3, 'expected three development tasks')

function summarize(frames: readonly string[], instructions: string) {
  const first = parseOutboundRequest(frames[0]!, instructions)
  return {
    tools: first.toolNames,
    systemBytes: first.systemBytes,
    requestBytes: Buffer.byteLength(frames[0]!),
    totalBytes: frames.reduce((n, raw) => n + Buffer.byteLength(raw), 0),
    requests: frames.length,
    inheritedInstructions: first.user.filter(m => m.kind === 'inherited-instructions').length,
    skills: [...new Set(first.user.flatMap(m => m.skills ?? []))].sort(),
  }
}

// Pair each projected request with the exact DSH frame it came from. This measures transport size only.
type Arm = 'default' | 'minimal' | 'projected'
const comparisons: ({ task: string } & Record<Arm, ReturnType<typeof summarize>>)[] = []
for (const ref of tasks) {
  const task = catalog.list().find(t => t.manifest.id === ref.id && t.manifest.version === ref.version)!
  const { instructions, fixtures } = task.manifest.input
  if (typeof instructions !== 'string') throw new Error('expected a text task')
  const capture = async (arm: 'base' | 'candidate') => {
    const work = mkdtempSync(join(dir, arm + '-'))
    const environment = new EvaluationEnvironment({ root, dir: work, model: MODEL, maxOutput: 4096, taskDeadlineMs: 300_000,
      baseDirectory: join(profiles, 'minimal'), baseComponents: {}, change: minimal })
    const model = await startScriptedToolModel({ rehearsalPatch: true })
    const proxy = new EgressProxy({ upstream: model.url, key: 'loopback', log: join(work, 'requests.jsonl'), mode: 'audit' })
    try {
      await proxy.start()
      const seed = { task: ref.id, arm, instructions, model: MODEL, maxTokens: 4096, toolsDigest: '', systemDigest: '', reminders: {},
        skills: new Set<string>(), fixtures: new FixtureIndex(fixtures), forbidden: { strings: [], patterns: [] } }
      const { result, report } = await proxy.within(seed, () => environment.bind(proxy.url, arm).evaluate(task, arm))
      if (result.status === 'rejected') throw result.reason
      assert.ok(['pass', 'fail'].includes(result.value.status), 'incomplete evaluation')
      assert.ok(report.captured.length > 0, 'no requests captured')
      return report.captured
    } finally { proxy.close(); model.close() }
  }

  const base = await capture('base')
  const candidate = await capture('candidate')
  const projected = candidate.map(raw => {
    const next = minimalPersonaRequest(raw, MODEL, instructions)
    const before = parseOutboundRequest(raw, instructions)
    const after = parseOutboundRequest(next, instructions)
    assert.equal(after.toolsDigest, before.toolsDigest)
    assert.equal(after.staticOptionsDigest, before.staticOptionsDigest)
    assert.deepEqual(after.user.filter(m => m.kind !== 'skill-catalog'), before.user.filter(m => m.kind !== 'skill-catalog'))
    assert.deepEqual(after.toolResults, before.toolResults)
    return next
  })
  comparisons.push({ task: ref.id, default: summarize(base, instructions), minimal: summarize(candidate, instructions),
    projected: summarize(projected, instructions) })
}
const total = (arm: Arm) => comparisons.reduce((sum, row) => sum + row[arm].totalBytes, 0)
console.log(JSON.stringify({ components: minimal, comparisons, totalBytes: {
  default: total('default'), minimal: total('minimal'), projected: total('projected'),
} }, null, 2))
