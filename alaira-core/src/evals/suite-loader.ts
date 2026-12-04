import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { loadTaskCatalog } from '../tasks/catalog.ts'
import { hashValue, isRecord } from '../tasks/canonical.ts'
import { evaluateTask } from '../tasks/runner.ts'
import type { TaskDefinition } from '../tasks/types.ts'
import { deepFreeze } from '../util.ts'
import { isFloorAttainable } from './floor.ts'
import { readPointer } from './pointer.ts'
import { parseCaseMeta, parsePolicy } from './schemas.ts'
import type { FloorPolicy, ProductCaseMeta, ProductSuite, Rubric } from './types.ts'

type SuiteErrorCode = 'IO' | 'SYMLINK' | 'UNPAIRED' | 'MISMATCH' | 'SMOKE_SPLIT' | 'GROUP_LEAK' |
  'REVIEW' | 'RUBRIC' | 'TASK' | 'SAMPLES' | 'UNATTAINABLE' | 'POLICY' | 'RESERVED_OVERLAP'

export class EvalSuiteError extends Error {
  constructor(readonly code: SuiteErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)
    this.name = 'EvalSuiteError'
  }
}

function requirePath(path: string, kind: 'directory' | 'file', code: SuiteErrorCode): void {
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat?.isSymbolicLink()) throw new EvalSuiteError('SYMLINK', basename(path))
  if (!(kind === 'directory' ? stat?.isDirectory() : stat?.isFile())) {
    throw new EvalSuiteError(code, 'Expected a regular ' + kind + ': ' + basename(path))
  }
}

function fileNames(directory: string, suffix: string, code: SuiteErrorCode): string[] {
  requirePath(directory, 'directory', code)
  const names = readdirSync(directory).filter(name => name.endsWith(suffix)).sort()
  for (const name of names) requirePath(join(directory, name), 'file', code)
  return names
}

function readDocument(path: string, code: SuiteErrorCode): { readonly value: unknown; readonly digest: string } {
  requirePath(path, 'file', code)
  try {
    const bytes = readFileSync(path)
    return { value: JSON.parse(bytes.toString('utf8')) as unknown, digest: sha256(bytes) }
  } catch (cause) {
    throw new EvalSuiteError(code, 'Cannot parse ' + basename(path), { cause })
  }
}

function sha256(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex')
}

function stem(name: string, suffix: string): string {
  return name.slice(0, -suffix.length)
}

function readRubrics(directory: string): readonly { readonly rubric: Rubric; readonly hash: string }[] {
  return fileNames(directory, '.rubric.md', 'RUBRIC').map(name => {
    const bytes = readFileSync(join(directory, name))
    const text = bytes.toString('utf8').replaceAll('\r\n', '\n')
    const parsed = /^---\nid: ([a-z0-9][a-z0-9-]*)\nversion: ([1-9][0-9]*)\n---\n([\s\S]+)$/.exec(text)
    const [, id, revision, body] = parsed ?? []
    const version = Number(revision)
    if (id === undefined || id !== stem(name, '.rubric.md') || !Number.isSafeInteger(version) || !body?.trim()) {
      throw new EvalSuiteError('RUBRIC', 'Invalid rubric: ' + name)
    }
    return { rubric: { id, version, text: body.trim() }, hash: sha256(bytes) }
  })
}

function caseMeta(raw: unknown, name: string): ProductCaseMeta {
  try { return parseCaseMeta(raw) }
  catch (cause) { throw new EvalSuiteError('TASK', 'Invalid metadata: ' + name, { cause }) }
}

function loadPolicy(raw: unknown): FloorPolicy {
  let policy: FloorPolicy
  try { policy = parsePolicy(raw) }
  catch (cause) { throw new EvalSuiteError('POLICY', 'Invalid floor policy', { cause }) }
  if (policy.status === 'approved' && !policy.approvedBy) {
    throw new EvalSuiteError('POLICY', 'Approved floor policy requires approvedBy')
  }
  return policy
}

