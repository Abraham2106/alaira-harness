import { onlineJson, huggingfaceAssetUrl, searchCatalogue } from './catalog.ts'

/** Hugging Face accounts used as marketplace shortcuts, not a quality ranking. */
export const FEATURED_PUBLISHERS = [
  { id: 'qwen', label: 'Qwen', author: 'Qwen', query: 'Qwen' },
  { id: 'kimi', label: 'Kimi', author: 'moonshotai', query: 'Kimi' },
  { id: 'nvidia', label: 'NVIDIA', author: 'nvidia', query: 'Nemotron' },
  { id: 'muse', label: 'Muse', author: 'meta-models', query: 'Muse' },
  { id: 'deepseek', label: 'DeepSeek', author: 'deepseek-ai', query: 'DeepSeek' },
  { id: 'llama', label: 'Llama', author: 'meta-llama', query: 'Llama' },
  { id: 'gemma', label: 'Gemma', author: 'google', query: 'Gemma' },
  { id: 'mistral', label: 'Mistral', author: 'mistralai', query: 'Mistral' },
  { id: 'phi', label: 'Phi', author: 'microsoft', query: 'Phi' },
  { id: 'ornith', label: 'Ornith', author: 'ornith-ai', query: 'Ornith' },
] as const

export function publisherId(value: string): string {
  if (!/^[\w.-]{1,64}$/.test(value)) throw new Error('Invalid publisher')
  return value
}

export async function publisherAvatar(author: string): Promise<string | null> {
  const id = publisherId(author)
  const meta = await onlineJson(`https://huggingface.co/api/organizations/${id}/avatar`)
  if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null
  const avatarUrl = (meta as Record<string, unknown>).avatarUrl
  if (typeof avatarUrl !== 'string' || !avatarUrl) return null
  const target = huggingfaceAssetUrl(avatarUrl)
  const response = await fetch(target, { signal: AbortSignal.timeout(15_000), redirect: 'error' })
  if (!response.ok || !response.body) return null
  const type = response.headers.get('content-type')?.split(';')[0]?.trim() ?? ''
  if (!/^image\/(png|jpe?g|webp|gif|svg\+xml)$/.test(type)) return null
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 200_000) { await reader.cancel(); return null }
      chunks.push(value)
    }
  } finally { reader.releaseLock() }
  return `data:${type};base64,${Buffer.concat(chunks).toString('base64')}`
}

export async function featuredPublishers() {
  const publishers = await Promise.all(FEATURED_PUBLISHERS.map(async (row) => {
    let avatar: string | null = null
    let model: { id: string; author: string; downloads: number; likes: number; url: string } | null = null
    try { avatar = await publisherAvatar(row.author) } catch { avatar = null }
    try {
      const hit = (await searchCatalogue(row.query)).models[0]
      if (hit) model = {
        id: hit.id,
        author: String(hit.author ?? row.author),
        downloads: Number(hit.downloads ?? 0),
        likes: Number(hit.likes ?? 0),
        url: hit.url,
      }
    } catch { model = null }
    return { ...row, avatar, model }
  }))
  return { source: 'huggingface', publishers }
}
