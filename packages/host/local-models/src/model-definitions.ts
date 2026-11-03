/** Local, declarative model metadata. Definitions never contain executable code or asset paths. */
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'
import { object } from './catalog.ts'
import { BUILTIN_MODEL_DEFINITIONS } from './model-recipes.ts'

/** Portable settings interpreted by each explicitly supported local engine. */
export interface ModelDefaults {
  load: { contextWindow?: number; cacheType?: 'q8_0' | 'f16' }
  generation: { maxTokens?: number; temperature?: number; topP?: number; thinking?: boolean }
}
/** Portable metadata; capability declarations do not certify native compatibility. */
export interface ModelDefinition {
  version: 1
  model: string
  variants: {
    sha256: string
    format: 'gguf' | 'ollama-manifest'
    engines: ('llamacpp' | 'qvac' | 'ollama')[]
    source?: { repo: string; revision: string; file: string }
    capabilities: { toolCalling: 'declared' | 'unknown'; vision: 'declared' | 'unknown' }
    defaults: ModelDefaults
    engineDefaults?: { qvac?: ModelDefaults }
  }[]
}

function fields(value: unknown, allowed: string[]): Record<string, unknown> {
  const row = object(value)
  if (Object.keys(row).some(key => !allowed.includes(key))) throw new Error('Unsupported model definition field')
  return row
}
function bounded(row: Record<string, unknown>, key: string, min: number, max: number, integer = false): number | undefined {
  const value = row[key]
  if (value === undefined) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max || integer && !Number.isInteger(value)) throw new Error(`Invalid ${key}`)
  return value
}

/** Validate settings before applying them; unsupported engine controls fail visibly. */
export function parseModelDefaults(value: unknown, engine: 'llamacpp' | 'qvac' = 'llamacpp'): ModelDefaults {
  const defaults = fields(value, ['load', 'generation'])
  const load = fields(defaults.load, ['contextWindow', 'cacheType'])
  const generation = fields(defaults.generation, ['maxTokens', 'temperature', 'topP', 'thinking'])
  const contextWindow = bounded(load, 'contextWindow', 512, 65536, true)
  const maxTokens = bounded(generation, 'maxTokens', 16, 8192, true)
  const temperature = bounded(generation, 'temperature', 0, 2)
  const topP = bounded(generation, 'topP', Number.EPSILON, 1)
  if (load.cacheType !== undefined && load.cacheType !== 'q8_0' && load.cacheType !== 'f16') throw new Error('Invalid cache precision')
  if (generation.thinking !== undefined && typeof generation.thinking !== 'boolean') throw new Error('Invalid thinking setting')
  if (contextWindow !== undefined && maxTokens !== undefined && maxTokens >= contextWindow) throw new Error('Output limit must be below context length')
  if (engine === 'qvac' && (load.cacheType !== undefined || generation.thinking !== undefined)) throw new Error('QVAC defaults do not support cache precision or thinking controls')
  return {
    load: {
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(load.cacheType === undefined ? {} : { cacheType: load.cacheType }),
    },
    generation: {
      ...(maxTokens === undefined ? {} : { maxTokens }),
      ...(temperature === undefined ? {} : { temperature }),
      ...(topP === undefined ? {} : { topP }),
      ...(generation.thinking === undefined ? {} : { thinking: generation.thinking }),
    },
  }
}

/** Validate portable JSON before storing or applying it.
 * @param value Untrusted definition from disk or an authenticated request.
 * @returns A fresh definition containing only supported metadata and settings.
 */
