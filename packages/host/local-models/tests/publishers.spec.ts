import { afterEach, expect, it, vi } from 'vitest'
import { FEATURED_PUBLISHERS, featuredPublishers, publisherAvatar } from '../src/publishers.ts'
import { huggingfaceAssetUrl, searchCatalogue } from '../src/catalog.ts'

afterEach(() => { vi.unstubAllGlobals() })

it('keeps ten Hugging Face publisher shortcuts without inventing a ranking', () => {
  expect(FEATURED_PUBLISHERS).toHaveLength(10)
  expect(FEATURED_PUBLISHERS.map(row => row.id)).toEqual([
    'qwen', 'kimi', 'nvidia', 'muse', 'deepseek', 'llama', 'gemma', 'mistral', 'phi', 'ornith',
  ])
})

it('refuses catalogue images off Hugging Face', () => {
  expect(() => huggingfaceAssetUrl('https://example.com/logo.png')).toThrow('catalogue host')
  expect(huggingfaceAssetUrl('https://cdn-avatars.huggingface.co/v1/logo.png').hostname).toBe('cdn-avatars.huggingface.co')
})

it('loads publisher marks only from Hugging Face avatars', async () => {
  const fetch = vi.fn(async (url: string | URL) => {
    const href = String(url)
    if (href.includes('/organizations/Qwen/avatar') && !href.includes('cdn-avatars')) {
      return new Response(JSON.stringify({ avatarUrl: 'https://cdn-avatars.huggingface.co/v1/qwen.png' }), { headers: { 'content-type': 'application/json' } })
    }
    if (href === 'https://cdn-avatars.huggingface.co/v1/qwen.png') {
      return new Response(Buffer.from('PNG'), { headers: { 'content-type': 'image/png' } })
    }
    throw new Error(href)
  })
  vi.stubGlobal('fetch', fetch)
  expect(await publisherAvatar('Qwen')).toBe(`data:image/png;base64,${Buffer.from('PNG').toString('base64')}`)
  await expect(publisherAvatar('../Qwen')).rejects.toThrow('Invalid publisher')
})

it('keeps a publisher row when its avatar is missing', async () => {
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL) => {
    if (String(url).includes('/api/models?')) return new Response(JSON.stringify([{ id: 'Qwen/Qwen3-4B-GGUF', author: 'Qwen', downloads: 2, likes: 1, lastModified: null, tags: ['gguf'] }]))
    return new Response('missing', { status: 404 })
  }))
  const value = await featuredPublishers()
  expect(value.source).toBe('huggingface')
  expect(value.publishers).toHaveLength(10)
  expect(value.publishers.every(row => row.avatar === null)).toBe(true)
  expect(value.publishers.every(row => row.model?.id === 'Qwen/Qwen3-4B-GGUF')).toBe(true)
})

it('sends GGUF searches to Hugging Face and skips an empty query', async () => {
  const fetch = vi.fn(async (url: string | URL) => {
    expect(String(url)).toContain('https://huggingface.co/api/models?')
    expect(String(url)).toContain('search=Qwen')
    expect(String(url)).toContain('filter=gguf')
    return new Response(JSON.stringify([{ id: 'Qwen/Qwen3-4B-GGUF', author: 'Qwen', downloads: 1, likes: 1, lastModified: null, tags: ['gguf'] }]))
  })
  vi.stubGlobal('fetch', fetch)
  expect((await searchCatalogue('  ')).models).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
  const found = await searchCatalogue('Qwen')
  expect(found.source).toBe('huggingface')
  expect(found.models[0]?.id).toBe('Qwen/Qwen3-4B-GGUF')
})
