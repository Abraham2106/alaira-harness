/**
 * Proposer working root (ADR-D11): a directory that holds only what a proposer may read — the projected editable
 * files of the base profile and the held-in evidence — and an empty output folder. It must not overlap the evaluator
 * root, so that a container mounting only this directory cannot reach reserved tasks, the ledger or the journal.
 */
import { mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { EditableProposerFile, ProposerEditPolicy } from './contracts.ts'
import { projectEditableFiles } from './contracts.ts'
import type { EvidencePackage } from './miner.ts'

export class ProposerRootError extends Error {
  constructor(readonly code: 'OVERLAP' | 'NOT_EMPTY' | 'NOT_ABSOLUTE' | 'CANARY', message: string) {
    super(message)
    this.name = 'ProposerRootError'
  }
}

/** Folder inside the proposer root where the proposer writes its diff and audit record. */
export const PROPOSER_OUTPUT_DIR = 'out'

async function canonical(path: string): Promise<string> {
  if (!isAbsolute(path)) throw new ProposerRootError('NOT_ABSOLUTE', 'proposer-root: absolute path required')
  try { return await realpath(path) } catch { return resolve(path) }
}

function contains(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

/** Fail unless neither root contains the other after resolving links. */
export async function assertDisjointRoots(evaluatorRoot: string, proposerRoot: string): Promise<void> {
  const [evaluator, proposer] = await Promise.all([canonical(evaluatorRoot), canonical(proposerRoot)])
  const fold = (path: string) => process.platform === 'win32' ? path.toLowerCase() : path
  if (contains(fold(evaluator), fold(proposer)) || contains(fold(proposer), fold(evaluator))) {
    throw new ProposerRootError('OVERLAP', 'proposer-root: proposer and evaluator roots overlap')
  }
}

export interface PrepareProposerRootOptions {
  readonly evaluatorRoot: string
  readonly proposerRoot: string
  readonly files: readonly EditableProposerFile[]
  readonly editPolicy: ProposerEditPolicy
  readonly evidence: EvidencePackage
}

export interface PreparedProposerRoot {
  readonly root: string
  readonly outputDir: string
  readonly files: readonly string[]
}

/**
 * Build a fresh proposer root. Only the projection of editable files (same rules as the prompt) and the evidence
 * package are written; the root must be new or empty and disjoint from the evaluator root.
 */
export async function prepareProposerRoot(options: PrepareProposerRootOptions): Promise<PreparedProposerRoot> {
  await assertDisjointRoots(options.evaluatorRoot, options.proposerRoot)
  await mkdir(options.proposerRoot, { recursive: true, mode: 0o700 })
  if ((await readdir(options.proposerRoot)).length > 0) {
    throw new ProposerRootError('NOT_EMPTY', 'proposer-root: directory must be empty')
  }
  const written: string[] = []
  for (const file of projectEditableFiles(options.files, options.editPolicy)) {
    const target = join(options.proposerRoot, 'profile', ...file.relativePath.split('/'))
    await mkdir(join(target, '..'), { recursive: true, mode: 0o700 })
    await writeFile(target, file.content, { flag: 'wx', mode: 0o600 })
    written.push(`profile/${file.relativePath}`)
  }
  await writeFile(join(options.proposerRoot, 'evidence.json'), `${JSON.stringify(options.evidence)}\n`, { flag: 'wx', mode: 0o600 })
  written.push('evidence.json')
  const outputDir = join(options.proposerRoot, PROPOSER_OUTPUT_DIR)
  await mkdir(outputDir, { mode: 0o700 })
  return Object.freeze({ root: options.proposerRoot, outputDir, files: Object.freeze(written) })
}

/** Relative paths of every file under `root` whose bytes contain `canary`. */
export async function findCanary(root: string, canary: string): Promise<readonly string[]> {
  if (canary.length < 16) throw new ProposerRootError('CANARY', 'proposer-root: canary must be at least 16 characters')
  const needle = Buffer.from(canary, 'utf8')
  const hits: string[] = []
  const walk = async (dir: string) => {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile() && (await readFile(path)).includes(needle)) hits.push(relative(root, path).split(sep).join('/'))
    }
  }
  await walk(root)
  return hits.sort()
}

/** Throw when the canary of the reserved partitions appears anywhere in the proposer root. */
export async function assertCanaryAbsent(root: string, canary: string): Promise<void> {
  const hits = await findCanary(root, canary)
  if (hits.length > 0) throw new ProposerRootError('CANARY', `proposer-root: reserved canary found in ${hits.length} file(s)`)
}
