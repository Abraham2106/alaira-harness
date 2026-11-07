# Alaira drivers

The optional [context policy](../../packages/alaira/context-policy/README.md) enforces exact-route byte, estimated input and output budgets through existing Agent/LLM events. `ContextOverlay` and `ContextPolicySnapshot` are declared in its `src/types.ts`; deployment limits can only lower editable preferences, and unknown backend capacity stays unknown. Output caps enter the durable request header before dispatch. This does not activate compaction/spill, grant tools or resize native context.

English | [中文](alaira-drivers.zh.md)

The local engine scheduler orders in-process native operations with a five-second preference for explicit user work over recent automatic preparation. It preserves active ownership, promotes an already queued matching llama.cpp preparation on explicit Load, and lets old background work precede new user arrivals. Cancelled waiters do not release other owners. This policy does not persist GPU ownership, authorize takeover or prove native unload; durable fencing and resource readback remain separate work.

The optional [kernel-contracts](../../packages/alaira/kernel-contracts/README.md) service exposes `ctx.alairaDrivers`. It registers versioned implementations and reports declarations without probing or starting backends. Model operations reuse [LLM streaming](llm-streaming.md); delegated runs reuse the [subagent](../../packages/subagent/subagent/README.md) request and ownership protocol. Driver types are declared in `packages/alaira/kernel-contracts/src/types.ts`; they do not introduce a parallel message or session format.

The registering plugin owns its returned disposer through `ctx.effect`. Resolution fails while cleanup is in progress or has failed, and the identity remains reserved until cleanup succeeds. Metadata does not certify native readiness or grant filesystem, network or tool permissions. Native resource owners and the tool execution pipeline retain those responsibilities.

Driver audit inputs contain host-assigned invocation/session/driver identities, admission origin, phase, time and native readback facts. The sink's append promise represents a committed write. Storage, authenticated principal binding, tool approval and retention belong to the host audit implementation. Drivers do not receive authority to forge audit, policy or verification decisions through this declaration.

Conformance helpers check streamed completion, owned agent-result disposal and audit append-prefix preservation. [Synthetic fixtures](../../packages/test-support/driver-fake/README.md) exercise failure and cleanup paths without native resources. Hardware, provider, OS confinement and durable-storage claims require their owning implementation's independent evidence.

The [API-driver service](../../packages/alaira/api-drivers/README.md) publishes existing provider routes through the same model protocol. Its guard checks explicit estimated per-request costs on protected `llm.stream` calls; tariffs are deployment declarations. Provider adapters retain credentials and transport ownership, while each bridge owns cancellation and iterator cleanup. Registration and status inspection make no provider requests. These checks do not certify a provider invoice or replace live provider evidence.

The host-only [audit service](../../packages/alaira/audit/README.md) stores strict `AuditFact` observations in versioned `AuditRecord` envelopes. It is independent of Session formats and network telemetry. Callers await committed writes before publishing privileged decisions; principal binding and tool integration remain with admission/policy owners. Its retained hash chain detects internal corruption, without claiming protection against replacement of the whole database by a privileged host actor.

The opt-in [tool-policy service](../../packages/alaira/tool-policy/README.md) connects host prompt admission to audit facts and the existing monotonic tool guard. Unbound sessions and unclassified tools fail closed. Host-only `SessionAdmission` providers issue ephemeral `SessionAuthority` leases for non-owner callers; durable actor/origin bindings never restore executable leases. `ToolEffect` classifies calls but does not certify confinement. Authorization is rechecked after approval and before dispatch, and withdrawal cancels active work. Remote side effects require explicit approval; non-local administration and evaluation network/process execution are forbidden. Native confinement providers, evaluation admission and shipped-profile deployment remain pending.

The optional [Remote Control carrier](../../packages/alaira/remote-control/README.md) binds a separate Tailscale IPv4 listener only after local-daemon verification. It combines a dedicated expiring credential, socket-derived node identity, exact session/endpoint grants and committed admission audit. Its host provider issues prompt leases only to live carrier-owned Peers and revokes them on token rotation/expiry; it deliberately authorizes no tools without a native confinement implementation. It reuses Connection's HTTP bridge and the audited tool policy. Local fixtures do not certify product Gateway dispatch, tailnet reachability or OS confinement.

`AuditStatus` (declared in `packages/alaira/audit/src/types.ts`) reports verified record count, capacity, remaining space, chain head and operation IDs requiring reconciliation. Only trusted host consumers can query status or export a flushed JSONL snapshot; exports never delete retained records. Tool policy observes model streams with content-free correlated decisions and outcomes, using live Agent attribution. A missing terminal outcome remains unavailable rather than successful.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxalairaapidrivers--apidrivers"></a>

### `ctx.alairaApiDrivers` — `ApiDrivers`

Tariffs are explicit deployment configuration; a missing or expired tariff never authorizes a request.

```ts cordis-catalog
/** Inspect declarations without resolving credentials, loading catalogs or making network requests.
 * @returns Protected routes, registration facts and the count of explicitly configured model tariffs.
 */
status():{ provider:string;adapterRegistered:boolean;configuredModels:number }[]
```

Source: [`packages/alaira/api-drivers/src/index.ts`](../../packages/alaira/api-drivers/src/index.ts)

<a id="ctxalairaaudit--audit"></a>

### `ctx.alairaAudit` — `Audit`

Host-only audit capability; no remote RPC, tool or network exporter is registered.

