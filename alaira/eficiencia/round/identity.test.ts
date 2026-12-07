import assert from 'node:assert/strict'
import { copyFileSync, mkdirSync, mkdtempDisposableSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { EvaluationEnvironment } from './environment.ts'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const launchInputs = {
  runtime: 'alaira-core/src/hosts/dsh-sdk/runtime.ts',
  transport: 'alaira-core/src/hosts/dsh-sdk/jsonrpc.ts',
  launch: 'alaira/eficiencia/round/dsh-launch.ts',
  profilePatch: 'alaira-core/src/hosts/dsh-sdk/profile-patch.ts',
  isolatedAudit: 'alaira-core/src/hosts/dsh-sdk/isolated-audit.ts',
}

test('evaluation pins depend on the bytes of each DSH launch input', async t => {
  const fixture = mkdtempDisposableSync(join(tmpdir(), 'alaira-round-identity-'))
  t.after(() => fixture.remove())
  const paths = [
    'alaira-core/hosts-patches/sdk-workspace-evaluation-policy-v2.mjs',
    'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml',
    'alaira/eficiencia/host/workspace-presentation.mjs',
    'alaira/eficiencia/host/observer.mjs',
    'alaira-core/src/hosts/dsh-sdk/evaluator.ts',
    'alaira/eficiencia/egress/policy.ts',
    'alaira/eficiencia/egress/provenance.ts',
    'alaira/eficiencia/egress/request.ts',
    'alaira/eficiencia/egress/proxy.ts',
    'alaira/eficiencia/round/preflight.ts',
    'alaira/eficiencia/round/surface.mjs',
    ...Object.values(launchInputs),
  ]
  for (const path of paths) {
    const source = join(root, path)
    assert.ok(statSync(source).isFile(), path)
    const copy = join(fixture.path, path)
    mkdirSync(dirname(copy), { recursive: true })
    copyFileSync(source, copy)
  }

  const initial = EvaluationEnvironment.pins(root)
  assert.deepEqual(EvaluationEnvironment.pins(fixture.path), initial)

  for (const [key, path] of Object.entries(launchInputs)) {
    await t.test(key, subtest => {
      const copy = join(fixture.path, path)
      const original = readFileSync(copy)
      subtest.after(() => writeFileSync(copy, original))
      const changed = Buffer.from(original)
      assert.ok(changed.length > 0, path)
      changed[0] = changed[0]! ^ 1
      writeFileSync(copy, changed)

      const pins = EvaluationEnvironment.pins(fixture.path)
      assert.notEqual(pins[key], initial[key], path)
      assert.deepEqual({ ...pins, [key]: initial[key] }, initial)
    })
  }
})
