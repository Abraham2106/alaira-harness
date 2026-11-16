import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const script = resolve('scripts/alaira-native-baseline.mjs')
test('fails before creating a home for absent, non-GGUF and smoke-sized models', async () => {
  const root = await mkdtemp(join(tmpdir(), 'alaira-baseline-test-'))
  try {
    const home = join(root, 'home'), model = join(root, 'model.gguf'), runtime = join(root, 'runtime'), config = join(root, 'config.json')
    await mkdir(runtime); await writeFile(config, '{}')
    const run = () => spawnSync(process.execPath, [script, '--model', model, '--runtime', runtime, '--home', home, '--host-config', config], { encoding:'utf8' })
    let result = run(); assert.notEqual(result.status, 0); assert.match(result.stderr, /Model unavailable/)
    await writeFile(model, 'bad!'); result = run(); assert.notEqual(result.status, 0); assert.match(result.stderr, /not a GGUF/)
    await writeFile(model, 'GGUF'); result = run(); assert.notEqual(result.status, 0); assert.match(result.stderr, /too small/)
    await assert.rejects(stat(home), { code:'ENOENT' })
  } finally { await rm(root, { recursive:true, force:true }) }
})
