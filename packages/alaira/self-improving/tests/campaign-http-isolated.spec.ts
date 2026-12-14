/** Isolated-home HTTP for lineage/campaign routes. No G4 campaign. Never uses `.dsh-home`. */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import Include from '@deepseek-ai/cordis-plugin-include'
import WebServer from '@deepseek-ai/dsh-host-webserver'
import {
  CampaignAlreadyRunningError,
  CampaignModeDeniedError,
  SelfImprovingDisabledError,
} from '../src/index.ts'
import * as Lineage from '../../self-improving-lineage/src/index.ts'

const trust: { rejection: 401 | 403 | undefined } = { rejection: undefined }
let home: string | undefined
let context: Context | undefined

afterEach(async () => {
  await context?.fiber.dispose()
  context = undefined
  if (home) await rm(home, { recursive: true, force: true })
  home = undefined
  trust.rejection = undefined
})

async function boot(service: object, principal = 'owner'): Promise<string> {
  home = await mkdtemp(join(tmpdir(), 'alaira-campaign-ui-http-'))
  const configPath = join(home, 'cordis.yml')
  await writeFile(configPath, [
    "- name: '@deepseek-ai/dsh-host-webserver'",
    '  config:',
    "    host: '127.0.0.1'",
    '    port: 0',
    "- name: '@deepseek-ai/dsh-alaira-self-improving-lineage'",
    '',
  ].join('\n'))
  context = new Context()
  context.baseUrl = pathToFileURL(home).href + '/'
  context.provide('connection', { admit: () => trust.rejection ? { rejection: trust.rejection } : { peer: { principal: { kind: principal } } } } as never)
  context.on('webserver/authorize', () => trust.rejection
    ? { kind: 'deny', status: trust.rejection }
    : { kind: 'allow', peer: { principal: { kind: principal }, signal: new AbortController().signal } as never })
  context.provide('alairaSelfImproving', service as never)
  await context.plugin(Loader)
  context.loader.builtins.include = Include
  const modules = new Map<string, unknown>([
    ['@deepseek-ai/dsh-host-webserver', WebServer],
    ['@deepseek-ai/dsh-alaira-self-improving-lineage', Lineage],
  ])
  context.loader.internal = {
    version: 'v2',
    async import(specifier: string) {
      if (!modules.has(specifier)) throw new Error(`unexpected Loader import: ${specifier}`)
      return modules.get(specifier)
    },
  } as unknown as NonNullable<typeof context.loader.internal>
  await context.loader.create({
    name: 'cordis:include',
    config: { path: pathToFileURL(configPath).href },
  })
  await context.loader.await()
  return `http://127.0.0.1:${String(context.webServer.port)}`
}

/** The Web server refuses before the plugin runs, with a plain-text body. */
async function statusOf(url: string, init?: RequestInit) {
  return (await fetch(url, init)).status
}

async function json(url: string, init?: RequestInit) {
  const response = await fetch(url, init)
  return { status: response.status, body: await response.json() as unknown }
}

it('refuses unauthenticated campaign and lineage HTTP', async () => {
  trust.rejection = 401
  const base = await boot({
    readCampaignStatus: async () => ({ enabled: true, executionMode: 'campaign', campaignId: 'x', running: false }),
    startCampaignFromUi: async () => ({ campaignId: 'x', roundsCompleted: 0, stopReason: 'none' }),
    readLineagePanel: async () => ({ rounds: [], activeProfile: null, marks: [] }),
    exportLineageJsonl: async () => ({ jsonl: '', records: 0, sha256: '0'.repeat(64) }),
  })
  expect(await statusOf(`${base}/api/alaira/self-improving/campaign/status`)).toBe(401)
  expect(await statusOf(`${base}/api/alaira/self-improving/campaign/start`, { method: 'POST' })).toBe(401)
  expect(await statusOf(`${base}/api/alaira/self-improving/lineage/panel`)).toBe(401)
})

it('returns 404 when the self-improving flag is off', async () => {
  const disabled = { enabled: false, error: 'self-improving-disabled' }
  const base = await boot({
    readCampaignStatus: async () => { throw new SelfImprovingDisabledError() },
    startCampaignFromUi: async () => { throw new SelfImprovingDisabledError() },
    readLineagePanel: async () => { throw new SelfImprovingDisabledError() },
    exportLineageJsonl: async () => { throw new SelfImprovingDisabledError() },
  })
  expect(await json(`${base}/api/alaira/self-improving/campaign/status`)).toEqual({ status: 404, body: disabled })
  expect(await json(`${base}/api/alaira/self-improving/campaign/start`, { method: 'POST' })).toEqual({
    status: 404, body: disabled,
  })
  expect(await json(`${base}/api/alaira/self-improving/lineage/panel`)).toEqual({ status: 404, body: disabled })
})

