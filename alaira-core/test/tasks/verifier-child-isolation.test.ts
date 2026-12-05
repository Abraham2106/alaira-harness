/** Verifier child process boundary; no Docker. */
import { expect, it } from '../harness.ts'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import { evaluateTaskInVerifierChild,buildVerifierChildEnv } from '../../src/tasks/verifier-child-runner.ts'

const fileTask=parseTaskManifest({ suite:'alaira-task-suite',suiteVersion:'1.0.0',id:'file-output',version:'1.0.0',title:'Write output',
  modality:'files',input:{ fixtures:{} },
  verifier:{ kind:'file-set',expected:{ 'result.txt':{ kind:'text',text:'OK' } },allowExtra:false } },'inline-child')

it('verifies measured artifacts only inside a child and fails closed on an empty file map',async()=>{
  // The parent never evaluates in-process: the child runner module does not import the in-process verifier.
  const childRunnerSource=readFileSync(new URL('../../src/tasks/verifier-child-runner.ts',import.meta.url),'utf8')
  expect(childRunnerSource).not.toContain("from './runner.ts'")
  process.env.ALAIRA_EVAL_DOCKER='C:\\fake\\docker.exe'
  process.env.ALAIRA_TEST_API_KEY='must-not-reach-child'
  const childEnv=buildVerifierChildEnv()
  expect(childEnv.ALAIRA_EVAL_DOCKER).toBeUndefined()
  expect(childEnv.ALAIRA_TEST_API_KEY).toBeUndefined()
  const pass=await evaluateTaskInVerifierChild(fileTask,{ files:{ 'result.txt':'OK' } })
  const fail=await evaluateTaskInVerifierChild(fileTask,{ files:{} })
  expect(pass.status).toBe('pass')
  expect(fail.status).toBe('fail')
  delete process.env.ALAIRA_TEST_API_KEY
})

it('rejects a valid-looking result when its child exits unsuccessfully', async () => {
  const result=await evaluateTaskInVerifierChild(fileTask,{ mode:'exit-error' },{
    childModule:fileURLToPath(new URL('./fixtures/verifier-lifecycle.mjs',import.meta.url)),timeoutMs:10_000,
  })
  expect(result.status).toBe('error')
  expect(result.detail).toContain('code 7')
},15_000)

it('does not complete a hung child merely because it sent a result', async () => {
  const result=await evaluateTaskInVerifierChild(fileTask,{ mode:'hang' },{
    childModule:fileURLToPath(new URL('./fixtures/verifier-lifecycle.mjs',import.meta.url)),timeoutMs:3_000,
  })
  expect(result.status).toBe('error')
  expect(result.detail).toContain('timed out')
},15_000)

it('honors cancellation without accepting a late verifier result', async () => {
  const result=await evaluateTaskInVerifierChild(fileTask,{ mode:'hang' },{
    childModule:fileURLToPath(new URL('./fixtures/verifier-lifecycle.mjs',import.meta.url)),
    timeoutMs:10_000,signal:AbortSignal.timeout(500),
  })
  expect(result.status).toBe('error')
  expect(result.detail).toContain('cancelled')
},15_000)

it.each([
  ['at reply', [100, 10_100], 'error'],
  ['at close after an on-time reply', [100, 10_099, 10_100], 'error'],
  ['before both cutoffs', [100, 10_098, 10_099], 'pass'],
] as const)('honors the monotonic cutoff %s before timer delivery', async ([, ticks, status]) => {
  let index = 0
  const result = await evaluateTaskInVerifierChild(fileTask, { mode: 'clean' }, {
    childModule: fileURLToPath(new URL('./fixtures/verifier-lifecycle.mjs', import.meta.url)),
    timeoutMs: 10_000, monotonicNow: () => ticks[Math.min(index++, ticks.length - 1)]!,
  })
  expect(result.status).toBe(status)
  if (status === 'error') expect(result.detail).toContain('timed out')
})

it('does not inherit ambient verifier loader or trace settings', () => {
  expect(buildVerifierChildEnv({ NODE_OPTIONS: 'fixture', NODE_PATH: 'fixture', LD_PRELOAD: 'fixture',
    NODE_COMPILE_CACHE: 'fixture', NODE_V8_COVERAGE: 'fixture', LANG: 'en' })).toEqual({ LANG: 'en' })
})
