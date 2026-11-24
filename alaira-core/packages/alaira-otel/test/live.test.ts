/**
 * ADR-D7 acceptance with a live campaign: the launcher runs a real campaign (test-double evaluator) with the OTel
 * exporter attached, posting OTLP/JSON to a collector listening on loopback. The received trace has the
 * campaign → round → executor hierarchy of docs/04 §4, and the reserved-task canary never reaches it.
 */
import { randomBytes } from 'node:crypto'
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from '../../../test/harness.ts'
import { parseLauncherConfig } from '../../../src/launcher/config.ts'
import { runCampaignFromConfig } from '../../../src/launcher/compose.ts'
import { profileContains, ScriptedTaskEvaluator } from '../../../test/contracts/doubles.ts'
import { OtelEventExporter, type OtlpSpan } from '../src/index.ts'

const fixtures = fileURLToPath(new URL('../../../test/fixtures/launcher/', import.meta.url))

it('a live campaign exports a campaign → round → executor trace to a loopback collector, without reserved content', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'alaira-otel-live-'))
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }))
  const canary = `CANARY-${randomBytes(12).toString('hex')}`
  const catalog = join(dir, 'catalog')
  cpSync(join(fixtures, 'catalog'), catalog, { recursive: true })
  for (const name of readdirSync(catalog)) {
    const path = join(catalog, name)
    const task = JSON.parse(readFileSync(path, 'utf8'))
    task.input.instructions = `${task.input.instructions} ${canary}`
    writeFileSync(path, JSON.stringify(task))
  }

  const bodies: string[] = []
  const server = createServer((request, response) => {
    let body = ''
    request.on('data', chunk => { body += chunk })
    request.on('end', () => { if (request.url === '/v1/traces') bodies.push(body); response.writeHead(200).end('{}') })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  onTestFinished(() => new Promise<void>(resolve => server.close(() => resolve())))
  const { port } = server.address() as AddressInfo

  const config = parseLauncherConfig(JSON.stringify({
    version: 1, campaignId: 'otel-live', enabled: true,
    roots: { evaluator: join(dir, 'evaluator'), proposer: join(dir, 'proposer') },
    host: { kind: 'dsh-sdk', command: join(fixtures, 'scripted-runtime.mjs') },
    model: { provider: 'local', model: 'scripted-model' },
    gpu: { vendor: 'nvidia', allowFallback: false, lockPath: join(dir, 'gpu.lock') },
    loop: { maxRounds: 1, candidateCount: 2, tauPar: 1 }, gate: { rho: 0.1 }, events: { jsonl: true },
    run: { goal: 'make status tasks pass', catalogDirectory: catalog, partitionSeed: 'launcher-seed', repetitions: 1,
      harnessProfile: join(fixtures, 'harness-profile.json'), baseProfileDirectory: join(fixtures, 'base'),
      identity: { driverId: 'scripted-driver', modelId: 'scripted-model' }, markActor: 'alaira-launcher',
      proposer: { kind: 'scripted', patchesFile: join(fixtures, 'patches.json') } },
  }))
  const evaluator = new ScriptedTaskEvaluator({
    label: 'otel-live', respond: (_definition, patches) => ({ text: profileContains(patches, 'answer-ok') ? '{"status":"ok"}' : '{"status":"pending"}' }),
  })
  const output = await runCampaignFromConfig(config, { evaluator, sinks: [new OtelEventExporter({ endpoint: `http://127.0.0.1:${port}` })] })
  expect(output.profileAfter).not.toBe(output.profileBefore)

  expect(bodies.length > 0).toBe(true)
  const spans = bodies.flatMap(body => (JSON.parse(body) as { resourceSpans: { scopeSpans: { spans: OtlpSpan[] }[] }[] })
    .resourceSpans.flatMap(resource => resource.scopeSpans.flatMap(scope => scope.spans)))
  const campaign = spans.filter(span => span.name === 'alaira.campaign')
  const rounds = spans.filter(span => span.name === 'alaira.round')
  const executors = spans.filter(span => span.name === 'invoke_agent executor')
  expect(campaign).toHaveLength(1)
  expect(rounds).toHaveLength(1)
  expect(rounds[0]!.parentSpanId).toBe(campaign[0]!.spanId)
  // Baseline plus two candidates, each a reconstructed executor span under the round.
  expect(executors.length >= 3).toBe(true)
  expect(executors.every(span => span.parentSpanId === rounds[0]!.spanId)).toBe(true)
  const roundEvents = rounds[0]!.events.map(event => event.name)
  expect(roundEvents).toContain('gate.decided')
  expect(roundEvents).toContain('promotion.committed')
  expect(new Set(spans.map(span => span.traceId)).size).toBe(1)
  expect(bodies.join('').includes(canary)).toBe(false)
})
