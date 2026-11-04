/** Typed failures keep manifest, path, limit and IO errors distinguishable to callers. */

/** Stable failure categories emitted by catalog loading and artifact normalization. */
export type TaskSuiteErrorCode =
  | 'INVALID_MANIFEST'
  | 'DUPLICATE_TASK'
  | 'TASK_NOT_FOUND'
  | 'EMPTY_CATALOG'
  | 'UNSAFE_PATH'
  | 'INVALID_ARTIFACT'
  | 'LIMIT_EXCEEDED'
  | 'IO_ERROR'

/** Catalog or artifact failure with a stable code and optional source path. */
export class TaskSuiteError extends Error {
  /** Stable failure category. */
  readonly code: TaskSuiteErrorCode
  /** Manifest file or artifact path related to the failure, when known. */
  readonly path: string | null

  /**
   * Create a typed task-suite failure.
   * @param code Stable failure category.
   * @param message Sanitized explanation.
   * @param options Optional cause and related path.
   */
  constructor(code: TaskSuiteErrorCode, message: string, options: { cause?: unknown; path?: string } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'TaskSuiteError'
    this.code = code
    this.path = options.path ?? null
  }
}
