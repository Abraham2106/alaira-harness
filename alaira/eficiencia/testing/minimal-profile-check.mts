/**
 * What the model would see with the minimal profile (alaira/campanas/dsh-api-v1/minimal) versus the default base,
 * captured from real DSH against the loopback stand-in. No key, no provider. Prints a content-free comparison:
 * tool names, system prompt bytes, inherited instructions and skills per profile.
 *
 *   node --experimental-transform-types --no-warnings alaira/eficiencia/testing/minimal-profile-check.mts
 */
import { mkdtempSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseHarnessComponents } from '../../../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { loadTaskCatalog } from '../../../alaira-core/src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../../alaira-core/src/tasks/partitions.ts'
import { EgressProxy } from '../egress/proxy.ts'
import { FixtureIndex } from '../egress/provenance.ts'
import { parseOutboundRequest } from '../egress/request.ts'
import { EvaluationEnvironment } from '../round/environment.ts'
import { startScriptedToolModel } from './scripted-model.mjs'

const root = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const MODEL = 'stealth/tinsel-alpha'
const profiles = join(root, 'alaira/campanas/dsh-api-v1')
const minimal = parseHarnessComponents(JSON.parse(readFileSync(join(profiles, 'minimal/userland/harness/components.json'), 'utf8')))
const dir = mkdtempSync(join(root, '.runtime/efficiency/minimal-profile-check-'))
const catalog = loadTaskCatalog(join(root, 'alaira-core/catalogs/agent-v1-hard'))
const split = splitTaskCatalog(catalog, { seed: 'agent-v1-hard' })
const task = catalog.list().find(t => t.manifest.id === split.heldIn.tasks[0]!.id)!
const instructions = task.manifest.input.instructions as string

// base = the default profile; candidate = the minimal profile's components (same prompt file).
const environment = new EvaluationEnvironment({ root, dir, model: MODEL, maxOutput: 4096, taskDeadlineMs: 300_000,
  baseDirectory: join(profiles, 'minimal'), baseComponents: {}, change: minimal })
const capture = async (arm: 'base' | 'candidate') => {
  const model = await startScriptedToolModel()
  const proxy = await new EgressProxy({ upstream: model.url, key: 'loopback', log: join(dir, arm + '.jsonl'), mode: 'audit' }).start()
  try {
    const seed = { task: task.manifest.id, arm, instructions, model: MODEL, maxTokens: 4096, toolsDigest: '', systemDigest: '', reminders: {},
      skills: new Set<string>(), fixtures: new FixtureIndex(task.manifest.input.fixtures), forbidden: { strings: [], patterns: [] } }
    const { report } = await proxy.within(seed, () => environment.bind(proxy.url, arm).evaluate(task, arm))
    const first = parseOutboundRequest(report.captured[0]!, instructions)
    const kinds = (kind: string) => first.user.filter(m => m.kind === kind)
    return { tools: first.toolNames, systemBytes: first.systemBytes, requestBytes: report.captured[0]!.length, requests: report.captured.length,
      inheritedInstructions: kinds('inherited-instructions').length, skills: [...new Set(first.user.flatMap(m => m.skills ?? []))].sort() }
  } finally { proxy.close(); model.close() }
}
const summary = { task: task.manifest.id, components: minimal, default: await capture('base'), minimal: await capture('candidate') }
console.log(JSON.stringify(summary, null, 2))