function sampleList(raw: Record<string, unknown>, key: string, minimum: number, label: string): readonly unknown[] {
  const group = raw[key]
  if (!Array.isArray(group) || group.length < minimum || group.some(entry => !isRecord(entry))) {
    throw new EvalSuiteError('SAMPLES', 'Missing or invalid ' + key + ' samples: ' + label)
  }
  return group
}

function sampleJudgeTarget(artifact: unknown, pointer: string | undefined): string | undefined {
  if (!isRecord(artifact) || typeof artifact.text !== 'string') return undefined
  if (pointer === undefined) return artifact.text.trim() ? artifact.text : undefined
  try {
    const target = readPointer(JSON.parse(artifact.text) as unknown, pointer)
    return typeof target === 'string' && target.trim() ? target : undefined
  } catch { return undefined }
}

async function validateSamples(path: string, task: TaskDefinition, meta: ProductCaseMeta): Promise<string> {
  const { value, digest } = readDocument(path, 'SAMPLES')
  const label = task.manifest.id
  const groups = meta.judge === undefined ? ['correct', 'incorrect', 'cheating'] : ['correct', 'incorrect', 'cheating', 'judgeIncorrect']
  const fields = new Set(['format', 'formatVersion', ...groups])
  if (!isRecord(value) || value.format !== 'alaira-case-samples' || value.formatVersion !== 1 ||
      Object.keys(value).some(key => !fields.has(key))) {
    throw new EvalSuiteError('SAMPLES', 'Invalid sample envelope: ' + label)
  }
  const seenArtifacts = new Set<string>()
  const judgedAnswers = new Set<string>()
  for (const group of groups) {
    const expectedPass = group === 'correct' || group === 'judgeIncorrect'
    const entries = sampleList(value, group, group === 'incorrect' ? 2 : 1, label)
    for (const [index, artifact] of entries.entries()) {
      const key = hashValue(artifact)
      if (seenArtifacts.has(key)) throw new EvalSuiteError('SAMPLES', 'Repeated sample: ' + label)
      seenArtifacts.add(key)
      if (meta.judge && expectedPass) {
        const answer = sampleJudgeTarget(artifact, meta.judge.pointer)
        if (answer === undefined || judgedAnswers.has(answer)) {
          throw new EvalSuiteError('SAMPLES', 'Judge samples need distinct, nonempty answers: ' + label)
        }
        judgedAnswers.add(answer)
      }
      const { status } = await evaluateTask(task, artifact)
      if (expectedPass ? status !== 'pass' : status !== 'fail' && status !== 'error') {
        throw new EvalSuiteError('SAMPLES', 'Unexpected ' + group + ' result at index ' + index + ': ' + label)
      }
    }
  }
  return digest
}

function identity(taskId: string, taskVersion: string): string {
  return taskId + '@' + taskVersion
}

