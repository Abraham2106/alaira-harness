/** A pinned NVIDIA model runner never selects an integrated device by enumeration order. */
import { expect, it } from 'vitest'
import { ollamaGpuId } from '../src/engines.ts'

it('resolves the configured NVIDIA GPU by its stable UUID and rejects missing or ambiguous devices', () => {
  const inventory = 'NVIDIA Other GPU, GPU-0000-1111\nNVIDIA GeForce RTX 2050, GPU-00000000-0000-4000-8000-000000000001\n'
  expect(ollamaGpuId(inventory, 'NVIDIA GeForce RTX 2050')).toBe('GPU-00000000-0000-4000-8000-000000000001')
  expect(() => ollamaGpuId(inventory, 'AMD Radeon')).toThrow('unavailable')
  expect(() => ollamaGpuId(inventory + inventory, 'NVIDIA GeForce RTX 2050')).toThrow('ambiguous')
})
