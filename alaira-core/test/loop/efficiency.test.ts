/** Report-only cost per solved task and per-family pass counts. */
import { expect, it } from '../harness.ts'
import { evaluationEfficiency, partitionEfficiency, taskFamily } from '../../src/loop/campaign-cost.ts'

const row = (partition: string, taskId: string, status: string | null, total: number | null, complete = true) =>
  ({ partition, taskId, status, cost: total === null ? null : { total, complete } })

it('derives a family from the task id naming convention', () => {
  expect(taskFamily('am-sum-03-ingest')).toBe('am-sum')
  expect(taskFamily('dev-f1-01-log-line')).toBe('dev-f1')
  expect(taskFamily('files-digest')).toBe(null)
})

it('divides tokens by solved tasks and is null when nothing is solved', () => {
  const some = partitionEfficiency([row('heldIn', 'a-b-01-x', 'pass', 100), row('heldIn', 'a-b-02-y', 'fail', 50)])
  expect(some).toEqual({ tokens: 150, solved: 1, total: 2, tokensPerSolved: 150, tokensLowerBound: false })
  const none = partitionEfficiency([row('heldIn', 'a-b-01-x', 'fail', 100)])
  expect(none.tokensPerSolved).toBe(null)
})

it('labels incomplete or missing cost a lower bound', () => {
  expect(partitionEfficiency([row('heldOut', 'a-b-01-x', 'pass', 10, false)]).tokensLowerBound).toBe(true)
  const missing = partitionEfficiency([row('heldOut', 'a-b-01-x', 'pass', null), row('heldOut', 'a-b-02-y', 'pass', 30)])
  expect(missing).toEqual({ tokens: 30, solved: 2, total: 2, tokensPerSolved: 15, tokensLowerBound: true })
})

it('counts passes by family and partition', () => {
  const { partitions, families } = evaluationEfficiency([
    row('heldIn', 'am-sum-01-a', 'pass', 10), row('heldOut', 'am-sum-02-b', 'fail', 10), row('heldOut', 'ax-hop-01-c', 'pass', 10),
  ])
  expect(Object.keys(partitions).sort()).toEqual(['heldIn', 'heldOut'])
  expect(families['am-sum']).toEqual({ heldIn: { passed: 1, total: 1 }, heldOut: { passed: 0, total: 1 } })
  expect(families['ax-hop']).toEqual({ heldOut: { passed: 1, total: 1 } })
})
