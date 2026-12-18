// Test-only app entry. The owning test supplies an isolated cwd and Harness homes.
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { boot } from '@deepseek-ai/dsh-app-boot'
import { initFixtureGitRepo } from '@deepseek-ai/dsh-alaira-proposer'
import { ActiveHarnessPointer, ModelHarnessProfileStore, identityKey, pointerPath } from '@deepseek-ai/dsh-alaira-userland'
import { ExperimentLedger } from '@deepseek-ai/dsh-alaira-experiment-ledger'
import { rollbackAfterGateRegression } from '@deepseek-ai/dsh-alaira-gate'
import { DatabaseSync } from 'node:sqlite'

const configPath = process.argv[2]
if (!configPath) throw new Error('Loader campaign fixture requires its cordis.yml')
const root = process.cwd()
// Reservation is committed by the real runner before the fixture model can be dispatched.
if (process.env.ALAIRA_TEST_CRASH === 'after-sealed-reservation') {
  const exec = DatabaseSync.prototype.exec
  DatabaseSync.prototype.exec = function (sql) {
    const result = exec.call(this, sql)
    if (sql === 'COMMIT') {
      const tables = this.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='reservations'").get()
      if (tables && this.prepare('SELECT count(*) AS total FROM reservations').get().total > 0) process.exit(86)
    }
    return result
  }
}
if (!process.env.ALAIRA_TEST_RESTART) {
await initFixtureGitRepo(root, {
  'userland/prompts/base.txt': 'AUTHORING_BASE\n',
  'kernel/immutable.txt': 'KERNEL_UNCHANGED\n',
})
await mkdir(join(root, 'catalog'))
for (let index = 0; index < 6; index++) {
  await writeFile(join(root, 'catalog', `${index}.task.json`), JSON.stringify({
    suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: `loader-task-${index}`, version: '1.0.0', title: 'Return OK',
    modality: 'text', input: { fixtures: {}, instructions: `For loader-task-${index}, respond with OK.` },
    verifier: { kind: 'exact-text', expected: 'OK', normalize: 'none' },
  }))
}
}
if (process.env.ALAIRA_TEST_TAMPER_KERNEL) {
  await writeFile(join(root, 'kernel/immutable.txt'), 'KERNEL_TAMPERED\n')
}
// Native fault injection after the real candidate INSERT, while the owner's transaction is still open.
if (process.env.ALAIRA_TEST_CRASH === 'between-accept-mark') {
  const prepare = DatabaseSync.prototype.prepare
  DatabaseSync.prototype.prepare = function (sql) {
    const statement = prepare.call(this, sql)
    if (sql.includes('INSERT INTO experiment_records')) {
      const run = statement.run.bind(statement)
      statement.run = (...args) => {
        const result = run(...args)
        const record = typeof args[1] === 'string' ? JSON.parse(args[1]) : undefined
        if (record?.payload.kind === 'candidate' && record.payload.entry.decision === 'accept') process.exit(86)
        return result
      }
    }
    return statement
  }
}
const ctx = await boot('alaira-self-improving-test', configPath)
// Other native fault windows surround the real pointer write after the ledger transaction committed.
if (process.env.ALAIRA_TEST_CRASH) {
  const activate = ActiveHarnessPointer.prototype.activate
  ActiveHarnessPointer.prototype.activate = async function (profileDigest, markDigest) {
    if (markDigest && process.env.ALAIRA_TEST_CRASH === 'before-pointer') process.exit(86)
    const result = await activate.call(this, profileDigest, markDigest)
    if (markDigest && process.env.ALAIRA_TEST_CRASH === 'after-pointer') process.exit(86)
    return result
  }
  const restore = ActiveHarnessPointer.prototype.restore
  ActiveHarnessPointer.prototype.restore = async function (profileDigest, markDigest) {
    if (process.env.ALAIRA_TEST_CRASH === 'before-rollback-pointer') process.exit(86)
    const result = await restore.call(this, profileDigest, markDigest)
    if (process.env.ALAIRA_TEST_CRASH === 'after-rollback-pointer') process.exit(86)
    return result
  }
}
try {
  const service = ctx.get('alairaSelfImproving')
  if (!service) throw new Error('Loader did not publish alairaSelfImproving')
  let result
  if (process.env.ALAIRA_TEST_PRODUCT_API) {
    // Exercise the registered product routes against the Loader service. The transport
    // is in-process; authentication and route dispatch still run through the plugin.
    const { apply } = await import('../../../../../alaira/self-improving-lineage/lib/index.js')
    const routes = new Map()
    apply({
      alairaSelfImproving: service,
      // Admits only the fixture bearer, as the host connection admits only authenticated requests.
      connection: { admit: req => req.headers.authorization === 'Bearer fixture-local'
        ? { peer: { principal: { kind: 'owner' } } } : { rejection: 401 } },
      webServer: { register: route => { routes.set(route.path, route.handler); return () => {} } },
      effect: fn => fn(),
    })
    const call = async (path, method, authorized = true) => {
      let body = ''
      const headers = {}
      const response = { statusCode: 200, setHeader: (key, value) => { headers[key] = value }, end: value => { body = value } }
      await routes.get(path)({ method, headers: authorized ? { authorization: 'Bearer fixture-local' } : {}, async *[Symbol.asyncIterator]() {} }, response)
      return { status: response.statusCode, headers, body }
    }
    const base = '/api/alaira/self-improving'
    const denied = await call(`${base}/campaign/start`, 'POST', false)
    const before = await call(`${base}/campaign/status`, 'GET')
    const start = await call(`${base}/${process.env.ALAIRA_TEST_MODE === 'baseline' ? 'baseline' : 'campaign'}/start`, 'POST')
    const after = await call(`${base}/campaign/status`, 'GET')
    const panel = await call(`${base}/lineage/panel`, 'GET')
    const exported = await call(`${base}/lineage/export`, 'GET')
    result = { denied, before, start, after, panel, exported }
  } else result = process.env.ALAIRA_TEST_APPLY_SEALED_CHECK
    ? await service.applySealedRegression(process.env.ALAIRA_TEST_APPLY_SEALED_CHECK)
    : process.env.ALAIRA_TEST_SEALED && !process.env.ALAIRA_TEST_FORCE_CAMPAIGN
      ? await service.runSealedCheckpoint(process.env.ALAIRA_TEST_CHECKPOINT_ID || 'cp-1')
      : await service.start()
  // Explicit host-requested rollback tests persistence mechanics; it is not a sealed-checkpoint result.
  if (process.env.ALAIRA_TEST_REQUEST_ROLLBACK) {
    const store = await ModelHarnessProfileStore.open(join(root, 'profiles'), root)
    const pointer = await ActiveHarnessPointer.open(pointerPath(store.root, identityKey({
      driverId: 'loader-fixture', modelId: 'fixed-model',
    })), store)
    const ledger = await ExperimentLedger.open(join(root, 'ledger.sqlite'), 256)
    try {
      const accepted = ledger.read().find(row => row.payload.kind === 'candidate' && row.payload.entry.decision === 'accept')
      if (!accepted) throw new Error('Missing accepted fixture evaluation')
      await rollbackAfterGateRegression(ledger, pointer, {
        ...accepted.payload.entry, reasonCodes: ['test-requested-rollback'], sealedPartitionConsumed: false,
      }, store)
    } finally { ledger.close() }
  }
  process.stdout.write(JSON.stringify(result) + '\n')
} finally {
  await ctx.fiber.dispose()
}
