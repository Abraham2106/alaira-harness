import assert from 'node:assert/strict'
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { loadTaskCatalog } from '../../alaira-core/src/tasks/catalog.ts'
import { DEFAULT_PARTITION_RATIOS, splitTaskCatalog } from '../../alaira-core/src/tasks/partitions.ts'
import {
  analyze, binomialPmf, campaignPromotion, DEFAULT_OPTIONS, differenceTail, minimalDetectableEffect, parseCli,
  partitionCounts, planFromConfig, planFromSizes, r1Acceptance, requiredOutcomes, survival, thresholdPower, thresholdTest,
} from './power.mts'

const root = resolve(fileURLToPath(new URL('../../', import.meta.url)))
const campaigns = join(root, 'alaira/campanas/dsh-api-v1')
const catalogs = join(root, 'alaira-core/catalogs')

function choose(n: number, k: number): number {
  let value = 1
  for (let i = 1; i <= k; i++) value = value * (n - k + i) / i
  return value
}

const direct = (n: number, p: number, k: number) => choose(n, k) * p ** k * (1 - p) ** (n - k)

/** R1 by full enumeration of baseline and candidate counts; independent of the closed form under test. */
function bruteR1(nIn: number, nOut: number, base: number, effect: number, candidates: number): number {
  const pick = (n: number, p: number) => Array.from({ length: n + 1 }, (_, k) => direct(n, p, k))
  const bIn = pick(nIn, base), bOut = pick(nOut, base), cIn = pick(nIn, base + effect), cOut = pick(nOut, base + effect)
  let total = 0
  for (let bi = 0; bi <= nIn; bi++) {
    for (let bo = 0; bo <= nOut; bo++) {
      let single = 0
      for (let ci = 0; ci <= nIn; ci++) {
        for (let co = 0; co <= nOut; co++) {
          if (ci >= bi && co >= bo && (ci > bi || co > bo)) single += cIn[ci]! * cOut[co]!
        }
      }
      total += bIn[bi]! * bOut[bo]! * (1 - (1 - single) ** candidates)
    }
  }
  return total
}

test('binomial mass matches the closed form and sums to one', () => {
  assert.deepEqual([...binomialPmf(4, 0.5)].map(value => value * 16), [1, 4, 6, 4, 1])
  for (let k = 0; k <= 7; k++) assert.ok(Math.abs(binomialPmf(7, 0.3)[k]! - direct(7, 0.3, k)) < 1e-15)
  const large = binomialPmf(20_000, 0.37)
  assert.ok(Math.abs(large.reduce((sum, value) => sum + value, 0) - 1) < 1e-12)
  assert.deepEqual([...binomialPmf(3, 0)], [1, 0, 0, 0])
  assert.deepEqual([...binomialPmf(3, 1)], [0, 0, 0, 1])
  const tail = survival(binomialPmf(9, 0.6))
  assert.ok(Math.abs(tail[0]! - 1) < 1e-15)
  assert.equal(tail[10], 0)
  assert.throws(() => binomialPmf(3, 1.2), RangeError)
})

test('R1 acceptance equals full enumeration, with one and with several candidates', () => {
  for (const [nIn, nOut, base, effect] of [[4, 2, 0.5, 0], [4, 2, 0.4, 0.1], [5, 3, 0.6, -0.2], [3, 0, 0.5, 0]] as const) {
    const { perCandidate, perRound } = r1Acceptance(nIn, nOut, base, effect)
    assert.ok(Math.abs(perCandidate - bruteR1(nIn, nOut, base, effect, 1)) < 1e-13)
    assert.equal(perRound, perCandidate)
  }
  const shared = r1Acceptance(3, 2, 0.45, 0.05, 3)
  assert.ok(Math.abs(shared.perRound - bruteR1(3, 2, 0.45, 0.05, 3)) < 1e-13)
  // A shared baseline correlates candidates, so the round rate is below the independent-rounds rate.
  assert.ok(shared.perRound < 1 - (1 - shared.perCandidate) ** 3)
})

