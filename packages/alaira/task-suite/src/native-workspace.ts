/** In-memory evaluation workspace for files/git tools when Docker is absent. Not OS confinement. */
import { normalizeTaskPath } from './path.ts'
import type { EvaluationWorkspaceSession } from './evaluation-session.ts'

/** Durable fixture/candidate map for one evaluation. Paths stay relative task paths. */
export class NativeEvaluationSession implements EvaluationWorkspaceSession {
  private closed = false
  private constructor(private readonly files: Map<string, string>) {}

  /** Seed fixture bytes; candidate writes stay in this map until close. */
  static open(fixtures: Readonly<Record<string, string>>): NativeEvaluationSession {
    const files = new Map<string, string>()
    for (const [path, text] of Object.entries(fixtures)) {
      files.set(normalizeTaskPath(path), text)
    }
    return new NativeEvaluationSession(files)
  }

  async readFile(path: string, signal?: AbortSignal): Promise<string | undefined> {
    signal?.throwIfAborted()
    if (this.closed) throw new Error('Evaluation workspace session is closed')
    return this.files.get(normalizeTaskPath(path))
  }

  async writeFile(path: string, text: string, signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted()
    if (this.closed) throw new Error('Evaluation workspace session is closed')
    this.files.set(normalizeTaskPath(path), text)
  }

  async close(): Promise<{ cleanupConfirmed: boolean }> {
    this.closed = true
    this.files.clear()
    return { cleanupConfirmed: true }
  }
}
