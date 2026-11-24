/** ADR-D8: a runnable may draft patches; the adapter enforces the projected policy and never decides. */
import { createHash } from 'node:crypto'
import { expect, it } from '../../../test/harness.ts'
import type { ProposerDriverContext } from '../../../src/proposer/contracts.ts'
import { DraftRejectedError, runnableDrafter, validateDraft, type DraftInput } from '../src/index.ts'

const file = (relativePath: string, content: string) => ({
  relativePath, content, digest: createHash('sha256').update(content).digest('hex'),
})

const context: ProposerDriverContext = {
  candidateIndex: 2,
  evidence: { groups: [], heldInTaskInstructions: [{ taskId: 'din-1', taskVersion: '1', instruction: 'format output' }] },
  editableFiles: [file('userland/prompts/format.txt', 'old\n'), file('kernel/gate.ts', 'protected\n')],
  editPolicy: {
    manifestId: 'm', manifestDigest: '0'.repeat(64), editablePaths: ['userland/prompts/'],
    fixedLoadout: { prompts: [], tools: [], guards: [] },
    budget: { maxFilesChanged: 1, maxDiffBytes: 64, maxFileBytes: 64 },
  },
}

const audit = { targetSignature: 'format', surface: 'prompt', expectedEffect: 'Fix format', regressionRisks: [] }
const patch = (relativePath: string, content = 'new\n') => ({ relativePath, content, audit })

it('passes only projected inputs to the runnable and returns validated patches', async () => {
  let seen: DraftInput | undefined
  const drafter = runnableDrafter({
    async invoke(input) {
      seen = input
      return { content: '```json\n' + JSON.stringify({ patches: [patch('userland/prompts/format.txt')] }) + '\n```' }
    },
  })
  const patches = await drafter(context)
  expect(patches).toEqual([patch('userland/prompts/format.txt')])
  expect(seen?.candidateIndex).toBe(2)
  expect(seen?.editableFiles.map(entry => entry.relativePath)).toEqual(['userland/prompts/format.txt'])
  expect(JSON.stringify(seen)).not.toContain('protected')
})

it('rejects drafts outside the policy, over budget, malformed or empty', () => {
  const reject = (raw: unknown, code: DraftRejectedError['code']) => {
    let error: unknown
    try { validateDraft(raw, context) } catch (caught) { error = caught }
    expect(error instanceof DraftRejectedError).toBe(true)
    expect((error as DraftRejectedError).code).toBe(code)
  }
  reject({ patches: [patch('kernel/gate.ts')] }, 'OUTSIDE_POLICY')
  reject({ patches: [patch('userland/prompts/other.txt')] }, 'OUTSIDE_POLICY')
  reject({ patches: [patch('userland/prompts/format.txt', 'x'.repeat(65))] }, 'BUDGET')
  reject({ patches: [patch('userland/prompts/format.txt'), patch('userland/prompts/format.txt')] }, 'BUDGET')
  reject('not json', 'MALFORMED')
  reject({ patches: [{ ...patch('userland/prompts/format.txt'), decision: 'accept' }] }, 'MALFORMED')
  reject({ patches: [] }, 'EMPTY')
})

it('contains runnable failures without leaking their message', async () => {
  const drafter = runnableDrafter({ async invoke() { throw new Error('upstream said: secret prompt') } })
  let error: unknown
  try { await drafter(context) } catch (caught) { error = caught }
  expect((error as DraftRejectedError).code).toBe('RUNNABLE_FAILED')
  expect(String(error)).not.toContain('secret')
})
