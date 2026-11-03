/** Real YAML/Loader composition of opt-in test services; no native integration is claimed. */
import { mkdtemp, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Loader, { type ModuleLoaderV2 } from '@deepseek-ai/cordis-plugin-loader'
import DriverRegistry, { type DriverId } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import { brandString } from '@deepseek-ai/dsh-brand'
import { mountRootInclude } from '@deepseek-ai/dsh-app-boot'
import { exerciseModelDriverContract } from '@deepseek-ai/dsh-alaira-kernel-contracts/src/conformance.ts'
import { expect, it, onTestFinished } from 'vitest'
import ScriptedDrivers from '../src/index.ts'

it('loads declarations from cordis.yml, streams an outcome and unloads fixture-owned registrations', async () => {
  const prefix = join(tmpdir(), 'alaira-driver-loader-')
  const root = await mkdtemp(prefix)
  const ctx = new Context()
  onTestFinished(async () => {
    await ctx.fiber.dispose()
    if (!root.startsWith(prefix)) throw new Error('Refusing cleanup outside the owned fixture directory')
    await rm(root, { recursive: true, force: true })
  })
  const path = join(root, 'cordis.yml')
  await writeFile(path, [
    '- id: drivers', '  name: kernel-drivers',
    '- id: synthetic-fixtures', '  name: driver-fixtures', '',
  ].join('\n'))
  ctx.baseUrl = pathToFileURL(root).href + '/'
  await ctx.plugin(Loader)
  const modules = new Map<string, unknown>([['kernel-drivers', DriverRegistry], ['driver-fixtures', ScriptedDrivers]])
  const importer: ModuleLoaderV2 = {
    version: 'v2', loadCache: new Map(),
    import: async (name) => {
      if (!modules.has(name)) throw new Error(`Unexpected fixture module: ${name}`)
      return modules.get(name)
    },
    register(): never { throw new Error('Unexpected module hook') },
    getOrCreateModuleJob(): never { throw new Error('Unexpected module job') },
    resolveSync(): never { throw new Error('Unexpected module resolution') },
    load(): never { throw new Error('Unexpected module load') },
  }
  ctx.loader.internal = importer
  await mountRootInclude(ctx, path)
  await ctx.loader.await()
  const id = brandString<DriverId>('loader-fixture')
  const driver = ctx.scriptedDrivers.model(id, [{ end: 'success', output: [
    { type: 'finish', reason: { kind: 'stop' } },
  ] }])
  expect(ctx.alairaDrivers.list()).toHaveLength(1)
  expect(await exerciseModelDriverContract(ctx.alairaDrivers.model(id), { provider: id, model: 'scripted', messages: [] }))
    .toEqual([{ type: 'finish', reason: { kind: 'stop' } }])
  await ctx.fiber.dispose()
  expect(driver.resources).toMatchObject({ active: 0, listeners: 0, disposals: 1 })
})