export function parseModelDefinition(value: unknown): ModelDefinition {
  const row = fields(value, ['version', 'model', 'variants'])
  if (row.version !== 1 || typeof row.model !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(row.model) || row.model.length > 200 || !Array.isArray(row.variants) || !row.variants.length || row.variants.length > 64) throw new Error('Invalid model definition version, identity or variants')
  const seen = new Set<string>()
  const variants = row.variants.map((value: unknown): ModelDefinition['variants'][number] => {
    const variant = fields(value, ['sha256', 'format', 'engines', 'source', 'capabilities', 'defaults', 'engineDefaults'])
    if (typeof variant.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(variant.sha256) || seen.has(variant.sha256) || (variant.format !== 'gguf' && variant.format !== 'ollama-manifest') || !Array.isArray(variant.engines) || !variant.engines.length) throw new Error('Invalid model variant')
    seen.add(variant.sha256)
    const engines = variant.engines.map((engine: unknown): ModelDefinition['variants'][number]['engines'][number] => {
      if (engine !== 'llamacpp' && engine !== 'qvac' && engine !== 'ollama') throw new Error('Unsupported model engine')
      return engine
    })
    if (engines.length > 3 || new Set(engines).size !== engines.length) throw new Error('Duplicate model engines')
    const capabilities = fields(variant.capabilities, ['toolCalling', 'vision'])
    if ((capabilities.toolCalling !== 'declared' && capabilities.toolCalling !== 'unknown') || (capabilities.vision !== 'declared' && capabilities.vision !== 'unknown')) throw new Error('Invalid capability declaration')
    const defaults = parseModelDefaults(variant.defaults)
    if (variant.format === 'ollama-manifest' && (engines.length !== 1 || engines[0] !== 'ollama' || variant.source !== undefined || Object.keys(defaults.load).length || defaults.generation.thinking !== undefined)) throw new Error('Native Ollama definitions support generation defaults and a manifest digest, not GGUF sources or load controls')
    const engineDefaults = variant.engineDefaults === undefined ? undefined : fields(variant.engineDefaults, ['qvac'])
    if (engineDefaults?.qvac !== undefined && !engines.includes('qvac')) throw new Error('QVAC defaults require the QVAC engine')
    const qvac = engineDefaults?.qvac === undefined ? undefined : parseModelDefaults(engineDefaults.qvac, 'qvac')
    let source: ModelDefinition['variants'][number]['source']
    if (variant.source !== undefined) {
      const entry = fields(variant.source, ['repo', 'revision', 'file'])
      if (typeof entry.repo !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(entry.repo) || entry.repo.length > 200 || typeof entry.revision !== 'string' || !/^[a-f0-9]{40}$/.test(entry.revision) || typeof entry.file !== 'string' || !/^[\w./-]+\.gguf$/i.test(entry.file) || entry.file.length > 500 || entry.file.startsWith('/') || entry.file.split('/').some(part => part === '..' || part === '.' || !part)) throw new Error('Invalid immutable Hugging Face source')
      source = { repo: entry.repo, revision: entry.revision, file: entry.file }
    }
    return {
      sha256: variant.sha256, format: variant.format, engines, ...(source ? { source } : {}),
      capabilities: { toolCalling: capabilities.toolCalling, vision: capabilities.vision },
      defaults, ...(qvac ? { engineDefaults: { qvac } } : {}),
    }
  })
  return { version: 1, model: row.model, variants }
}

/** Atomic registry. Callers serialize writes with model control so a load sees one complete revision. */
export class ModelDefinitions {
  private rows: ModelDefinition[] = BUILTIN_MODEL_DEFINITIONS.map(parseModelDefinition)
  readonly ready: Promise<void>
  constructor(private readonly path: string) { this.ready = this.init() }
  private async init(): Promise<void> {
    let raw: string
    try { raw = await readFile(this.path, 'utf8') }
    catch (error) { if (error && typeof error === 'object' && 'code' in error && error.code === 'ENOENT') return; throw error }
    const stored = fields(JSON.parse(raw), ['version', 'definitions'])
    if (stored.version !== 1 || !Array.isArray(stored.definitions) || stored.definitions.length > 256) throw new Error('Invalid model definitions registry; preserve it for recovery')
    const storedRows = stored.definitions.map(parseModelDefinition)
    // Explicit user metadata wins by model identity or digest; never duplicate ownership.
    const digests = new Set(storedRows.flatMap(row => row.variants.map(variant => variant.sha256)))
    this.rows = this.validate([
      ...this.rows.filter(
        row => !storedRows.some(saved => saved.model === row.model) && !row.variants.some(variant => digests.has(variant.sha256)),
      ),
      ...storedRows,
    ])
  }
  private validate(rows: ModelDefinition[]): ModelDefinition[] {
    const names = new Set<string>(), digests = new Set<string>()
    for (const row of rows) {
      if (names.has(row.model)) throw new Error('Duplicate model definition identity')
      names.add(row.model)
      for (const variant of row.variants) {
        if (digests.has(variant.sha256)) throw new Error('A model digest may belong to only one definition')
        digests.add(variant.sha256)
      }
    }
    return rows
  }
  /** Read a defensive snapshot after initialization; never starts an engine. */
  list(): ModelDefinition[] { return structuredClone(this.rows) }
  /** Match verified bytes, rather than filenames or personal library identities.
   * @param sha256 SHA-256 of the first GGUF shard or native Ollama manifest, distinguished by variant format.
   * @returns Declared variant or undefined when no definition applies.
   */
  resolve(sha256: string): ModelDefinition['variants'][number] | undefined { return structuredClone(this.rows.flatMap(row => row.variants).find(row => row.sha256 === sha256)) }
  /** Replace one definition after validation and atomic disk publication.
   * @param value Untrusted JSON metadata.
   * @returns The persisted portable definition.
   */
  async save(value: unknown): Promise<ModelDefinition> {
    await this.ready
    const definition = parseModelDefinition(value)
    const rows = this.validate([...this.rows.filter(row => row.model !== definition.model), definition])
    if (rows.length > 256) throw new Error('Model definition limit reached')
    const temporary = `${this.path}.${randomUUID()}.tmp`
    await mkdir(dirname(this.path), { recursive: true })
    try { await writeFile(temporary, JSON.stringify({ version: 1, definitions: rows }, null, 2), { flag: 'wx', mode: 0o600 }); await rename(temporary, this.path) }
    finally { await rm(temporary, { force: true }) }
    this.rows = rows
    return structuredClone(definition)
  }
}
