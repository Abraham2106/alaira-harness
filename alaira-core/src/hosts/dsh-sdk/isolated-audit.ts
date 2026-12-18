/** Host-owned DSH audit composition, with runtime modules pinned by their direct bytes. */
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { open, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { hashValue } from '../../tasks/canonical.ts'
import { canonicalProfileSkills, MAX_CANONICAL_PROFILE_BYTES, writeCanonicalProfilePatch } from './profile-patch.ts'

export interface DshIsolatedAuditDeployment {
  readonly auditModule: string
  readonly policyModule: string
  readonly lockedBridge: string
  readonly sdkServer: string
  readonly revision: string
  readonly maxRecords: number
  /**
   * Exact tool names the bridge may authorize, by effect class. Absent means none: every tool call is denied.
   * Evaluation origin forbids `process` and `network` in tool-policy, so only these two classes are accepted here.
   * When at least one tool is read-only, an evaluation whose canonical profile registers skills also gets `skill`
   * as read-only (see `prepare`); that grant is not part of the fingerprint.
   */
  readonly classes?: Readonly<Record<string, 'read-only' | 'workspace-write'>>
  /**
   * Per-evaluation input-token budget written into the bridge's config. Only a bridge that enforces it (workspace
   * policy v3) stops the turn; with another one the runtime sees a request dispatched past the budget and fails the
   * evaluation. Enters the fingerprint only when set.
   */
  readonly inputTokenBudget?: number
}
const flags = constants.O_RDONLY | (constants.O_NONBLOCK ?? 0) | (constants.O_NOFOLLOW ?? 0)
const moduleLimit = 16 * 1024 * 1024
const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
function allocate(size: number, regular: boolean, limit: number): Buffer {
  if (!regular || size < 1 || size > limit) throw new Error('dsh-sdk: expected a regular bounded audit input')
  return Buffer.alloc(size + 1)
}
function pin(path: string) {
  if (!isAbsolute(path)) throw new Error('dsh-sdk: audit deployment entries must be absolute')
  const fd = openSync(path, flags)
  try {
    const info = fstatSync(fd), bytes = allocate(info.size, info.isFile(), moduleLimit)
    let used = 0
    while (used < bytes.length) {
      const count = readSync(fd, bytes, used, bytes.length - used, null)
      if (count === 0) break
      used += count
    }
    if (used !== info.size) throw new Error('dsh-sdk: deployment entry changed while reading')
    return Object.freeze({ path, digest: sha(bytes.subarray(0, used)) })
  } finally { closeSync(fd) }
}
async function readBounded(path: string, limit: number, signal: AbortSignal): Promise<Buffer> {
  signal.throwIfAborted()
  const file = await open(path, flags)
  try {
    const info = await file.stat(), bytes = allocate(info.size, info.isFile(), limit)
    let used = 0
    while (used < bytes.length) {
      signal.throwIfAborted()
      const { bytesRead } = await file.read(bytes, used, bytes.length - used, null)
      if (bytesRead === 0) break
      used += bytesRead
    }
    if (used !== info.size) throw new Error('dsh-sdk: audit input changed while reading')
    return bytes.subarray(0, used)
  } finally { await file.close() }
}

export class IsolatedDshPolicyAudit {
  readonly #entry: ReturnType<typeof pin>
  readonly #modules: readonly [ReturnType<typeof pin>, ReturnType<typeof pin>, ReturnType<typeof pin>, ReturnType<typeof pin>]
  readonly #launchPatches: readonly ReturnType<typeof pin>[]
  readonly #revision: string
  readonly #maxRecords: number
  readonly #classes: Readonly<Record<string, 'read-only' | 'workspace-write'>>
  readonly #inputTokenBudget: number | undefined
  readonly fingerprint: string

  constructor(entry: string, config: DshIsolatedAuditDeployment, launchPatches: readonly string[] = []) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(config.revision)
      || !Number.isSafeInteger(config.maxRecords) || config.maxRecords < 8 || config.maxRecords > 100_000) {
      throw new Error('dsh-sdk: invalid isolated audit limits')
    }
    const classes = config.classes ?? {}
    for (const [tool, effect] of Object.entries(classes)) {
      if (!/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/.test(tool) || (effect !== 'read-only' && effect !== 'workspace-write')) {
        throw new Error('dsh-sdk: invalid isolated audit tool class')
      }
    }
    this.#classes = Object.freeze(Object.fromEntries(Object.entries(classes).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)))
    if (config.inputTokenBudget !== undefined && (!Number.isSafeInteger(config.inputTokenBudget) || config.inputTokenBudget < 1)) {
      throw new Error('dsh-sdk: invalid isolated audit input-token budget')
    }
    this.#inputTokenBudget = config.inputTokenBudget
    this.#entry = pin(entry)
    this.#modules = Object.freeze([pin(config.auditModule), pin(config.policyModule), pin(config.lockedBridge), pin(config.sdkServer)] as const)
    this.#launchPatches = Object.freeze(launchPatches.map(pin))
    this.#revision = config.revision
    this.#maxRecords = config.maxRecords
    this.fingerprint = hashValue({ version: 1, entry: this.#entry, modules: this.#modules, launchPatches: this.#launchPatches,
      revision: this.#revision, maxRecords: this.#maxRecords,
      ...(Object.keys(this.#classes).length === 0 ? {} : { classes: this.#classes }),
      ...(this.#inputTokenBudget === undefined ? {} : { inputTokenBudget: this.#inputTokenBudget }) })
  }

  /** Whether the deployment classifies at least one read-only tool, so task fixtures can be read without a violation. */
  get readsFiles(): boolean { return Object.values(this.#classes).includes('read-only') }

  async prepare(root: string, candidate: readonly string[], signal: AbortSignal, canonicalProfile?: string): Promise<readonly string[]> {
    if (candidate.length > 1 || candidate.length > 0 && canonicalProfile !== undefined) {
      throw new Error('dsh-sdk: isolated audit accepts at most one canonical prompt profile')
    }
    const patches: string[] = []
    if (candidate[0] !== undefined) {
      if (!isAbsolute(candidate[0])) throw new Error('dsh-sdk: expected an absolute prompt profile path')
      const bytes = await readBounded(candidate[0], MAX_CANONICAL_PROFILE_BYTES, signal)
      canonicalProfile = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
    }
    // Help components show the budget the bridge enforces; the canonical text cannot carry it.
    if (canonicalProfile !== undefined) {
      patches.push(await writeCanonicalProfilePatch(root, canonicalProfile, signal,
        this.#inputTokenBudget === undefined ? {} : { inputTokenBudget: this.#inputTokenBudget }))
    }
    // A profile that registers skills needs the `skill` tool: it only returns those skills' instructions, so it is read-only.
    // Granted per evaluation, so a profile without skills keeps the policy and fingerprint of its deployment.
    const profileSkills = canonicalProfile !== undefined && canonicalProfileSkills(canonicalProfile).length > 0
    const classes = profileSkills && !Object.hasOwn(this.#classes, 'skill') && this.readsFiles
      ? Object.fromEntries(Object.entries({ ...this.#classes, skill: 'read-only' }).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0))
      : this.#classes
    const [audit,policy,bridge,sdk] = this.#modules
    const host = join(root,'isolated-audit.cordis.patch.yml')
    const yaml = `- insert:
    - id: alaira-audit
      name: ${JSON.stringify(audit.path)}
      config:
        path: ${JSON.stringify(join(root,'policy.sqlite'))}
        maxRecords: ${this.#maxRecords}
    - id: alaira-tool-policy
      name: ${JSON.stringify(policy.path)}
      config:
        revision: ${JSON.stringify(this.#revision)}
        classes: ${JSON.stringify(classes)}
    - id: alaira-sdk-locked-evaluation-policy
      name: ${JSON.stringify(bridge.path)}${this.#inputTokenBudget === undefined ? '' : `
      config:
        inputTokenBudget: ${this.#inputTokenBudget}`}
    - id: alaira-audited-sdk-server
      name: ${JSON.stringify(sdk.path)}
      inject: [sdkAppStartup, loader, sdkEvaluationPolicy]
      config:
        requireEvaluationPolicy: true
- id: sdk-jsonrpc-server
  disabled: true
- id: schedule
  disabled: true
- id: tool-plugin-manager
  disabled: true
- id: plugin-manager
  disabled: true
- id: session-log-deepseek
  config:
    enabled: false
`
    await writeFile(host, yaml, { flag:'wx',mode:0o400,signal })
    // The runtime directory must remain owner-controlled. These checks do not attest imports.
    await Promise.all([this.#entry,...this.#modules,...this.#launchPatches].map(async entry => {
      if (sha(await readBounded(entry.path,moduleLimit,signal)) !== entry.digest) {
        throw new Error('dsh-sdk: pinned audit deployment entry changed')
      }
    }))
    return [...patches,host]
  }
}
