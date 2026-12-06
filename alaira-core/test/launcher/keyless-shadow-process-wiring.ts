import { fileURLToPath } from 'node:url'
import { campaignPlanDigest } from '../../src/tasks/campaign-evaluator.ts'
import { loadTaskCatalog } from '../../src/tasks/catalog.ts'
import { splitTaskCatalog } from '../../src/tasks/partitions.ts'
import type { TaskEvaluatorPort, ModelDriverPort, EvaluationRequestPort } from '../../src/tasks/ports.ts'
import { ScriptedTaskEvaluator } from '../contracts/doubles.ts'
import { KEYLESS_SHADOW_REQUEST } from './keyless-shadow-admission.ts'

export function fixtureWiring(beforeDispatch: () => void) {
  const catalog = loadTaskCatalog(fileURLToPath(new URL('../fixtures/launcher/catalog/', import.meta.url)))
  const split = splitTaskCatalog(catalog, { seed: 'launcher-seed' })
  const driver = { metadata: { apiVersion: 1, id: 'fixture', kind: 'model', tools: 'declarative',
    implementation: { name: 'fixture', version: '1' } } } as const
  const scripted = new ScriptedTaskEvaluator({ label: 'keyless-process', respond: () => ({ text: '{"status":"ok"}' }) })
  const evaluator: TaskEvaluatorPort<ModelDriverPort, EvaluationRequestPort> = {
    fingerprint: () => scripted.fingerprint(),
    async evaluate(definition, model, request, authority) {
      beforeDispatch()
      return { ...await scripted.evaluate(definition, model, request, authority), policyAudit: { state: 'complete', violations: 0 } }
    },
  }
  return {
    catalog, split, driver, evaluator,
    planDigest: campaignPlanDigest(catalog.hash, split.splitsHash, 1, KEYLESS_SHADOW_REQUEST),
    identity: { image: 'sha256:' + 'a'.repeat(64), entry: '/opt/alaira/dsh/bin.mjs',
      patches: ['/opt/alaira/dsh/fixture.patch.yml', '/opt/alaira/dsh/audit.patch.yml'],
      policyDigest: 'b'.repeat(64), evaluatorDigest: scripted.fingerprint() },
  }
}
