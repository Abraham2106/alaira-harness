/** Online catalogue metadata only; no sessions or hardware leave this process. */
import { ggufParts, type GgufPart } from './gguf-shards.ts'
export interface ModelFile { file: string; size: number; sha256: string; format: 'GGUF'; quantization: string;parts?:GgufPart[];unavailableReason?:string }
/** One publisher-reported measurement. Metrics stay separate; nothing here is a quality rank. */
export interface CardEvaluation {
  model: string | null
  task: string | null
  dataset: string | null
  datasetRevision: string | null
  metric: string
  value: number
  sourceURL: string
  revision: string
  date: string | null
  dateKind: 'repository-last-modified' | 'unknown'
  verification: 'publisher-reported'
}
/** True only when the reported name is this GGUF file. A base-model name does not match. */
export function evaluationNamesFile(model: string | null, file: string): boolean {
  if (!model) return false
  const leaf = (value: string) => value.replace(/\\/g, '/').split('/').filter(part => part.length > 0).pop()?.trim().toLowerCase() ?? ''
  const named = leaf(model)
  return named.endsWith('.gguf') && named === leaf(file)
}
/** Keep each verifiable measurement, in source order, and mark scores that are not this file. */
export function variantEvaluations(file: string, evaluations: readonly CardEvaluation[]) {
  const rows: Array<CardEvaluation & { baseModel: boolean }> = []
  for (const row of evaluations) {
    if (!Number.isFinite(row.value) || !row.revision || !row.metric) continue
    let url: URL
    try { url = new URL(row.sourceURL) } catch { continue }
    if (url.protocol !== 'https:' || !(url.hostname === 'huggingface.co' || url.hostname.endsWith('.huggingface.co'))) continue
    rows.push({ ...row, baseModel: !evaluationNamesFile(row.model, file) })
  }
  return { ranking: null as null, evaluations: rows }
}
/** Extract reported benchmark measurements without constructing a cross-task ranking. */
export function modelCardFacts(card:Record<string,unknown>,repo:string,revision:string,date:string|null) {
  const baseModels=typeof card.base_model==='string'?[card.base_model]:Array.isArray(card.base_model)?card.base_model.filter((value):value is string=>typeof value==='string'):[]
  const evaluations: CardEvaluation[] = []
  const index=card['model-index']
  if(Array.isArray(index))for(const group of index) {
    if(!group || typeof group!=='object')continue;const row=object(group)
    if(!Array.isArray(row.results))continue
    for(const result of row.results) {
      if(!result || typeof result!=='object')continue;const entry=object(result)
      const task=entry.task&&typeof entry.task==='object'?object(entry.task):{}
      const dataset=entry.dataset&&typeof entry.dataset==='object'?object(entry.dataset):{}
      if(!Array.isArray(entry.metrics))continue
      for(const metricValue of entry.metrics) {
        if(!metricValue || typeof metricValue!=='object')continue;const metric=object(metricValue)
        if(typeof metric.value!=='number'||!Number.isFinite(metric.value))continue
        evaluations.push({ model:typeof row.name==='string'?row.name:null,task:typeof task.type==='string'?task.type:null,dataset:typeof dataset.type==='string'?dataset.type:typeof dataset.name==='string'?dataset.name:null,datasetRevision:typeof dataset.revision==='string'?dataset.revision:null,metric:String(metric.type??metric.name??'unknown'),value:metric.value,sourceURL:`https://huggingface.co/${repo}/blob/${revision}/README.md`,revision,date,dateKind:date?'repository-last-modified':'unknown',verification:'publisher-reported' })
      }
    }
  }
  return { publisher:repo.split('/')[0],baseModels,originalAuthors:baseModels.map(id=>id.includes('/')?id.split('/')[0]:null).filter((value):value is string=>Boolean(value)),host:'huggingface',evaluations,ranking:null }
}
export function repoId(value: string): string {
  if (!/^[\w.-]+\/[\w.-]+$/.test(value) || value.split('/').some(p => p === '.' || p === '..')) throw new Error('Invalid model repository')
  return value
}
export function revisionId(value: string): string {
  if (!/^[a-f0-9]{40}$/.test(value)) throw new Error('An immutable repository revision is required')
  return value
}
export function modelFilename(value: string): string {
  if (!value || value.includes('\\') || value.split('/').some(p => !p || p === '.' || p === '..' || /[:<>"|?*\x00-\x1f]/.test(p)) || !value.toLowerCase().endsWith('.gguf')) throw new Error('Invalid GGUF filename')
  return value
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected JSON object')
  return value as Record<string, unknown>
}
export function huggingfaceAssetUrl(value: string): URL {
  const target = new URL(value)
  if (target.protocol !== 'https:' || !(target.hostname === 'huggingface.co' || target.hostname.endsWith('.huggingface.co'))) throw new Error('Unexpected catalogue host')
  return target
}
export async function onlineJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(25_000), redirect: 'error' })
  if (!response.ok) throw new Error(`Catalogue HTTP ${response.status}: gated/private models may require an external account`)
  if(!response.body)throw new Error('Catalogue response has no body')
  const reader=response.body.getReader();const chunks:Uint8Array[]=[];let size=0
  try{for(;;){const { done,value }=await reader.read();if(done)break;size+=value.byteLength;if(size>12_000_000){await reader.cancel();throw new Error('Catalogue response exceeds size limit')}chunks.push(value)}}
  finally{reader.releaseLock()}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}
