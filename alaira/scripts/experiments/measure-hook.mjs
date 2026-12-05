import { performance } from 'node:perf_hooks'
import { spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

const fixtures = Object.freeze([
  '{"operation":"read","record":"fixture-01"}',
  '{"operation":"write","record":"fixture-01"}',
  '{"operation":"read","record":"unknown"}',
  '{"operation":"read","record":1}',
  '{invalid',
])
const expected = ['allow', 'deny', 'deny', 'invalid', 'invalid']

export function decideFixture(text) {
  let value
  try { value = JSON.parse(text) } catch { return 'invalid' }
  if (!value || typeof value.operation !== 'string' || typeof value.record !== 'string' || !value.record) return 'invalid'
  return value.operation === 'read' && ['fixture-01', 'fixture-02'].includes(value.record) ? 'allow' : 'deny'
}

export function summarizeMs(values) {
  if (!values.length || values.some(value => !Number.isFinite(value) || value < 0)) throw new RangeError('Invalid timing samples')
  const sorted = [...values].sort((a, b) => a - b)
  const pr = percentile => sorted[Math.ceil(sorted.length * percentile) - 1]
  return { count: sorted.length, p50: pr(.5), p95: pr(.95) }
}

export function measureFixture(repetitions = 20) {
  if (!Number.isInteger(repetitions) || repetitions < 5 || repetitions > 500) throw new RangeError('Expected 5 to 500 repetitions')
  const configured = process.env.ALAIRA_PYTHON
  const executable = configured || (process.platform === 'win32' ? 'py' : 'python3')
  const prefix = !configured && process.platform === 'win32' ? ['-3'] : []
  const script = fileURLToPath(new URL('./hook-fixture.py', import.meta.url))
  function invokePython(input) {
    const result = spawnSync(executable, [...prefix, script], { input, encoding: 'utf8', timeout: 3000, maxBuffer: 16384, windowsHide: true })
    if (result.error || result.status !== 0) throw new Error('Python fixture failed; no performance claim can be made')
    return result.stdout.trim()
  }
  for (const [i, input] of fixtures.entries()) {
    if (decideFixture(input) !== expected[i] || invokePython(input) !== expected[i]) throw new Error('Fixture parity failed')
  }
  const pythonProcess = [], nodeInProcess = []
  for (let i = 0; i < repetitions; i++) {
    const index = i % fixtures.length
    const input = fixtures[index]
    const run = (fn, bucket) => {
      const begin = performance.now()
      const output = fn(input)
      const elapsed = performance.now() - begin
      if (output !== expected[index]) throw new Error('Fixture parity failed during measurement')
      bucket.push(elapsed)
    }
    if (i % 2 === 0) {
      run(invokePython, pythonProcess); run(decideFixture, nodeInProcess)
    } else {
      run(decideFixture, nodeInProcess); run(invokePython, pythonProcess)
    }
  }
  return {
    evidence: 'synthetic-fixture-only',
    platform: process.platform, arch: process.arch, node: process.versions.node,
    parityCases: fixtures.length, productionHookMeasured: false, realModelRuns: 0,
    milliseconds: { pythonProcess: summarizeMs(pythonProcess), nodeInProcess: summarizeMs(nodeInProcess) },
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(measureFixture(process.argv[2] === undefined ? undefined : Number(process.argv[2])), null, 2)) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
