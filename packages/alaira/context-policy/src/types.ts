/** Owner-configured context limits; none changes native model allocation. */
export interface ContextLimits {
  /** Complete serialized system/messages/tools/history envelope, in UTF-8 bytes. */
  maxInputBytes: number
  /** Shared text-density estimate over that envelope; not exact tokenizer usage. */
  maxEstimatedInputTokens: number
  /** Upper bound on the recorded generation cap. */
  maxOutputTokens: number
}

/** Content-free, exact-route context preferences stored in the deployment profile patch. */
export interface ContextOverlay {
  version: 1
  id: string
  revision: number
  source: string
  provider: string
  model: string
  limits: ContextLimits
}

/** Requested and actually enforced admission settings; backend capacity can remain unknown. */
export interface ContextPolicySnapshot {
  overlay: ContextOverlay
  sha256: string
  applied: ContextLimits
  backendWindow: number | 'unknown'
  sources: Record<keyof ContextLimits, 'profile' | 'deployment' | 'backend'>
}