test('R1 under the null stays within 1/4 and 1/3 at every size and does not approach alpha', () => {
  for (const [nIn, nOut] of [[2, 1], [12, 6], [60, 30], [600, 300], [20_000, 10_000]] as const) {
    const { perCandidate } = r1Acceptance(nIn, nOut, 0.5, 0)
    assert.ok(perCandidate <= 1 / 3 + 1e-12 && perCandidate > 0.25, `${nIn}/${nOut}: ${perCandidate}`)
  }
  assert.ok(r1Acceptance(20_000, 10_000, 0.5, 0).perCandidate < 0.26)
  // The brief's figure for agent-v1-mix at five repetitions.
  assert.equal(r1Acceptance(60, 30, 0.5, 0).perCandidate.toFixed(3), '0.288')
})

test('campaign promotion counts only the rounds a promotion-free campaign can run', () => {
  assert.ok(Math.abs(campaignPromotion(0.3, 1, 1) - 0.3) < 1e-15)
  assert.ok(Math.abs(campaignPromotion(0.3, 5, 2) - (1 - 0.7 ** 2)) < 1e-15)
  assert.ok(Math.abs(campaignPromotion(0.3, 2, 9) - (1 - 0.7 ** 2)) < 1e-15)
})

test('threshold test is the smallest count with exact size at most alpha', () => {
  for (const [n, base] of [[30, 0.5], [60, 0.5], [180, 0.3], [1250, 0.5]] as const) {
    const { critical, size } = thresholdTest(n, base, 0.05)
    const pmf = binomialPmf(n, base), tail = survival(pmf)
    assert.ok(size <= 0.05)
    assert.ok(differenceTail(pmf, tail, critical - 1) > 0.05)
  }
  // Too few outcomes can never reject.
  assert.equal(thresholdTest(1, 0.5, 0.05).critical, 2)
  assert.equal(thresholdPower(1, 0.5, 0.5, 2), 0)
})

test('minimal detectable effect sits on the power boundary', () => {
  const mde = minimalDetectableEffect(60, 0.5, 0.05, 0.8)!
  const { critical } = thresholdTest(60, 0.5, 0.05)
  assert.ok(thresholdPower(60, 0.5, mde, critical) >= 0.8)
  assert.ok(thresholdPower(60, 0.5, mde - 1e-4, critical) < 0.8)
  assert.equal(minimalDetectableEffect(1, 0.5, 0.05, 0.8), null)
  // From 0.77 a 30-outcome arm cannot reach power 0.8 even at a perfect candidate.
  assert.equal(minimalDetectableEffect(30, 0.77, 0.05, 0.8), null)
})