it('serves status and a stub start without a G4 protocol campaign', async () => {
  const base = await boot({
    readCampaignStatus: async () => ({
      enabled: true as const, executionMode: 'campaign' as const, campaignId: 'ui-camp', running: false,
    }),
    startCampaignFromUi: async () => ({ campaignId: 'ui-camp', roundsCompleted: 1, stopReason: 'tau_par' }),
    readLineagePanel: async () => ({
      rounds: [{ roundId: 'r1', roundNumber: 1, decision: 'keep', candidateId: 'c1', diffDigest: 'ab'.repeat(32), reasonCodes: ['GATE_OK'] }],
      activeProfile: { profileDigest: 'ab'.repeat(32) },
      marks: [],
    }),
    exportLineageJsonl: async () => ({
      jsonl: `${JSON.stringify({ kind: 'candidate', decision: 'keep', reasonCodes: ['GATE_OK'] })}\n`,
      records: 1,
      sha256: 'a'.repeat(64),
    }),
  })
  expect(await json(`${base}/api/alaira/self-improving/campaign/status`)).toEqual({
    status: 200,
    body: { enabled: true, executionMode: 'campaign', campaignId: 'ui-camp', running: false },
  })
  const started = await json(`${base}/api/alaira/self-improving/campaign/start`, { method: 'POST' })
  expect(started).toEqual({
    status: 200,
    body: { campaignId: 'ui-camp', roundsCompleted: 1, stopReason: 'tau_par' },
  })
  expect(JSON.stringify(started.body)).not.toContain('heldOut')
  expect((await json(`${base}/api/alaira/self-improving/lineage/panel`)).status).toBe(200)
})

it('returns 409 for sealed hosts and overlapping starts', async () => {
  const base = await boot({
    readCampaignStatus: async () => ({
      enabled: true as const, executionMode: 'sealed' as const, campaignId: 'sealed', running: true,
    }),
    startCampaignFromUi: async () => { throw new CampaignModeDeniedError() },
  })
  expect((await json(`${base}/api/alaira/self-improving/campaign/status`)).body).toMatchObject({
    executionMode: 'sealed', running: true,
  })
  expect(await json(`${base}/api/alaira/self-improving/campaign/start`, { method: 'POST' })).toEqual({
    status: 409, body: { error: 'campaign-mode-required' },
  })
})

it('returns 409 when a campaign is already running', async () => {
  const base = await boot({
    startCampaignFromUi: async () => { throw new CampaignAlreadyRunningError() },
  })
  expect(await json(`${base}/api/alaira/self-improving/campaign/start`, { method: 'POST' })).toEqual({
    status: 409, body: { error: 'campaign-already-running' },
  })
})

it.each(['baseline', 'campaign'])('validates %s session input before starting work', async (route) => {
  const calls: string[] = []
  const base = await boot({
    startBaselineFromUi: async (id: string) => calls.push(`baseline/${id}`),
    startCampaignFromUi: async (id: string) => calls.push(`campaign/${id}`),
  })
  const url = `${base}/api/alaira/self-improving/${route}/start`
  const wrongMethod = await fetch(url)
  expect(wrongMethod.status).toBe(405)
  expect(wrongMethod.headers.get('allow')).toBe('POST')
  const post = (body: string) => statusOf(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  for (const body of ['null', '[]', '{"extra":1}', '{"sessionId":1}', '{"sessionId":"../other"}', ' '.repeat(1024) + '{}']) {
    expect(await post(body)).toBe(400)
  }
  expect(calls).toEqual([])
  expect(await post('{"sessionId":"test_1-A"}')).toBe(200)
  expect(calls).toEqual([`${route}/test_1-A`])
})

it('requires local ownership before starting a baseline', async () => {
  let calls = 0
  const base = await boot({ startBaselineFromUi: async () => calls++ }, 'guest')
  expect(await statusOf(`${base}/api/alaira/self-improving/baseline/start`, { method: 'POST' })).toBe(403)
  expect(calls).toBe(0)
})