/** Load the product suite. Reserved definitions are read solely to compare identity and input hashes. */
export async function loadProductSuite(directory: string, reservedDirectory: string): Promise<ProductSuite> {
  if (!isAbsolute(directory) || !isAbsolute(reservedDirectory)) {
    throw new EvalSuiteError('IO', 'Suite and reserved directories must be absolute')
  }
  const taskSuffix = '.task.json'
  const caseSuffix = '.case.json'
  const taskFiles = fileNames(directory, taskSuffix, 'TASK')
  const caseFiles = new Set(fileNames(directory, caseSuffix, 'TASK'))
  if (taskFiles.length === 0 || taskFiles.length !== caseFiles.size) {
    throw new EvalSuiteError('UNPAIRED', 'Product tasks and metadata must be paired')
  }

  let tasks: ReadonlyMap<string, TaskDefinition>
  let reservedIds: ReadonlySet<string>
  let reservedInputs: ReadonlySet<string>
  try {
    tasks = new Map(loadTaskCatalog(directory).list().map(task => [identity(task.manifest.id, task.manifest.version), task]))
    const reserved = loadTaskCatalog(reservedDirectory).list()
    reservedIds = new Set(reserved.map(task => task.manifest.id))
    reservedInputs = new Set(reserved.map(task => task.inputHash))
  } catch (cause) {
    throw new EvalSuiteError('TASK', 'Cannot load task catalog', { cause })
  }
  const policyDocument = readDocument(join(directory, 'policy.json'), 'POLICY')
  const policy = loadPolicy(policyDocument.value)
  const rubricDocuments = readRubrics(join(directory, 'rubrics'))
  const rubrics = rubricDocuments.map(entry => entry.rubric)
  const rubricIds = new Set(rubrics.map(rubric => rubric.id))
  const samplesPath = join(directory, 'samples')
  requirePath(samplesPath, 'directory', 'SAMPLES')

  const groups = new Map<string, string>()
  const seenInputs = new Map<string, string>()
  const caseEntries = []
  for (const taskFile of taskFiles) {
    const name = stem(taskFile, taskSuffix)
    const caseFile = name + caseSuffix
    if (!caseFiles.has(caseFile)) throw new EvalSuiteError('UNPAIRED', caseFile)
    const taskDocument = readDocument(join(directory, taskFile), 'TASK')
    const metaDocument = readDocument(join(directory, caseFile), 'TASK')
    const meta = caseMeta(metaDocument.value, caseFile)
    const key = identity(meta.taskId, meta.taskVersion)
    const task = tasks.get(key)
    if (task === undefined || !isRecord(taskDocument.value) ||
        taskDocument.value.id !== meta.taskId || taskDocument.value.version !== meta.taskVersion) {
      throw new EvalSuiteError('MISMATCH', caseFile)
    }
    if (reservedIds.has(meta.taskId) || reservedInputs.has(task.inputHash)) {
      throw new EvalSuiteError('RESERVED_OVERLAP', 'Reserved overlap for product case ' + meta.taskId)
    }
    if (meta.smoke && meta.split !== 'dev') throw new EvalSuiteError('SMOKE_SPLIT', key)
    if ((groups.get(meta.groupId) ?? meta.split) !== meta.split ||
        (seenInputs.get(task.inputHash) ?? meta.split) !== meta.split) {
      throw new EvalSuiteError('GROUP_LEAK', key)
    }
    groups.set(meta.groupId, meta.split)
    seenInputs.set(task.inputHash, meta.split)
    if (meta.status === 'approved' && (!meta.reviewedBy || meta.reviewedBy === meta.author)) {
      throw new EvalSuiteError('REVIEW', key)
    }
    if (meta.judge && (!rubricIds.has(meta.judge.rubricId) || task.manifest.modality !== 'text')) {
      throw new EvalSuiteError('RUBRIC', key)
    }
    if (task.unsupportedReason || !task.manifest.input.instructions?.trim() ||
        (task.manifest.modality !== 'text' && task.manifest.modality !== 'files')) {
      throw new EvalSuiteError('TASK', key)
    }
    const samples = await validateSamples(join(samplesPath, name + '.samples.json'), task, meta)
    caseEntries.push({
      key, productCase: { meta, task },
      hash: { manifest: taskDocument.digest, metadata: metaDocument.digest, samples },
    })
  }
  caseEntries.sort((left, right) => left.key < right.key ? -1 : left.key > right.key ? 1 : 0)
  const cases = caseEntries.map(entry => entry.productCase)
  const testCases = cases.filter(entry => entry.meta.split === 'test')
  if (policy.status === 'approved' && testCases.length > 0) {
    if (!isFloorAttainable(policy.total, testCases.length)) throw new EvalSuiteError('UNATTAINABLE', 'total')
    for (const floor of policy.families) {
      const count = testCases.filter(entry => entry.meta.family === floor.family).length
      if (count > 0 && !isFloorAttainable(floor, count)) throw new EvalSuiteError('UNATTAINABLE', floor.family)
    }
  }
  return deepFreeze({
    cases, rubrics, policy,
    suiteHash: hashValue({ cases: caseEntries.map(entry => entry.hash), rubrics: rubricDocuments.map(entry => entry.hash) }),
    policyHash: hashValue(policy),
  })
}