test('required outcomes agree with the normal approximation and step over the sawtooth', () => {
  const needed = requiredOutcomes(0.5, 0.05, 0.05, 0.8)!
  const [za, zb, p1, p2] = [1.6448536269514722, 0.8416212335729143, 0.5, 0.55]
  const mean = (p1 + p2) / 2
  const normal = (za * Math.sqrt(2 * mean * (1 - mean)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / 0.05 ** 2
  assert.ok(Math.abs(needed.outcomes / normal - 1) < 0.02, `${needed.outcomes} vs ${normal}`)
  assert.ok(needed.power >= 0.8 && needed.first <= needed.outcomes)
  const tenPoints = requiredOutcomes(0.5, 0.1, 0.05, 0.8)!
  assert.ok(tenPoints.first < tenPoints.outcomes, 'a 10-point target crosses 0.8 before it stays there')
  const before = tenPoints.outcomes - 1
  assert.ok(thresholdPower(before, 0.5, 0.1, thresholdTest(before, 0.5, 0.05).critical) < 0.8)
  for (let n = tenPoints.outcomes; n < tenPoints.outcomes + 60; n++) {
    assert.ok(thresholdPower(n, 0.5, 0.1, thresholdTest(n, 0.5, 0.05).critical) >= 0.8, `dip at ${n}`)
  }
  assert.throws(() => requiredOutcomes(0.5, 0, 0.05, 0.8), RangeError)
})

/** Exact power for n outcomes per arm by direct enumeration of both counts; shares no code with power.mts. */
function brutePower(n: number, base: number, effect: number, alpha: number): number {
  const nullMass = Array.from({ length: n + 1 }, (_, k) => direct(n, base, k))
  const altMass = Array.from({ length: n + 1 }, (_, k) => direct(n, base + effect, k))
  const nullDiff = new Float64Array(2 * n + 1), altDiff = new Float64Array(2 * n + 1)
  for (let b = 0; b <= n; b++) {
    for (let c = 0; c <= n; c++) {
      nullDiff[c - b + n]! += nullMass[b]! * nullMass[c]!
      altDiff[c - b + n]! += nullMass[b]! * altMass[c]!
    }
  }
  let nullTail = 0, altTail = 0, critical = 2 * n + 1
  // Walk k downward from the top while the null tail still fits within alpha.
  for (let index = 2 * n; index >= 0; index--) {
    if (nullTail + nullDiff[index]! > alpha) break
    nullTail += nullDiff[index]!
    altTail += altDiff[index]!
    critical = index
  }
  return critical > 2 * n ? 0 : altTail
}

function scanSizing(powerAt: (n: number) => number, target: number, through: number): { first: number, stable: number } {
  let first = 0, stable = 0
  for (let n = 1; n <= through; n++) {
    if (powerAt(n) >= target) {
      if (first === 0) first = n
      if (stable === 0) stable = n
    }
    else stable = 0
  }
  return { first, stable }
}

test('sawtooth search matches a brute-force exact scan from n = 1', () => {
  for (const [base, effect] of [[0.5, 0.2], [0.4, 0.25], [0.2, 0.2]] as const) {
    const needed = requiredOutcomes(base, effect, 0.05, 0.8)!
    const scan = scanSizing(n => brutePower(n, base, effect, 0.05), 0.8, needed.checkedThrough)
    assert.deepEqual({ first: needed.first, stable: needed.outcomes }, scan, `${base} + ${effect}`)
    assert.ok(Math.abs(brutePower(needed.outcomes, base, effect, 0.05) - needed.power) < 1e-9)
  }
  // A crossing above the full-walk limit starts at 3/4 of it; a scan from 1 with the library's per-n test agrees.
  const large = requiredOutcomes(0.5, 0.08, 0.05, 0.8)!
  assert.ok(large.outcomes > 400)
  const scan = scanSizing(n => thresholdPower(n, 0.5, 0.08, thresholdTest(n, 0.5, 0.05).critical), 0.8, large.checkedThrough)
  assert.deepEqual({ first: large.first, stable: large.outcomes }, scan)
  assert.ok(large.checkedThrough - large.outcomes >= Math.ceil(8 * Math.sqrt(large.outcomes)) + 20)
})

test('required outcomes for 5 points sit within 2% of the normal approximation at two base rates', () => {
  const [za, zb] = [1.6448536269514722, 0.8416212335729143]
  for (const [p1, expected] of [[0.5, 1250], [0.3, 1075]] as const) {
    const p2 = p1 + 0.05, mean = (p1 + p2) / 2
    const normal = (za * Math.sqrt(2 * mean * (1 - mean)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2))) ** 2 / 0.05 ** 2
    const needed = requiredOutcomes(p1, 0.05, 0.05, 0.8)!
    assert.equal(needed.outcomes, expected)
    assert.ok(Math.abs(needed.outcomes / normal - 1) < 0.02, `${needed.outcomes} vs ${normal}`)
  }
})

test('partition counts match the core splitter on every catalog', () => {
  const directories = ['agent-v1', 'agent-v1-hard', 'agent-v1-mix', 'agent-v1-xl', 'confirmatory-alaira-owned', 'product-v1', 'product-v2', 'product-v5']
  assert.ok(directories.every(name => readdirSync(catalogs).includes(name)))
  for (const name of directories) {
    const catalog = loadTaskCatalog(join(catalogs, name))
    const split = splitTaskCatalog(catalog, { seed: name })
    const buckets = new Map<string, number>()
    for (const task of catalog.list()) buckets.set(task.manifest.modality, (buckets.get(task.manifest.modality) ?? 0) + 1)
    assert.deepEqual(partitionCounts([...buckets.values()], DEFAULT_PARTITION_RATIOS), {
      heldIn: split.heldIn.tasks.length, heldOut: split.heldOut.tasks.length, sealed: split.sealed.tasks.length,
    }, name)
  }
})

test('config plans use the launcher catalog split and keep machine paths out', () => {
  const plan = planFromConfig(join(campaigns, 'free-mix-nemotron-r1.json'), {}, root)
  assert.deepEqual(plan.tasks, { heldIn: 12, heldOut: 6, sealed: 6 })
  assert.equal(plan.repetitions, 5)
  assert.equal(plan.candidates, 1)
  assert.equal(plan.source?.catalogDirectory, '${ALAIRA_ROOT}/alaira-core/catalogs/agent-v1-mix')
  const report = analyze(plan)
  assert.deepEqual(report.partitions.map(row => [row.name, row.outcomes]), [['heldIn', 60], ['heldOut', 30], ['held', 90], ['sealed', 30]])
  assert.equal(report.r1[0]!.perCandidate, r1Acceptance(60, 30, 0.5, 0).perCandidate)

  const full = planFromConfig(join(campaigns, 'free-harness-arms-full.json'), {}, root)
  const minimal = planFromConfig(join(campaigns, 'free-harness-arms-minimal.json'), {}, root)
  assert.deepEqual({ ...full, label: '', source: undefined }, { ...minimal, label: '', source: undefined })
  assert.equal(analyze(full).partitions.find(row => row.name === 'held')!.outcomes, 180)
  assert.equal(planFromConfig(join(campaigns, 'free-mix-nemotron-r1.json'), { repetitions: 20 }, root).repetitions, 20)
})

test('sizing converts outcomes into repetitions, tasks and catalog size', () => {
  const plan = planFromSizes([24], 5)
  const iid = analyze(plan, { ...DEFAULT_OPTIONS, effects: [], targets: [0.1] }).sizing[0]!
  const heldIn = iid.rows.find(row => row.name === 'heldIn')!
  assert.equal(heldIn.repetitionsNeeded, Math.ceil(iid.outcomes! / 12))
  assert.equal(heldIn.tasksNeeded, Math.ceil(iid.outcomes! / 5))
  assert.equal(partitionCounts([heldIn.catalogNeeded!], DEFAULT_PARTITION_RATIOS).heldIn, heldIn.tasksNeeded)
  assert.ok(partitionCounts([heldIn.catalogNeeded! - 1], DEFAULT_PARTITION_RATIOS).heldIn < heldIn.tasksNeeded)
  // With correlated repetitions, twelve tasks cannot carry 321 independent outcomes at any repetition count.
  const clustered = analyze(plan, { ...DEFAULT_OPTIONS, effects: [], targets: [0.1], icc: 0.2 }).sizing[0]!
  const row = clustered.rows.find(entry => entry.name === 'heldIn')!
  assert.equal(row.repetitionsNeeded, null)
  assert.equal(row.tasksNeeded, Math.ceil(clustered.outcomes! * (1 + 4 * 0.2) / 5))
})

test('reports are deterministic and the CLI validates its input', () => {
  const plan = planFromSizes([30, 10], 3, { candidates: 2 })
  assert.deepEqual(plan.tasks, { heldIn: 20, heldOut: 11, sealed: 9 })
  assert.equal(JSON.stringify(analyze(plan)), JSON.stringify(analyze(plan)))
  const input = parseCli(['--tasks', '80', '--repetitions', '10', '--base', '0.3', '--target', '0.7,0.3', '--json'])
  assert.deepEqual(input.buckets, [80])
  assert.equal(input.overrides.repetitions, 10)
  assert.deepEqual(input.options.targets, [0.7, 0.3])
  assert.equal(input.json, true)
  assert.throws(() => parseCli([]), /config path or --tasks/)
  assert.throws(() => parseCli(['--tasks', '24']), /--repetitions/)
  assert.throws(() => parseCli(['--tasks', '24', '--repetitions', '0']), /positive integer/)
  assert.throws(() => parseCli(['x.json', '--bogus', '1']), /unknown option/)
  assert.throws(() => analyze(plan, { ...DEFAULT_OPTIONS, alpha: 0.6 }), RangeError)
})
