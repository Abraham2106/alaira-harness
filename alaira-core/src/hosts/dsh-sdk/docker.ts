/** SDK stdio transport inside a verified, network-disabled Docker evaluation session. */
import { posix } from 'node:path'
import { DockerEvaluationSession } from '../../tasks/isolation.ts'
import type { IsolationConfig } from '../../tasks/types.ts'
import { RpcProcess } from './jsonrpc.ts'
import { DshSdkRuntime, type DshPolicyAudit, type DshRoute, type DshTimeouts, type DshTurn } from './runtime.ts'

/** A runtime and its container have the same owner; close confirms container removal. */
export class DockerDshSdkRuntime {
  private closing: Promise<void> | undefined
  private constructor(private readonly session: DockerEvaluationSession, private readonly runtime: DshSdkRuntime) {}

  /**
   * Start an SDK entry baked into a pinned image. No host files, credentials, GPU or network are mounted.
   * The image must provide Node at `/usr/local/bin/node` and an SDK entry under `/opt/alaira/`.
   */
  static async start(
    config: IsolationConfig,
    dshBin: string,
    route: DshRoute,
    fixtures: Readonly<Record<string, string>> = {},
    options: { signal?: AbortSignal; timeouts?: DshTimeouts; imagePatches?: readonly string[]; reserve?: (name: string) => void | Promise<void> } = {},
  ): Promise<DockerDshSdkRuntime> {
    const imagePaths = [dshBin, ...(options.imagePatches ?? [])]
    for (const path of imagePaths) {
      if (!/^\/opt\/alaira\/[A-Za-z0-9_@./-]+$/.test(path) || posix.normalize(path) !== path) {
        throw new Error('dsh-sdk: SDK entry and patches must be image paths under /opt/alaira')
      }
    }
    const session = await DockerEvaluationSession.open(config, fixtures, options.signal, options.reserve)
    try {
      for (const path of imagePaths) {
        const resolved = await session.exec(`test -f ${path} && readlink -f ${path}\n`, options.signal, 10_000)
        if (resolved.status !== 'completed' || resolved.stdout.trim() !== path) {
          throw new Error('dsh-sdk: SDK entry or patch is not an immutable image file')
        }
      }
      const spec = session.sdkStdioProcess('/usr/local/bin/node', [dshBin, '--profile', 'sdk',
        ...(options.imagePatches ?? []).flatMap(path => ['--patch', path])])
      const runtime = await DshSdkRuntime.connect(new RpcProcess(spec), '/work', route, options.timeouts, options.signal)
      if (options.signal?.aborted) {
        await runtime.close()
        options.signal.throwIfAborted()
      }
      return new DockerDshSdkRuntime(session, runtime)
    } catch (error) {
      const cleanup = await session.close()
      if (!cleanup.cleanupConfirmed) throw new AggregateError([error], 'dsh-sdk: container cleanup was not confirmed')
      throw error
    }
  }

  /** Run one SDK turn. Cancellation must be followed by `close()` to remove the container. */
  prompt(text: string, signal: AbortSignal): Promise<DshTurn> {
    return this.runtime.prompt(text, signal)
  }

  /** Read the exact completed session's audit from the pinned SDK before container removal. */
  readEvaluationAudit(sessionId: string, signal: AbortSignal): Promise<DshPolicyAudit> {
    return this.runtime.readEvaluationAudit(sessionId, signal)
  }

  /** Read one file from the confined workspace before closing it. */
  readFile(path: string, signal?: AbortSignal): Promise<string | undefined> {
    return this.session.readFile(path, signal)
  }

  /** Stop the stdio client and remove the exact container; failure remains visible and retryable. */
  close(): Promise<void> {
    this.closing ??= this.closeOnce().catch(error => { this.closing = undefined; throw error })
    return this.closing
  }

  private async closeOnce(): Promise<void> {
    let failure: unknown
    try { await this.runtime.close() } catch (error) { failure = error }
    const cleanup = await this.session.close()
    if (!cleanup.cleanupConfirmed) throw new AggregateError(failure === undefined ? [] : [failure], 'dsh-sdk: container cleanup was not confirmed')
    if (failure !== undefined) throw failure
  }
}
