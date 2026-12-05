/** Host-owned DSH audit composition, with runtime modules pinned by their direct bytes. */
import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs'
import { open, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { hashValue } from '../../tasks/canonical.ts'
import { MAX_CANONICAL_PROFILE_BYTES, writeCanonicalProfilePatch } from './profile-patch.ts'

export interface DshIsolatedAuditDeployment {
  readonly auditModule: string
  readonly policyModule: string
  readonly lockedBridge: string
  readonly sdkServer: string
  readonly revision: string
  readonly maxRecords: number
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
  readonly fingerprint: string

  constructor(entry: string, config: DshIsolatedAuditDeployment, launchPatches: readonly string[] = []) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,199}$/.test(config.revision)
      || !Number.isSafeInteger(config.maxRecords) || config.maxRecords < 8 || config.maxRecords > 100_000) {
      throw new Error('dsh-sdk: invalid isolated audit limits')
    }
    this.#entry = pin(entry)
    this.#modules = Object.freeze([pin(config.auditModule), pin(config.policyModule), pin(config.lockedBridge), pin(config.sdkServer)] as const)
    this.#launchPatches = Object.freeze(launchPatches.map(pin))
    this.#revision = config.revision
    this.#maxRecords = config.maxRecords
    this.fingerprint = hashValue({ version: 1, entry: this.#entry, modules: this.#modules, launchPatches: this.#launchPatches,
      revision: this.#revision, maxRecords: this.#maxRecords })
  }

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
    if (canonicalProfile !== undefined) patches.push(await writeCanonicalProfilePatch(root, canonicalProfile, signal))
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
        classes: {}
    - id: alaira-sdk-locked-evaluation-policy
      name: ${JSON.stringify(bridge.path)}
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
