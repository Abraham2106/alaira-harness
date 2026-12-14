import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { expect, it } from '../harness.ts'
import { aiTrailers, assertNode24, formatReport, percentages, tapCounts } from '../../scripts/rules.mjs'
import { offloadedLayers, rtxDevice } from '../../scripts/local-model.mjs'
import { assertNvidiaDevice } from '../../src/hosts/loopback-eval/device.ts'
import { expandLocalPaths } from '../../src/launcher/config.ts'
import { parseEvalConfig } from '../../src/launcher/eval-config.ts'

const listing = `Available devices:
  Vulkan0: AMD Radeon(TM) Graphics (8042 MiB, 7639 MiB free)
  Vulkan1: NVIDIA GeForce RTX 2050 (3962 MiB, 3367 MiB free)`

it('runs on Node 24 and rejects Node 22', () => {
  assertNode24()
  expect(() => assertNode24('22.14.0')).toThrow('not valid')
})

it('selects only the NVIDIA GPU, with no integrated-GPU fallback', () => {
  expect(rtxDevice(listing)).toBe('Vulkan1')
  expect(assertNvidiaDevice(listing, 'Vulkan1').name).toContain('RTX 2050')
  expect(() => assertNvidiaDevice(listing, 'Vulkan0')).toThrow('GPU_DEVICE')
  expect(() => assertNvidiaDevice(listing, 'Vulkan9')).toThrow('GPU_DEVICE')
  expect(() => rtxDevice(listing.replace('NVIDIA GeForce RTX 2050', 'Other'))).toThrow('refusing')
})

it('requires a device for a managed llama.cpp host', () => {
  let message = ''
  try { parseEvalConfig({ version: 1, host: { kind: 'llama.cpp', command: process.execPath, routes: [] } }) }
  catch (error) { message = String(error) }
  expect(message).toContain('device')
})

it('reads the offloaded layer count from the server log', () => {
  expect(offloadedLayers('load: offloaded 21/43 layers to GPU')).toEqual({ gpu: 21, total: 43 })
  expect(offloadedLayers('no figure')).toBe(undefined)
})

it('rejects AI credit lines in commit messages and keeps human co-authors', () => {
  expect(aiTrailers('fix: x\n\nCo-Authored-By: Claude Sonnet <noreply@anthropic.com>')).toHaveLength(1)
  expect(aiTrailers('fix: x\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)')).toHaveLength(1)
  expect(aiTrailers('fix: x\n\nCo-authored-by: Ana <ana@example.com>')).toHaveLength(0)
  const hook = fileURLToPath(new URL('../../scripts/commit-msg.mjs', import.meta.url))
  expect(spawnSync(process.execPath, [hook, fileURLToPath(import.meta.url)]).status).toBe(1)
})

it('reports every evidence level with its denominator, N3 included when it is zero', () => {
  const report = { node: '24.0.0', git: { branch: 'b', head: 'h', commits: 1, dirty: [] }, problems: [],
    n0: { passed: 2, total: 2 }, n1: { passed: 3, total: 4, failed: 0, skipped: 1 }, n3: { passed: 0, total: 0 } }
  expect(() => formatReport({ ...report, n3: { passed: -1, total: 0 } })).toThrow('integer')
  const text = formatReport(report)
  expect(text).toContain('N1/N2 (mocks, unit and local resources): 3/4')
  expect(text).toContain('N3 (local model / real GPU or authorized API): 0/0')
  expect(percentages(text)).toHaveLength(0)
  expect(() => formatReport({ ...report, n3: undefined as never })).toThrow('passed/total')
  expect(percentages('avance 77 %')).toHaveLength(1)
})

it('takes counts from TAP output and fails when they are missing', () => {
  expect(tapCounts('# tests 4\n# pass 3\n# fail 0\n# skipped 1\n')).toEqual({ total: 4, passed: 3, failed: 0, skipped: 1 })
  expect(() => tapCounts('')).toThrow('counter')
})

it('keeps the R3 cost ceiling formula only in the gate rules', () => {
  const src = fileURLToPath(new URL('../../src', import.meta.url))
  const copies = (readdirSync(src, { recursive: true }) as string[]).filter(path => path.endsWith('.ts'))
    .filter(path => /1\s*\+\s*[\w.]*\brho\b[\w.]*\s*\)\s*\*/.test(readFileSync(join(src, path), 'utf8')))
    .map(path => path.split(sep).join('/'))
  assert.deepEqual(copies, ['gate/rules.ts'])
})

it('fills machine paths from ALAIRA_ROOT and fails when it is unset', () => {
  expect(expandLocalPaths({ roots: ['${ALAIRA_ROOT}/x'], n: 1 }, { ALAIRA_ROOT: 'C:/w' })).toEqual({ roots: ['C:/w/x'], n: 1 })
  expect(() => expandLocalPaths('${ALAIRA_ROOT}/x', {})).toThrow('ALAIRA_ROOT')
})
