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
  /** Overlay format version; only version 1 is accepted. */
  version: 1
  /** Unique content-free overlay identifier. */
  id: string
  /** Positive owner-assigned overlay revision. */
  revision: number
  /** Bounded content-free provenance label; not a prompt or credential. */
  source: string
  /** Exact existing provider route; no wildcard or fallback. */
  provider: string
  /** Exact provider-owned model identity. */
  model: string
  /** Requested admission preferences, bounded by immutable deployment policy. */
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
