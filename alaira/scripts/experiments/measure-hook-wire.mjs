import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { performance } from 'node:perf_hooks'
import { summarizeMs } from './measure-hook.mjs'

const matrix = [
  ['read fixture-01\n', 'allow'], ['read fixture-02\n', 'allow'],
  ['write fixture-02\n', 'deny'], ['read unknown\n', 'deny'],
  ['a-b 012\n', 'deny'], ['read FIXTURE-01\n', 'invalid'],
  ['read  fixture-01\n', 'invalid'], ['read fixture-01', 'invalid'],
  ['read fixture-01\r\n', 'invalid'], ['read fixture-01\nmore\n', 'invalid'],
  ['read fixture-01\u0000\n', 'invalid'], ['x'.repeat(80)+' z\n', 'invalid'],
]
const resource = leaf => fileURLToPath(new URL(leaf, import.meta.url))

function run(command, args, input, timeout = 5000) {
  const r = spawnSync(command, args, { input, encoding: 'utf8', timeout, maxBuffer: 16384, windowsHide: true })
  if (r.error || r.status !== 0) {
    const code = r.error?.code ?? (r.signal ? 'SIGNAL' : 'NONZERO_EXIT')
    // Ignore partial stdout and stderr on any process failure.
    throw Object.assign(new Error('Could not execute fixture subprocess: ' + code), { code })
  }
  return r.stdout
}

export function runWireDecision(command, args, input, timeout) {
  const output = run(command, args, input, timeout)
  const verdict = /^(allow|deny|invalid)\r?\n$/.exec(output)
  if (!verdict || verdict[0] !== output) throw new Error('Invalid fixture subprocess output')
  return verdict[1]
}

export function compareProcesses(repetitions = 30) {
  if (!Number.isInteger(repetitions) || repetitions < 5 || repetitions > 500) throw new RangeError('Expected 5 to 500 repetitions')
  const cwd = mkdtempSync(join(tmpdir(), 'alaira-synthetic-hook-'))
  try {
    const bin = join(cwd, process.platform === 'win32' ? 'hook-wire.exe' : 'hook-wire')
    run(process.env.CC || 'cc', ['-O2', '-std=c11', '-Wall', '-Wextra', '-Werror', resource('./hook-wire.c'), '-o', bin], '')
    const hasPython = Boolean(process.env.ALAIRA_PYTHON)
    const py = process.env.ALAIRA_PYTHON || (process.platform === 'win32' ? 'py' : 'python3')
    const pyArgs = !hasPython && process.platform === 'win32' ? ['-3'] : []
    const siblings = [
      { label: 'pythonProcess', execute: input => runWireDecision(py, [...pyArgs, resource('./hook-wire.py')], input), values: [] },
      { label: 'cProcess', execute: input => runWireDecision(bin, [], input), values: [] },
    ]
    for (const [input, expected] of matrix) {
      for (const s of siblings) if (s.execute(input) !== expected) throw new Error('Decision mismatch; refusing comparison')
    }
    for (let i = 0; i < repetitions; i++) {
      const [input, expected] = matrix[i % matrix.length]
      for (const s of i % 2 ? siblings.toReversed() : siblings) {
        const start = performance.now()
        const verdict = s.execute(input)
        s.values.push(performance.now() - start)
        if (verdict !== expected) throw new Error('Decision mismatch during comparison')
      }
    }
    return {
      evidence: 'synthetic-identical-line-protocol-process-per-call',
      hookMeasured: false, compilerTimed: false, platform: process.platform, arch: process.arch,
      parityCases: matrix.length, milliseconds: Object.fromEntries(siblings.map(s => [s.label, summarizeMs(s.values)])),
    }
  } finally { rmSync(cwd, { recursive: true, force: true }) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { console.log(JSON.stringify(compareProcesses(process.argv[2] ? Number(process.argv[2]) : undefined), null, 2)) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
