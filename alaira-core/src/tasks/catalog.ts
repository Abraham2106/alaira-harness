/** Immutable task catalog with deterministic identity, ordering and duplicate rejection. */
import { deepFreeze } from '../util.ts'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { hashValue } from './canonical.ts'
import { TaskSuiteError } from './error.ts'
import { parseTaskManifest } from './manifest.ts'
import type { TaskDefinition } from './types.ts'

/** Code-unit comparison so catalog order is identical on every machine and locale. */
function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0
}

/** Ordered set of versioned task definitions. */
export class TaskCatalog {
  /** Deterministic hash over every `id@version:manifestHash` entry. */
  readonly hash: string
  private readonly entries: readonly TaskDefinition[]
  readonly #versions = new Map<string, Map<string, TaskDefinition>>()

  private constructor(entries: readonly TaskDefinition[]) {
    this.entries = entries
    for (const definition of entries) {
      const { id, version } = definition.manifest
      let versions = this.#versions.get(id)
      if (versions === undefined) {
        versions = new Map()
        this.#versions.set(id, versions)
      }
      if (versions.has(version)) throw new TaskSuiteError('DUPLICATE_TASK', `Duplicate task identity: ${id}@${version}`)
      versions.set(version, definition)
    }
    this.hash = hashValue(entries.map(entry => ({
      id: entry.manifest.id,
      version: entry.manifest.version,
      manifestHash: entry.manifestHash,
    })))
  }

  /**
   * Build a catalog, rejecting duplicate identities.
   * @param definitions Parsed definitions in any order.
   * @returns Frozen catalog sorted by task id and version.
   */
  static from(definitions: readonly TaskDefinition[]): TaskCatalog {
    if (definitions.length === 0) throw new TaskSuiteError('EMPTY_CATALOG', 'Task catalog cannot be empty')
    const sorted = definitions.map(definition => structuredClone(definition)).sort((left, right) => {
      const id = compareText(left.manifest.id, right.manifest.id)
      return id === 0 ? compareText(left.manifest.version, right.manifest.version) : id
    })
    return deepFreeze(new TaskCatalog(sorted))
  }

  /**
   * List every task in deterministic order.
   * @returns Frozen definitions.
   */
  list(): readonly TaskDefinition[] {
    return this.entries
  }

  /**
   * Resolve one exact task revision.
   * @param id Task identity.
   * @param version Immutable task revision.
   * @returns Matching definition.
   */
  get(id: string, version: string): TaskDefinition {
    const found = this.#versions.get(id)?.get(version)
    if (found === undefined) throw new TaskSuiteError('TASK_NOT_FOUND', `Task not found: ${id}@${version}`)
    return found
  }
}

/**
 * Load every `*.task.json` file from one directory.
 * @param directory Explicit task directory; recursion is intentionally unsupported.
 * @returns Catalog containing validated task definitions.
 */
export function loadTaskCatalog(directory: string): TaskCatalog {
  let names: string[]
  try {
    names = readdirSync(directory, { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.task.json'))
      .map(entry => entry.name)
      .sort()
  } catch (error) {
    throw new TaskSuiteError('IO_ERROR', `Cannot read task directory: ${directory}`, { cause: error, path: directory })
  }
  if (names.length === 0) throw new TaskSuiteError('EMPTY_CATALOG', `No *.task.json files in ${directory}`, { path: directory })

  const definitions = names.map((name) => {
    const path = join(directory, name)
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(path, 'utf8'))
    } catch (error) {
      throw new TaskSuiteError('INVALID_MANIFEST', `Cannot parse ${name}`, { cause: error, path })
    }
    return parseTaskManifest(raw, path)
  })
  return TaskCatalog.from(definitions)
}
