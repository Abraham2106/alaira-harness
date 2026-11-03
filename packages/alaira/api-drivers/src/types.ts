/** Explicit USD tariff and request ceiling for one exact remote model id. */
export interface RequestPolicy {
  /** Integer micro-USD per million input tokens; choose the highest applicable cache/input rate. */
  inputMicroUsdPerMillion: number
  /** Integer micro-USD per million output tokens, including billed reasoning. */
  outputMicroUsdPerMillion: number
  /** Integer micro-USD ceiling for this request's estimate; not an invoice guarantee. */
  maxEstimatedMicroUsd: number
  /** Explicit maximum for the request's output-token setting. */
  maxOutputTokens: number
  /** Additional estimated input tokens for provider framing beyond serialized request bytes. */
  overheadTokens: number
  /** UTC ISO8601 tariff expiration; expired estimates cannot authorize requests. */
  validUntil: string
  /** HTTPS source declared by the deployment owner; no source is fetched automatically. */
  source: string
}
/** Deployment-owned guards; no monetary limit or tariff is invented by the plugin. */
export interface ApiDriversConfig {
  /** Provider route ids whose requests require an explicit per-model policy. */
  providers: string[]
  /** Provider → exact model id → explicit tariff and ceiling. */
  policies: Record<string, Record<string, RequestPolicy>>
}
/** Host-only preflight facts; never contains prompts, tools, credentials or request bodies. */
export interface RequestEstimate {
  /** Input estimate from serialized request bytes plus configured framing allowance. */
  inputTokens: number
  /** Explicit output limit requested by the caller. */
  outputTokens: number
  /** Rounded-up integer micro-USD estimate. */
  microUsd: number
  /** Deployment-declared pricing provenance. */
  source: string
}
