---
kind: package-reference
description: "Bind prompt admission to host identity and require audited authorization before tool execution."
---

# Alaira tool policy

English | [中文](README.zh.md)

## Summary

Optional Cordis service `alairaToolPolicy` joins Session Controller's host admission hook, the real tool pipeline and local audit storage. Sessions without recorded host admission cannot execute tools. It adds a final monotonic guard after extensible approvals, so another pre-execute listener cannot force an unaudited call through. The web bundle declares it disabled beside local audit; a profile can enable both. Remote/evaluation confinement remains pending.

## Admission and decisions

Configuration requires a `revision` identifier and `classes`, mapping exact tool names to `read-only`, `workspace-write`, `network`, `process` or `admin`. There is no automatic classification or permissive fallback. Unclassified tools fail before their body. For authenticated local-owner sessions, existing tool and approval policies remain authoritative; a class does not itself grant filesystem or network access.

The `api-session/admit-prompt` waterfall receives the Gateway's in-process invocation, not a prompt field. The authenticated owner principal has local host authority, which does not prove a loopback transport. Non-owner kinds require a host-only `registerAdmission` provider: it validates the exact invocation and session and returns a `SessionAuthority` with an opaque actor, non-local origin, revocation signal, synchronous liveness check and asynchronous per-call authorization. No provider or unavailable authority means denial. Internal callers without a host invocation are rejected. No Remote setter for origin exists.

Admission serializes binding writes, appends audit before queueing and reconstructs actor/origin bindings from retained facts at startup. Conflicting actor/origin records reject recovery; existing local chats cannot silently become remote-owned chats. Executable non-local leases are ephemeral and never restored from audit. A new authenticated admission may renew the same actor's lease; an old lease's pending permits become invalid. Provider withdrawal, policy disposal and lease revocation cancel approval waits, running tool signals and the bound live agent through its existing cancellation API. Every non-local model request checks the current lease before dispatch. No new Session persistence event is introduced. The audit directory remains a trusted host boundary; a privileged actor who can rewrite that database can replace these bindings.

Pre-execute requires a non-local provider to confirm permission and actual confinement for the exact call; an effect label alone grants nothing. Non-local `admin` is forbidden; evaluation also forbids `process` and `network`. Remote writes, network and processes require an explicit approval even when existing pre-policy allows them. The upstream approval service remains authoritative: `never` rejects the request rather than skipping approval. Authorization is rechecked after approval, in the final monotonic guard and asynchronously immediately before dispatch. The guard also checks the binding, current lease and an internal digest of the exact arguments. The digest is never persisted. Around-dispatch awaits the outcome append; cancellation is distinct from failure. Audit errors quarantine subsequent calls but cannot undo completed side effects after a later outcome-write failure.

The awaited `tools/settled` observation records missing refusal outcomes even when an early final result skips pre/post policy. Independent final observers cannot short-circuit each other. It preserves existing operation identities, avoids duplicate committed outcomes and releases per-call permits. Audit failure makes completion fail and quarantines subsequent privileged calls.

Model streams observed through `llm/stream` also commit a decision before dispatch and a correlated terminal outcome. Route identifiers are hashed; prompts, responses and provider error messages are excluded. The live initiating Agent supplies attribution, never a request-supplied session ID. Unadmitted or expired non-local Agent requests fail closed. Agentless host calls are explicitly attributed as unknown. Error finish chunks are failures; an unterminated stream is unavailable and requires reconciliation. Middleware that short-circuits before this observer and trusted plugins outside the service are not covered.

Host consumers can read content-free reconciliation for a live evaluation through `readEvaluationAudit`, using the exact in-process lease admitted for that session. The result does not expose records, arguments or prompts. Reconciled records alone do not certify dispatch coverage or that the runtime has stopped. No SDK or remote method is registered by this API.

## Model Experience

Local in-process descendants inherit the admitted local parent's actor only when the live AgentRegistry confirms runtime ownership and the validated parent catalog contains a continuable edge to that exact child. Header lineage alone grants nothing. Admission is awaited before the child's model request or tool preflight and committed to audit. Remote/evaluation authority is never converted to local authority through this path; their descendants remain unavailable without an explicit provider. Existing delegated sandbox and approval restrictions remain authoritative.

### Tool admission

#### What the model sees

Existing tool schemas and messages remain unchanged. Rejected `ToolExecution` calls produce host denial results; no audit facts or principal credentials enter model prompts.

#### Token effect

No new prompts or tool schemas. Denial results and the existing approval behavior retain their upstream token effects.

#### KV Cache effect

No prompt rewriting, message reordering or model loading. Retained authority is host audit state, independent of KV cache.

## Known Limitations and Deferred Work

The RC carrier now supplies authenticated prompt leases but deliberately denies all tools until their native confinement provider is implemented. Tests of the authorization matrix use a synthetic provider and are not OS isolation evidence. No production evaluation admission provider exists. G1 remains open. A local-owner principal is not a network-location proof. The web bundle supplies an opt-in standard-tool class inventory. New or renamed extension tools require explicit classification. Trusted host plugins can execute code outside the pipeline and remain outside this guard's authority. Retention maintenance and approved-session transfer need explicit integration. Policy readback never substitutes for native sandbox enforcement.
