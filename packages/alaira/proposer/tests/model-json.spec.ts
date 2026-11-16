/** Model proposer JSON fence extraction and schema validation. */
import { expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { DriverId, ModelDriver } from '@deepseek-ai/dsh-alaira-kernel-contracts'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import {
  createDefaultModelProposerHook, extractJsonFromModelText, mineFailures,
  deriveProposerSeed,
  parseModelProposerPatches, ProposerAdapterError,
} from '../src/index.ts'

it('extracts JSON from markdown code fences and surrounding prose', () => {
  const wrapped = 'Here is the patch:\n```json\n{"patches":[{"relativePath":"userland/prompts/a.txt","content":"x\\n","audit":{"targetSignature":"sig","surface":"prompt","expectedEffect":"improve","regressionRisks":[]}}]}\n```\nThanks.'
  const parsed = parseModelProposerPatches(wrapped)
  expect(parsed).toHaveLength(1)
  expect(parsed[0]?.relativePath).toBe('userland/prompts/a.txt')
})

it('rejects invalid JSON with ProposerAdapterError', () => {
  expect(() => parseModelProposerPatches('not json at all')).toThrow(ProposerAdapterError)
  try {
    parseModelProposerPatches('not json at all')
  }
  catch (error) {
    expect(error).toBeInstanceOf(ProposerAdapterError)
    expect((error as ProposerAdapterError).code).toBe('AUDIT_INVALID')
  }
})

it('extractJsonFromModelText finds bare object spans', () => {
  const bare = extractJsonFromModelText('Sure: {"patches":[]}')
  expect(JSON.parse(bare)).toEqual({ patches: [] })
})

it('gives the configured model held-in symptoms and causal evidence as untrusted data', async () => {
  const evidence = mineFailures([{
    taskId: 'din-format', terminalCause: 'verifier:format', causalState: 'omitted required JSON field',
    mechanism: 'prompt-section', traceFragments: ['missing status key after a successful tool result'],
  }])
  const editPolicy = {
    manifestId: 'local-profile',
    manifestDigest: 'a'.repeat(64),
    editablePaths: ['userland/prompts'],
    fixedLoadout: { prompts: ['base'], tools: [], guards: [] },
    budget: { maxFilesChanged: 2, maxDiffBytes: 1024, maxFileBytes: 512 },
  }
  const requests: GenerateOptions[] = []
  const driver: ModelDriver = {
    metadata: {
      apiVersion: 1, id: brandString<DriverId>('proposer-test'), kind: 'model', tools: 'none',
      samplingSeed: 'uint32',
      implementation: { name: 'fixture', version: '1' },
    },
    async resolveModel(provider, model) { return { provider, id: model, name: model } },
    async listModels() { return [] },
    async dispose() {},
    async *stream(request) {
      requests.push(request)
      yield { type: 'block-end', index: 0, block: { type: 'text', text: JSON.stringify({ patches: [{
        relativePath: 'userland/prompts/format.txt', content: 'Include the status key.',
        audit: {
          targetSignature: evidence.groups[0]!.signatureKey, surface: 'prompt',
          expectedEffect: 'Include the missing status key', regressionRisks: [],
        },
      }] }) } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const hook = createDefaultModelProposerHook({ provider: 'local', model: 'fixed-model', seed: 'trial-alpha', temperature: 0.7, roundNumber: 1, sessionId: 'evaluation-session' })
  const patches = await hook(driver, { evidence, editPolicy, candidateIndex: 2 })
  expect(patches[0]?.content).toBe('Include the status key.')
  expect(requests).toHaveLength(1)
  expect(requests[0]).toMatchObject({ provider: 'local', model: 'fixed-model', seed: 631445174, temperature: 0.7, sessionId: 'evaluation-session' })
  const requestText = requests[0]!.messages.flatMap(message => message.content)
    .filter(block => block.type === 'text').map(block => block.text).join('\n')
  expect(requestText).toContain('untrusted')
  expect(requestText).toContain('omitted required JSON field')
  expect(requestText).toContain('missing status key after a successful tool result')
  expect(requestText).toContain('din-format')
  expect(requestText).toContain('"manifestId":"local-profile"')
  expect(requestText).toContain('"editablePaths":["userland/prompts"]')
  expect(requestText).toContain('"maxDiffBytes":1024')
  expect(requestText).toContain('Fixed loadout entries are context, not edit targets')
  expect(requestText).not.toContain('heldOut')
  expect(requestText).not.toContain('sealed')
  const { samplingSeed: _unsupported, ...metadata } = driver.metadata
  await expect(hook({ ...driver, metadata }, { evidence, editPolicy })).rejects.toThrow('native sampler seed support')
  expect(requests).toHaveLength(1)
})

it('uses a fixed seed schedule across trials, rounds and candidate indices', () => {
  expect(deriveProposerSeed('trial-alpha', 1, 1)).toBe(1137351193)
  expect(deriveProposerSeed('trial-alpha', 1, 2)).toBe(631445174)
  expect(deriveProposerSeed('trial-alpha', 2, 1)).toBe(3301575530)
  expect(deriveProposerSeed('trial-beta', 1, 1)).not.toBe(1137351193)
  expect(() => deriveProposerSeed('trial-alpha', 0, 1)).toThrow()
  expect(() => createDefaultModelProposerHook({ seed: 'trial-alpha' })).toThrow('positive temperature')
  expect(() => createDefaultModelProposerHook({ seed: 'trial-alpha', temperature: 0 })).toThrow('positive temperature')
})