export async function searchCatalogue(query: string) {
  const search = query.trim().slice(0, 160)
  if (!search) return { source: 'huggingface', online: true, fetchedAt: new Date().toISOString(), ranking: null, models: [] }
  const params = new URLSearchParams({ search, filter: 'gguf', sort: 'downloads', direction: '-1', limit: '30', full: 'true' })
  const data = await onlineJson(`https://huggingface.co/api/models?${params}`)
  if (!Array.isArray(data)) throw new Error('Invalid catalogue response')
  return { source: 'huggingface', online: true, fetchedAt: new Date().toISOString(), ranking: null, models: data.map((value) => {
    const row = object(value); const id = repoId(String(row.id))
    return { id, author: row.author ?? id.split('/')[0], downloads: row.downloads ?? 0, likes: row.likes ?? 0, lastModified: row.lastModified ?? null, tags: Array.isArray(row.tags) ? row.tags : [], url: `https://huggingface.co/${id}`, ranking: null }
  }) }
}
export async function catalogueFiles(repo: string, revision?: string) {
  const id = repoId(repo)
  const suffix = revision ? `/revision/${revisionId(revision)}` : ''
  const data = object(await onlineJson(`https://huggingface.co/api/models/${id}${suffix}?blobs=true`))
  const sha = revisionId(String(data.sha))
  const files: ModelFile[] = []
  if (!Array.isArray(data.siblings)) throw new Error('Catalogue did not provide file metadata')
  for (const item of data.siblings) {
    const row = object(item)
    if (typeof row.rfilename !== 'string' || !row.rfilename.toLowerCase().endsWith('.gguf')) continue
    const file = modelFilename(row.rfilename)
    const lfs = row.lfs ? object(row.lfs) : {}
    const digest = typeof lfs.sha256 === 'string' ? lfs.sha256 : typeof lfs.oid === 'string' ? lfs.oid.replace(/^sha256:/, '') : ''
    const size = Number(lfs.size ?? row.size)
    // Files without a trusted digest cannot enter the verified download queue.
    if (!/^[a-f0-9]{64}$/.test(digest) || !Number.isSafeInteger(size) || size <= 0) continue
    files.push({ file, size, sha256: digest, format: 'GGUF', quantization: file.match(/(?:IQ|Q)\d(?:_[A-Z0-9]+)*|BF16|F16|F32/i)?.[0]?.toUpperCase() ?? 'unknown' })
  }
  const card = data.cardData && typeof data.cardData === 'object' ? object(data.cardData) : {}
  const variants:ModelFile[]=[]
  for(const file of files){
    if(!/-\d{5}-of-\d{5}\.gguf$/i.test(file.file)){variants.push(file);continue}
    if(!/-00001-of-\d{5}\.gguf$/i.test(file.file))continue
    try{const parts=ggufParts(files,file.file);if(!parts)throw new Error('Invalid GGUF shard set');const size=parts.reduce((sum,part)=>sum+part.size,0);if(!Number.isSafeInteger(size))throw new Error('Invalid total shard size');variants.push({ ...file,size,parts })}
    catch(error){variants.push({ ...file,unavailableReason:error instanceof Error?error.message:String(error) })}
  }
  return { repo: id, revision: sha, license: card.license ?? null, files:variants, source: `https://huggingface.co/${id}`, ...modelCardFacts(card,id,sha,typeof data.lastModified==='string'?data.lastModified:null) }
}
