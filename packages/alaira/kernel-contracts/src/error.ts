/** Driver failures retain the existing LLM error taxonomy and redact cancellation reasons. */
import { HarnessError, type LlmFailure } from '@deepseek-ai/dsh-llm'
import { timeoutOf } from '@deepseek-ai/dsh-timeout'

/** Failure codes shared by model and agent driver admission and cancellation. */
export type DriverFailureCode = 'UNAVAILABLE' | 'INVALID_REQUEST' | 'PROVIDER_ERROR' | 'ABORTED' | 'TIMEOUT'
/** Typed driver error; internal causes are not part of serialized audit records. */
export class DriverError extends HarnessError {
  /** Deadline code supplied to the existing `dsh-timeout.deadline` helper. */
  static readonly deadlineCode = 'ALAIRA_DRIVER_TIMEOUT'

  /** Serializable failure facts for agent results; driver codes are not `LlmError` builtin codes. */
  readonly failure: LlmFailure

  /**
   * @param message Safe user-facing diagnostic without credentials or request content.
   * @param code Provider-neutral terminal failure.
   */
  constructor(message: string, code: DriverFailureCode) {
    super(message, code)
    this.name = 'DriverError'
    this.failure = Object.freeze({ message, code })
  }

  /**
   * Classify the winning cancellation reason without exposing it to the user.
   * @param signal The single composed operation signal after cancellation.
   * @returns Timeout or caller cancellation; an un-aborted signal is a usage error.
   */
  static fromSignal(signal: AbortSignal): DriverError {
    if (!signal.aborted) throw new DriverError('Operation is not cancelled', 'INVALID_REQUEST')
    return timeoutOf(signal, DriverError.deadlineCode)
      ? new DriverError('Driver deadline exceeded', 'TIMEOUT')
      : new DriverError('Driver operation cancelled', 'ABORTED')
  }
}