```ts cordis-catalog
/**
 * Commit a host observation before returning authorization or an outcome.
 * @param fact Strict observation without prompt, arguments, credentials or file content.
 * @returns Committed envelope; failures propagate to the calling operation.
 */
async append(fact:AuditFact):Promise<AuditRecord>

/**
 * Read and verify the retained log through the host capability.
 * @returns Ordered detached records; corruption fails without deleting evidence.
 */
async read():Promise<AuditRecord[]>

/** Inspect capacity and unfinished effects without replaying them or modifying historical facts.
 * @returns Verified chain head and operations requiring host reconciliation; admission grants are not actions.
 */
async status():Promise<AuditStatus>

/** Export one verified snapshot beside the database through the trusted host capability only.
 * @param name New basename ending in .jsonl; existing files are never overwritten.
 * @returns Snapshot count and checksum after flush; no live records are removed or rotated.
 */
async exportSnapshot(name:string):Promise<{ records:number;sha256:string }>
```

Source: [`packages/alaira/audit/src/index.ts`](../../packages/alaira/audit/src/index.ts)

<a id="ctxalairacontextpolicy--contextpolicy"></a>

### `ctx.alairaContextPolicy` — `ContextPolicy`

Deployment bounds are fixed; the existing settings editor owns durable, atomic overlay changes.

```ts cordis-catalog
/** Resolve an exact profile against current adapter metadata, without initiating generation.
 * @param provider Existing provider route; unconfigured routes pass through unchanged.
 * @param model Exact model id, never a fallback or wildcard.
 * @param signal Cancellation for adapter-owned metadata resolution.
 * @returns Current preferences, hash, applied bounds and known/unknown window; no transcript content.
 */
async inspect(provider: string, model: string, signal?: AbortSignal): Promise<ContextPolicySnapshot | null>
```

Source: [`packages/alaira/context-policy/src/index.ts`](../../packages/alaira/context-policy/src/index.ts)

<a id="ctxalairadrivers--driverregistry"></a>

### `ctx.alairaDrivers` — `DriverRegistry`

Drivers remain reserved and unavailable if their cleanup cannot confirm resource release.

```ts cordis-catalog
/**
 * Register one model driver; the owning plugin attaches the returned cleanup with `ctx.effect`.
 * @param driver Existing adapter operations plus versioned identity and disposal.
 * @returns Idempotent cleanup that removes the entry only after owned resources are released.
 */
registerModel(driver: ModelDriver): () => Promise<void>

/**
 * Register one agent driver without starting a task.
 * @param driver Upstream subagent operations plus versioned identity and disposal.
 * @returns Idempotent cleanup to attach to the registering plugin's fiber.
 */
registerAgent(driver: AgentDriver): () => Promise<void>

/**
 * Resolve an available model driver, without loading it.
 * @param id Host registry identity.
 * @returns Registered implementation; absent or disposing registrations fail visibly.
 */
model(id: DriverId): ModelDriver

/**
 * Resolve an available agent driver, without starting a process.
 * @param id Host registry identity.
 * @returns Registered implementation; no fallback provider is selected.
 */
agent(id: DriverId): AgentDriver

/**
 * Enumerate declarations without invoking any native inventory or credential provider.
 * @returns Detached metadata and registration cleanup state; these are not native readiness claims.
 */
list(): { metadata: DriverMetadata; disposing: boolean }[]
```

Source: [`packages/alaira/kernel-contracts/src/index.ts`](../../packages/alaira/kernel-contracts/src/index.ts)

<a id="ctxalairaremotecontrol--remotecontrol"></a>

### `ctx.alairaRemoteControl` — `RemoteControl`

Independent listener; no local browser credential, forwarded identity or owner principal is accepted.

```ts cordis-catalog
/**
 * Replace the dedicated host credential and disconnect every old Peer/socket.
 * The secret is available only through the injected host credential store, never in this result.
 */
async rotateToken():Promise<void>

/** Stop admission, invalidate the token, close listener and cancel all owned Peer scopes. */
async revoke():Promise<void>
```

Source: [`packages/alaira/remote-control/src/index.ts`](../../packages/alaira/remote-control/src/index.ts)

<a id="ctxalairatoolpolicy--toolpolicy"></a>

### `ctx.alairaToolPolicy` — `ToolPolicy`

No unbound session inherits local authority; the registry guard is final after extensible approval policy.

```ts cordis-catalog
/**
 * Register one non-owner host admission provider in the calling plugin's fiber.
 * @param kind - exact principal kind; owner and duplicate providers are forbidden.
 * @param resolve - validates transport identity and returns ephemeral scoped authority.
 * @returns disposer withdrawing the provider and invalidating its retained leases.
 */
registerAdmission(kind:string,resolve:SessionAdmission):()=>void
```

Source: [`packages/alaira/tool-policy/src/index.ts`](../../packages/alaira/tool-policy/src/index.ts)

<a id="ctxscripteddrivers--scripteddrivers"></a>

### `ctx.scriptedDrivers` — `ScriptedDrivers`

Creates synthetic drivers and binds their registration/cleanup to the fixture plugin's fiber.

```ts cordis-catalog
/**
 * Create and register one model fixture, without running it.
 * @param id Unique test registry identity and provider route.
 * @param script Bounded synthetic output and termination steps.
 * @returns Fixture with observable resource counters.
 */
model(id: DriverId, script: readonly ScriptStep<StreamChunk>[]): ScriptedModelDriver

/**
 * Create and register one agent fixture, without starting a turn.
 * @param id Unique test registry identity and provider route.
 * @param script Bounded synthetic output and termination steps.
 * @returns Fixture preserving owned-run disposal and upstream result semantics.
 */
agent(id: DriverId, script: readonly ScriptStep<ContentBlock>[]): ScriptedAgentDriver
```

Types: [ContentBlock](llm-streaming.md) · [StreamChunk](llm-streaming.md)

Source: [`packages/test-support/driver-fake/src/index.ts`](../../packages/test-support/driver-fake/src/index.ts)
<!-- END GENERATED cordis-surface -->
