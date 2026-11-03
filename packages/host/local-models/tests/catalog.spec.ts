import { afterEach, describe, expect, it, vi } from 'vitest'
import { evaluationNamesFile, modelCardFacts, searchCatalogue, variantEvaluations, type CardEvaluation } from '../src/catalog.ts'

const revision = 'a'.repeat(40)

afterEach(() => { vi.unstubAllGlobals() })

function card() {
  return modelCardFacts({
    likes: 900,
    downloads: 12000,
    base_model: 'author/base',
    'model-index': [
      { name: 'author/base', results: [{ task: { type: 'multiple-choice' }, dataset: { type: 'mmlu', revision: '1.0' }, metrics: [{ type: 'accuracy', value: 0.2 }, { name: 'perplexity', value: 12 }, { type: 'accuracy', value: '0.9' }, { type: 'accuracy', value: Number.NaN }] }] },
      { name: 'model-Q4_K_M.gguf', results: [{ task: { type: 'exact-match' }, dataset: { name: 'gsm8k', revision: 'v2' }, metrics: [{ type: 'exact_match', value: 0.9 }] }] },
    ],
  }, 'quantizer/model', revision, '2026-10-24')
}

describe('catalogue evaluations', () => {
  it('keeps incompatible measurements separate and never builds a quality rank from likes or downloads', () => {
    const facts = card()
    expect(facts.ranking).toBeNull()
    expect(facts.publisher).toBe('quantizer')
    expect(facts.evaluations.map(row => [row.metric, row.value])).toEqual([['accuracy', 0.2], ['perplexity', 12], ['exact_match', 0.9]])
    expect(facts.evaluations[0]).toMatchObject({
      model: 'author/base', task: 'multiple-choice', dataset: 'mmlu', datasetRevision: '1.0', date: '2026-10-24', dateKind: 'repository-last-modified', revision, verification: 'publisher-reported',
    })
    expect(facts.evaluations[0]!.sourceURL).toBe(`https://huggingface.co/quantizer/model/blob/${revision}/README.md`)
    expect(facts).not.toHaveProperty('score')
    expect(JSON.stringify(facts)).not.toContain('900')
  })

  it('marks a score as the base model unless the reported name is that GGUF file', () => {
    const facts = card()
    const q4 = variantEvaluations('model-Q4_K_M.gguf', facts.evaluations)
    const q8 = variantEvaluations('nested/model-Q8_0.gguf', facts.evaluations)
    expect(q4.ranking).toBeNull()
    expect(q4.evaluations.map(row => row.baseModel)).toEqual([true, true, false])
    expect(q8.evaluations.every(row => row.baseModel)).toBe(true)
    expect(q4.evaluations.map(row => row.value)).toEqual([0.2, 12, 0.9])
    expect(evaluationNamesFile('dir/model-Q4_K_M.GGUF', 'model-Q4_K_M.gguf')).toBe(true)
    expect(evaluationNamesFile(null, 'model-Q4_K_M.gguf')).toBe(false)
    expect(evaluationNamesFile('author/base', 'model-Q4_K_M.gguf')).toBe(false)
  })

  it('drops a measurement that has no verifiable Hugging Face source', () => {
    const row = card().evaluations[0]!
    const broken: CardEvaluation[] = [
      { ...row, sourceURL: 'http://huggingface.co/quantizer/model/blob/README.md' },
      { ...row, sourceURL: 'https://example.com/benchmark' },
      { ...row, sourceURL: 'not-a-url', revision: '' },
    ]
    expect(variantEvaluations('model-Q4_K_M.gguf', broken).evaluations).toEqual([])
    expect(variantEvaluations('model-Q4_K_M.gguf', broken).ranking).toBeNull()
    const missing = modelCardFacts({ likes: 3, downloads: 4 }, 'quantizer/model', revision, null)
    expect(missing.evaluations).toEqual([])
    expect(missing.ranking).toBeNull()
    expect(missing.evaluations[0]).toBeUndefined()
    expect(modelCardFacts({ 'model-index': [{ name: 'base', results: [{ metrics: [{ type: 'accuracy', value: 1 }] }] }] }, 'quantizer/model', revision, null).evaluations[0]!.dateKind).toBe('unknown')
  })

  it('returns search hits in provider order with popularity counts and no quality score', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify([
      { id: 'a/low', author: 'a', downloads: 1, likes: 50, lastModified: null, tags: ['gguf'] },
      { id: 'b/high', author: 'b', downloads: 99, likes: 1, lastModified: null, tags: ['gguf'] },
    ]))))
    const found = await searchCatalogue('qwen')
    expect(found.ranking).toBeNull()
    expect(found.models.map(model => model.id)).toEqual(['a/low', 'b/high'])
    expect(found.models[0]).toMatchObject({ downloads: 1, likes: 50, ranking: null })
    expect(found.models[0]).not.toHaveProperty('score')
    expect(found.models[1]).not.toHaveProperty('score')
  })
})
