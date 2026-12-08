/**
 * Local, development-only, trusted A/B scout. This is not a campaign or promotion.
 * No model receives the comparison plan, verifier assertions, or other task results.
 */
import { appendFileSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { execFileSync } from 'node:child_process'
import { DshSdkTaskEvaluator } from '../alaira-core/src/hosts/dsh-sdk/index.ts'
import { profilePatchText, profilePersonaSuffix } from '../alaira-core/src/hosts/dsh-sdk/profile-patch.ts'
import { parseTaskManifest } from '../alaira-core/src/tasks/manifest.ts'
import { isCostBearingError } from '../alaira-core/src/tasks/ports.ts'
import { applyRecipe } from './recipes/apply.mjs'
import { nominateFromDevelopment } from './recipes/efficiency-proposer.mjs'
import { selectRetainedArm } from './recipes/read-arm-resume.mjs'
import { reverseResumePlan, readBatchResumePlan } from './recipes/reverse-read-resume.mjs'
import { proposeBoundedReadBatch } from './recipes/propose-read-batch.mjs'

const root = resolve(process.env.ALAIRA_ROOT ?? process.cwd())
const routes = {
  tinsel: { model: 'stealth/tinsel-alpha', contextWindow: 1048576 },
  nemotron: { model: 'nvidia/nemotron-3.5-lightning:free', contextWindow: 1048576 },
} as const
// First recorded hard held-in task in each family, in lexical order.
const ids = ['ah-chain-01-canary', 'ah-count-02-flush', 'ah-sum-01-dispatch', 'ah-time-01-backup']
const lockedTaskHashes: Record<string,string> = {
  'ah-chain-01-canary': '1d49c61cab6de29be4cf03dbab20584968e7917a90347cb3c5bfb03847532ae7',
  'ah-count-02-flush': 'f835e7ede27211b4e40348c27684938ce1c9709e2856b5d14c1028d94a68a2d2',
  'ah-sum-01-dispatch': '3e508cb92f2100cd486c4ec79b1b13c698df75e8c94f6698368229f29be7eb8b',
  'ah-time-01-backup': 'a5323b82eef6843da583e395a921ed7bee27ca88a2f2e8505e5f5bab31258aab',
}
const taskRoot = join(root, 'alaira-core/catalogs/agent-v1-hard')
const tasks = ids.map(id => {
  const path = join(taskRoot, id + '.task.json')
  const task = parseTaskManifest(JSON.parse(readFileSync(path, 'utf8')), path)
  if (task.manifest.id !== id || task.manifestHash !== lockedTaskHashes[id] || task.manifest.modality !== 'text' || task.unsupportedReason !== null) throw Error('Unexpected task definition')
  return task
})
const original = profilePersonaSuffix(join(root, 'alaira/campanas/dsh-api-v1/base'), [{ path: 'userland/prompts/base.txt' }])
const recipe = JSON.parse(readFileSync(join(root, 'alaira/recipes/tinsel/recipe.yaml'), 'utf8'))
const historical = JSON.parse(readFileSync(join(root, 'alaira/recipes/tinsel/profile.json'), 'utf8'))
// Construct one frozen treatment from Tinsel development evidence. A Nemotron scout
// measures that fixed treatment only; trait-gated transfer requires its own profile.
const treatment = applyRecipe(recipe, historical, { experimental: true }).promptSuffix
if (!treatment) throw Error('The experimental recipe did not activate')
const [routeName, runId, modeArg] = process.argv.slice(2)
const mode = modeArg ?? 'prompt'
if (mode !== 'prompt' && mode !== 'lean' && mode !== 'repeat' && mode !== 'enumeration' && mode !== 'read-label' && mode !== 'read-batch') throw Error('Unrecognized experimental surface')
const learned = (mode === 'enumeration' || mode === 'read-label' || mode === 'read-batch') ? nominateFromDevelopment(
  readFileSync(join(root, '.runtime/campaigns/scout-tinsel-cleanlean1/receipts.jsonl'), 'utf8')
    .trim().split(/\r?\n/).map(line => JSON.parse(line)),
) : null
if ((mode === 'enumeration' || mode === 'read-label' || mode === 'read-batch') && !learned) throw Error('No usable completed development-only signal')
const transfer = process.env.ALAIRA_SCOUT_TRANSFER_READ === '1'
if ((mode === 'enumeration' || mode === 'read-label' || mode === 'read-batch') && routeName !== '--dry' && routeName !== 'tinsel' &&
    !(mode === 'read-label' && routeName === 'nemotron' && transfer)) throw Error('Enumeration was proposed for Tinsel only')
const frozen = learned ? original + '\n\n' + learned.promptSuffix : original
const readBatch = mode === 'read-batch' ? proposeBoundedReadBatch(JSON.parse(readFileSync(
  join(root,'alaira/recipes/tinsel/paced-process-profile.json'),'utf8'))) : null
if (mode === 'read-batch' && (!readBatch || !['tinsel','--dry'].includes(routeName) ||
    process.env.ALAIRA_SCOUT_GAP_MS !== '8000')) throw Error('Bounded READ batch is a paced Tinsel-only hypothesis')
const suffixes = { base: mode === 'read-label' || mode === 'read-batch' ? frozen : original,
  target: mode === 'prompt' ? original + '\n\n' + treatment : readBatch ? frozen + '\n\n' + readBatch.promptSuffix : frozen } as const
const readScope = process.env.ALAIRA_SCOUT_READ_SCOPE
const individual = new Map([['backup','ah-time-01-backup'],['canary','ah-chain-01-canary'],['count','ah-count-02-flush'],['dispatch','ah-sum-01-dispatch']])
if (readScope !== undefined && (mode !== 'read-label' ||
    (readScope !== 'remaining' && !individual.has(readScope)))) throw Error('Invalid READ diagnostic scope')
const reverseRead = process.env.ALAIRA_SCOUT_REVERSE_READ === '1'
if (reverseRead && (mode !== 'read-label' || readScope !== undefined || transfer ||
    !['tinsel','--dry'].includes(routeName) || process.env.ALAIRA_SCOUT_WIRE !== undefined ||
    process.env.ALAIRA_SCOUT_RESUME_FROM !== undefined || process.env.ALAIRA_SCOUT_GAP_MS !== '8000')) {
  throw Error('Reverse-order replication requires the four Tinsel development tasks and the original 8s pacing')
}
const chosen = reverseRead ? tasks : mode === 'read-label' ? tasks.filter(task=>readScope === 'remaining'
  ? task.manifest.id !== 'ah-time-01-backup'
  : task.manifest.id === (individual.get(readScope ?? '') ?? 'ah-time-01-backup')) : tasks
const labelPlugin = join(root, 'alaira/recipes/scout-read-path-label.mjs')
const pacePlugin = join(root, 'alaira/recipes/scout-provider-pace.mjs')
const gapMs = Number(process.env.ALAIRA_SCOUT_GAP_MS ?? 0)
if (!Number.isSafeInteger(gapMs) || (gapMs !== 0 && (gapMs < 250 || gapMs > 30000))) throw Error('Invalid request gap')
if (gapMs > 0 && gapMs < 6000 && !['1','2','rate'].includes(process.env.ALAIRA_SCOUT_WIRE ?? '')) throw Error('Provider gap is too short')
if (transfer) {
  if (mode !== 'read-label' || !['nemotron','--dry'].includes(routeName) ||
      readScope !== 'canary' || gapMs !== 8000 || process.env.ALAIRA_SCOUT_WIRE!==undefined) throw Error('Transfer outside the single approved diagnostic')
  const prior = JSON.parse(execFileSync(process.execPath,['alaira/recipes/verify-evidence.mjs'],{cwd:root,encoding:'utf8',windowsHide:true}))
  if (prior.readPathPacedFull?.observedPairs !== 4 ||
      prior.readPathPacedFull.developmentEfficiencyScreen?.status !== 'worth-followup') throw Error('No completed Tinsel evidence qualifying for a diagnostic transfer')
}
const observePlugin = join(root, 'alaira/recipes/scout-observations.mjs')
const leanPlugin = join(root, 'alaira/recipes/scout-read-surface.mjs')
const boundaryPlugin = join(root, 'alaira/recipes/scout-context-boundary.mjs')
const patches = Object.fromEntries(Object.entries(suffixes).map(([k,v]) => [k, profilePatchText(v)]))
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
const plan = {
  version: 1, experiment: 'development-only-scout', surface: mode, inputBoundaryDigest: sha(readFileSync(boundaryPlugin, 'utf8')), success: 'existing deterministic verifier',
  policy: 'audited isolated DSH SDK, workspace-only read/glob/grep; stock four shell disables',
  tasks: chosen.map(task => ({ id: task.manifest.id, digest: task.manifestHash })),
  arms: Object.fromEntries(Object.entries(patches).map(([k,v])=>[k,sha(v)])),
  completionLimitPerGeneration: mode === 'prompt' ? 1024 : 4096, taskDeadlineMs: gapMs ? 240000 : 120000,
  ...(gapMs ? {requestGapMs:gapMs, paceDigest:sha(readFileSync(pacePlugin,'utf8'))} : {}),
  ...(mode !== 'prompt' ? { observerDigest: sha(readFileSync(observePlugin, 'utf8')), surfaceDigest: sha(readFileSync(leanPlugin, 'utf8')) } : {}),
  ...(learned ? { learned } : {}),
  ...(readBatch ? {readBatch} : {}),
  ...(transfer ? {transferDiagnostic:'first-locked-development-task; no promotion'} : {}),
  ...(mode === 'read-label' ? { readLabelDigest: sha(readFileSync(labelPlugin,'utf8')) } : {}),
  ...(reverseRead ? { replication: 'reverse-order-all-four', order: ['target','base'] } : {}),
  limitation: 'Same output cap per generation is not a fixed aggregate budget. Exploratory; no gate or promotion.',
}

if (routeName === '--dry') {
  console.log(JSON.stringify(plan, null, 2))
} else {
  if ((routeName !== 'tinsel' && routeName !== 'nemotron') || !runId || !/^[a-z0-9-]{1,50}$/.test(runId)) {
    throw Error('usage: rsi-scout.mts --dry | <tinsel|nemotron> <new-run-id>')
  }
  const wireMode = process.env.ALAIRA_SCOUT_WIRE
  if (wireMode !== undefined && !['1','2','rate'].includes(wireMode)) throw Error('Unrecognized local wire mode')
  const simulatedRateLimit = wireMode === 'rate'
  const wire = wireMode !== undefined
  const copyBack = wireMode === '2'
  if (copyBack && mode !== 'read-label') throw Error('Copy-back fixture requires read-label mode')
  if (!wire && !process.env.OPENROUTER_API_KEY?.trim()) throw Error('Configured OpenRouter key must be present in process environment')
  const route = routes[routeName], runRoot = join(root, '.runtime/campaigns', 'scout-' + runId)
  const resumeId = process.env.ALAIRA_SCOUT_RESUME_FROM
  const batchSource = process.env.ALAIRA_SCOUT_BATCH_RESUME_FROM
  const reverseSource = process.env.ALAIRA_SCOUT_REVERSE_RESUME_FROM
  if(batchSource!==undefined && reverseSource!==undefined) throw Error('Multiple continuation sources')
  const continuedSource = batchSource ?? reverseSource
  let reverseResume: ReturnType<typeof reverseResumePlan> | undefined
  let reverseSourceDigest: string | undefined
  if (continuedSource !== undefined) {
    const inverse = reverseRead && continuedSource === 'tinsel-readlabel-reverse1' && runId === 'tinsel-readlabel-reverse2'
    const batch = mode === 'read-batch' && routeName === 'tinsel' && !wire &&
      continuedSource === 'tinsel-read-batch1' && runId === 'tinsel-read-batch2'
    if (!inverse && !batch) throw Error('Invalid paced continuation identity')
    const source = join(root,'.runtime/campaigns/scout-'+continuedSource+'/receipts.jsonl')
    const raw = readFileSync(source,'utf8')
    const failureMs = Math.ceil(statSync(source).mtimeMs)
    const threshold = process.env.ALAIRA_SCOUT_RETRY_NOT_BEFORE_MS
    reverseResume = (batch ? readBatchResumePlan : reverseResumePlan)(raw.trim().split(/\r?\n/).map(line=>JSON.parse(line)),plan,route,
      {failureMs,nowMs:Date.now(),retryNotBeforeMs:threshold===undefined?failureMs:Number(threshold)})
    if (!reverseResume.ready) throw Error('The inverse-order retry is still in cooldown')
    reverseSourceDigest = sha(raw)
  }
  let resume: ReturnType<typeof selectRetainedArm> | undefined
  let resumeDigest: string | undefined
  if (resumeId !== undefined) {
    if (wire || routeName !== 'tinsel' || !/^tinsel-readlabel-(backup|canary|count|dispatch)paced[0-9]+$/.test(resumeId)
      || resumeId === runId) throw Error('Invalid paced READ continuation source')
    const previous = join(root,'.runtime/campaigns','scout-'+resumeId,'receipts.jsonl')
    if (Date.now()-statSync(previous).mtimeMs < 900000) throw Error('Wait 15 minutes from the recorded rate limit')
    const raw = readFileSync(previous,'utf8')
    resume = selectRetainedArm(raw.trim().split(/\r?\n/).map(line=>JSON.parse(line)),plan,route)
    resumeDigest = sha(raw)
  }
  mkdirSync(runRoot)
  let requests = 0, ambientRequests = 0, wireStarted = 0
  const shape: Array<Record<string, number>> = []
  const relativeReadLabels: boolean[] = []
  const batchHintsOnWire: boolean[] = []
  const arrivalTimes: number[] = []
  const wireViolations: (number|undefined)[] = []
  let failureCode: string | null = null
  const mock = wire ? createServer(async (req, res) => {
    requests++
    arrivalTimes.push(performance.now())
    const chunks: Buffer[] = []
    for await (const chunk of req) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks).toString('utf8')
    if (/workspace instructions|available_skills|Repository agent instructions|alaira\/AGENTS\.md/i.test(body)) ambientRequests++
    if (ambientRequests > 0) { res.writeHead(422); return res.end('{}') }
    let payload
    try { payload = JSON.parse(body) } catch { res.writeHead(400); return res.end('{}') }
    const tools = Array.isArray(payload.tools) ? payload.tools : []
    const messages = Array.isArray(payload.messages) ? payload.messages : []
    if (readBatch) batchHintsOnWire.push(JSON.stringify(messages).includes(readBatch.promptSuffix))
    shape.push({ wallUntilRequestMs: Math.round(performance.now() - wireStarted), toolSchemas: tools.length, toolSchemaBytes: Buffer.byteLength(JSON.stringify(tools)),
      systemMessageBytes: Buffer.byteLength(JSON.stringify(messages.filter((item: {role?:string}) => item.role === 'system'))),
      otherMessageBytes: Buffer.byteLength(JSON.stringify(messages.filter((item: {role?:string}) => item.role !== 'system'))) })
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions' || req.headers.authorization !== 'Bearer local-scout-fixture') {
      res.writeHead(403); return res.end('{}')
    }
    if (simulatedRateLimit) {
      res.writeHead(429, { 'Content-Type':'application/json' })
      return res.end(JSON.stringify({error:{message:'local rate limit fixture',code:'rate_limit_exceeded'}}))
    }
    res.writeHead(200, { 'Content-Type':'text/event-stream' })
    const base = { id:'scout-local-fixture', object:'chat.completion.chunk', created:1, model:route.model }
    const row = (x: unknown) => res.write('data: ' + JSON.stringify(x) + '\n\n')
    if (mode === 'read-label') {
      const earlier = messages.filter((item: {role?:string})=>item.role === 'tool')
      const prior = earlier[0]
      if (!prior) {
        const file = Object.keys(chosen[0].manifest.input.fixtures)[0]
        row({...base,choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'call_probe_read',
          type:'function',function:{name:'read',arguments:JSON.stringify({file_path:file})}}]},finish_reason:null}]})
        row({...base,choices:[{index:0,delta:{},finish_reason:'tool_calls'}],
          usage:{prompt_tokens:12,completion_tokens:3,total_tokens:15}})
        return res.end('data: [DONE]\n\n')
      }
      const visible = typeof prior.content === 'string' ? prior.content : JSON.stringify(prior.content)
      const label = /<path>([^<]+)<\/path>/.exec(visible)?.[1]
      if (!label) { res.writeHead(422); return res.end('{}') }
      if (earlier.length === 1) relativeReadLabels.push(!/^(?:[A-Za-z]:|[/\\])/.test(label))
      if (copyBack && earlier.length === 1) {
        row({...base,choices:[{index:0,delta:{role:'assistant',tool_calls:[{index:0,id:'call_probe_copyback',
          type:'function',function:{name:'read',arguments:JSON.stringify({file_path:label})}}]},finish_reason:null}]})
        row({...base,choices:[{index:0,delta:{},finish_reason:'tool_calls'}],
          usage:{prompt_tokens:12,completion_tokens:3,total_tokens:15}})
        return res.end('data: [DONE]\n\n')
      }
    }
    row({ ...base, choices:[{ index:0, delta:{ role:'assistant', content:'{}' }, finish_reason:null }] })
    row({ ...base, choices:[{ index:0, delta:{}, finish_reason:'stop' }],
      usage:{ prompt_tokens:12, completion_tokens:1, total_tokens:13 } })
    res.end('data: [DONE]\n\n')
  }) : undefined
  if (mock) await new Promise<void>((resolve, reject) => { mock.once('error', reject); mock.listen(0,'127.0.0.1',resolve) })
  mock?.unref()
  const listener = mock?.address()
  const endpoint = wire && listener && typeof listener !== 'string' ? 'http://127.0.0.1:' + listener.port + '/v1' : 'https://openrouter.ai/api/v1'
  if (wire && !endpoint.startsWith('http://127.0.0.1:')) throw Error('Mock route must be loopback')
  const providerPatch = join(runRoot, 'route.yml')
  writeFileSync(providerPatch, [
    '- id: llm-pi-ai', '  config:', '    providers:', '      openrouter:', '        api: openai-completions',
    '        baseURL: ' + JSON.stringify(endpoint), '        apiKeyEnv: OPENROUTER_API_KEY',
    '        retryPolicy:', '          mode: normal', '          maxRetries: 0',
    '        models:', '          - id: ' + JSON.stringify(route.model),
    '            contextWindow: ' + route.contextWindow,
    '- id: session-telemetry-otel', '  disabled: true', '- id: otel', '  disabled: true', '',
  ].join('\n'), { flag: 'wx' })
  const env: Record<string, string> = {
    DSH_TELEMETRY_DISABLED: '1', DSH_TELEMETRY_MODE: 'DISABLED',
    TSX_TSCONFIG_PATH: join(root, 'apps/cli/tsconfig.json'),
  }
  for (const key of ['PATH','Path','SystemRoot','TEMP','TMP','USERPROFILE','APPDATA','LOCALAPPDATA','OPENROUTER_API_KEY']) {
    const value = key === 'OPENROUTER_API_KEY' && wire ? 'local-scout-fixture' : process.env[key]
    if (value) env[key] = value
  }
  const boundaryPatch = join(runRoot, 'context-boundary.yml')
  writeFileSync(boundaryPatch, [
    '- id: agent-instructions', '  disabled: true',
    '- id: tool-skill', '  disabled: true',
    '- id: skill-filesystem', '  disabled: true',
    '- insert:', '    - id: alaira-scout-context-boundary',
    '      name: ' + JSON.stringify(boundaryPlugin), '',
  ].join('\n'), { flag: 'wx' })
  const observationLog = join(runRoot, 'observations.jsonl')
  const observationPatch = join(runRoot, 'observations.yml')
  const leanPatch = join(runRoot, 'lean.yml')
  const labelPatch = join(runRoot, 'read-label.yml')
  const pacePatch = join(runRoot, 'pace.yml')
  if (gapMs) writeFileSync(pacePatch,
    '- insert:\n    - id: alaira-scout-provider-pace\n      name: ' + JSON.stringify(pacePlugin)
    + '\n      config:\n        gapMs: ' + gapMs + '\n        statePath: ' + JSON.stringify(wire ? join(runRoot,'pace.state') : join(root,'.runtime/campaigns/tinsel-scout-paced.state')) + '\n', {flag:'wx'})
  if (mode === 'read-label') writeFileSync(labelPatch,
    '- insert:\n    - id: alaira-scout-read-path-label\n      name: ' + JSON.stringify(labelPlugin) + '\n', {flag:'wx'})
  if (mode !== 'prompt') {
    writeFileSync(observationPatch, '- insert:\n    - id: scout-observations\n      name: ' + JSON.stringify(observePlugin)
      + '\n      config:\n        outputFile: ' + JSON.stringify(observationLog) + '\n', { flag: 'wx' })
    writeFileSync(leanPatch, '- insert:\n    - id: scout-read-surface\n      name: ' + JSON.stringify(leanPlugin)
      + '\n      inject: [tools]\n', { flag: 'wx' })
  }
  const loadObservations = () => {
    try { return readFileSync(observationLog, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) }
    catch { return [] }
  }
  const evaluatorFor = (arm: string) => new DshSdkTaskEvaluator({
    launch: { nodePath: process.execPath,
      nodeArgs: ['--import', pathToFileURL(join(root, 'node_modules/tsx/dist/esm/index.mjs')).href],
      dshBin: join(root, 'apps/cli/src/bin.ts'),
      patches: [join(root, 'apps/cli/src/sdk-source.cordis.patch.yml'), providerPatch,
        join(root, 'alaira-core/hosts-patches/evaluation-no-shell.cordis.patch.yml'), boundaryPatch, ...(gapMs ? [pacePatch] : []),
        ...(mode !== 'prompt' ? [observationPatch, ...(mode === 'lean' && arm === 'target' ? [leanPatch] : []), ...(mode === 'read-label' && arm === 'target' ? [labelPatch] : [])] : [])],
      env },
    workRoot: join(runRoot, 'work'),
    timeouts: { initializeMs: 60000, requestMs: 90000 },
    turnTimeoutMs: plan.taskDeadlineMs,
    isolatedAudit: { auditModule: join(root, 'packages/alaira/audit/src/index.ts'),
      policyModule: join(root, 'packages/alaira/tool-policy/src/index.ts'),
      lockedBridge: join(root, 'alaira-core/hosts-patches/sdk-workspace-evaluation-policy.mjs'),
      sdkServer: join(root, 'packages/sdk/server/src/index.ts'), revision: 'rsi-auditado-v1',
      maxRecords: 10000, classes: { read: 'read-only', glob: 'read-only', grep: 'read-only' },
    },
  })
  const record = (row: unknown) => {
    const line = JSON.stringify(row) + '\n'
    appendFileSync(join(runRoot, 'receipts.jsonl'), line)
    process.stdout.write(line)
  }
  const provider = 'openrouter'
  const driver = { metadata: { apiVersion: 1, id: provider, kind: provider, tools: 'native',
    implementation: { name: 'dsh-sdk', version: '1' } } }
  const evaluators = { base: evaluatorFor('base'), target: evaluatorFor('target') }
  record({ ...plan, experiment: wire ? 'local-wire-fixture' : plan.experiment, route, ...(resume ? {resumedFrom:resumeId, sourceReceiptDigest:resumeDigest, retainedArm:resume.receipt.arm} : {}), ...(reverseResume ? {resumedFrom:continuedSource, sourceReceiptDigest:reverseSourceDigest, retainedPrefix:reverseResume.retained.length} : {}), evaluators: Object.fromEntries(Object.entries(evaluators).map(([arm, target]) => [arm, target.fingerprint()])) })
  if (resume) record({...resume.receipt,reusedFrom:resumeId})
  for (const row of reverseResume?.retained ?? []) record({...row,reusedFrom:continuedSource})
  outer: for (const [index, task] of (wire ? chosen.slice(0,1) : chosen).entries()) {
    const order = resume ? [resume.pending] : mode === 'repeat' ? ['base'] : reverseRead ? ['target','base'] : index % 2 === 0 ? ['base', 'target'] : ['target', 'base']
    for (const arm of order) {
      if (reverseResume && !reverseResume.pending.some(item=>item.task===task.manifest.id&&item.arm===arm)) continue
      const started = performance.now(), signal = AbortSignal.timeout(plan.taskDeadlineMs)
      if (wire) wireStarted = started
      const prior = mode !== 'prompt' ? loadObservations().length : 0
      try {
        const answer = await evaluators[arm as keyof typeof evaluators].evaluate(task, driver, { provider, model: route.model, maxTokens: plan.completionLimitPerGeneration },
          { signal, alive: () => !signal.aborted }, { canonicalProfilePatch: patches[arm] })
        if (wire) wireViolations.push(answer.policyAudit?.violations)
        const observed = mode !== 'prompt' ? loadObservations().slice(prior) : []
        record({ arm, task: task.manifest.id, status: answer.verification.status,
          ...(mode !== 'prompt' ? { toolObservation: observed.length === 1 ? observed[0] : null } : {}),
          usage: answer.usage, cost: answer.cost, policyAudit: answer.policyAudit,
          metering: answer.metering, wallMs: Math.round(performance.now() - started) })
        if (!answer.cost.complete || answer.policyAudit?.state !== 'complete') {
          process.exitCode = 2
          break outer
        }
      } catch (error) {
        // Never emit provider text, task content, arguments, or environment variables.
        const failureObservations = mode !== 'prompt' ? loadObservations().slice(prior) : []
        const providerFailures = failureObservations.length === 1 ? failureObservations[0]?.providerFailures : undefined
        const observedProviderFailure = providerFailures ? Object.keys(providerFailures)[0] : undefined
        if (wire && observedProviderFailure) failureCode = observedProviderFailure
        const bounded = isCostBearingError(error)
        const attempts = bounded ? error.metering?.attempts : undefined
        const cause = bounded && error.cause instanceof Error ? error.cause.message : ''
        const category = observedProviderFailure === 'RATE_LIMIT' ? 'rate-limit' : /Scout refused non-fixture/.test(cause) ? 'context-boundary' : attempts?.at(-1)?.finishReason === 'max-tokens' ? 'generation-limit'
          : signal.aborted || /timed out|timeout/i.test(cause) ? 'timeout'
          : /\b429\b|rate limit/i.test(cause) ? 'rate-limit'
          : /\b401\b|\b403\b/i.test(cause) ? 'route-authorization'
          : /\b404\b/i.test(cause) ? 'route-unavailable' : 'unclassified'
        record({ arm, task: task.manifest.id, status: 'infra', category, ...(providerFailures ? {providerFailures} : {}),
          cost: bounded ? error.cost : null,
          metering: isCostBearingError(error) ? error.metering : undefined,
          wallMs: Math.round(performance.now() - started) })
        process.exitCode = 2
        break outer
      }
    }
  }
  if (wire) {
    const arrivalGapsMs = arrivalTimes.slice(1).map((time,i)=>Math.round(time-arrivalTimes[i]))
    record({ wireRequests: requests, ambientRequests, requestShapes: shape, relativeReadLabels, wireViolations, failureCode, arrivalGapsMs, ...(readBatch ? {batchHintsOnWire}: {}) })
    if (gapMs && arrivalGapsMs.some(ms=>ms<gapMs-25)) process.exitCode = 2
    if (simulatedRateLimit) process.exitCode = requests === 1 && ambientRequests === 0 && failureCode === 'RATE_LIMIT' ? 0 : 2
    else if (requests !== (mode === 'repeat' ? 1 : mode === 'read-label' ? (copyBack ? 6 : 4) : 2) || ambientRequests !== 0 ||
      (mode === 'read-label' && relativeReadLabels.join(',') !== 'false,true') ||
      (copyBack && wireViolations.join(',') !== '1,0') || (readBatch && (batchHintsOnWire.join(',') !== 'false,true' || shape[0]?.toolSchemaBytes !== shape[1]?.toolSchemaBytes || shape[0]?.otherMessageBytes !== shape[1]?.otherMessageBytes))) process.exitCode = 2
    mock?.closeAllConnections()
    mock?.close()
  }
  record({ terminal: process.exitCode ? 'interrupted' : 'complete' })
}
