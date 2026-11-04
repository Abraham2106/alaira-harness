---
kind: package-reference
description: "Bind prompt admission to host identity and require audited authorization before tool execution."
---

# Alaira tool policy

English | [中文](README.zh.md)

## Summary

Optional Cordis service `alairaToolPolicy` joins Session Controller's host admission hook, the real tool pipeline and local audit storage. Sessions without recorded host admission cannot execute tools. It adds a final monotonic guard after extensible approvals, so another pre-execute listener cannot force an unaudited call through. It is not mounted by shipped profiles yet; remote/evaluation execution and deployment integration remain pending.

## Admission and decisions

Configuration requires a `revision` identifier and `classes`, mapping exact tool names to `read-only`, `workspace-write`, `network`, `process` or `admin`. There is no automatic classification or permissive fallback. Unclassified tools fail before their body. For authenticated local-owner sessions, existing tool and approval policies remain authoritative; a class does not itself grant filesystem or network access.

The `api-session/admit-prompt` waterfall receives the Gateway's in-process invocation, not a prompt field. This implementation admits the authenticated owner principal as local host authority. This classification denotes ownership authority, not proof of a loopback transport. Non-owner invocations remain rejected until RC transport/confinement admission is implemented. Internal callers without a host invocation are rejected by this mounted policy. No Remote setter for origin exists.

Admission appends an audit fact before queueing and reconstructs bindings from retained facts at startup. Conflicting actor/origin records reject recovery. A session's authority is not implicitly replaced. No new Session persistence event is introduced. The audit directory remains a trusted host boundary; a privileged actor who can rewrite that database can replace these bindings.

Pre-execute awaits the audit decision, then the existing approval service resolves any `ask`. Approval and its result are correlated with the operation. The final registry guard checks the current binding and an internal digest of the exact tool arguments. The digest is never persisted. Around-dispatch awaits the outcome append before returning. Audit errors stop authorization and quarantine subsequent calls; they cannot undo a side effect that completed before a later outcome-write failure. Such an operation retains an incomplete decision for reconciliation.

## Model Experience

### Tool admission

#### What the model sees

Existing tool schemas and messages remain unchanged. Rejected `ToolExecution` calls produce host denial results; no audit facts or principal credentials enter model prompts.

#### Token effect

No new prompts or tool schemas. Denial results and the existing approval behavior retain their upstream token effects.

#### KV Cache effect

No prompt rewriting, message reordering or model loading. Retained authority is host audit state, independent of KV cache.

## Known Limitations and Deferred Work

Non-local tools are deliberately unavailable in this partial implementation; G1 is not satisfied. There is no Tailscale authentication, remote permission matrix, OS-confinement validation or evaluation admission here. A local-owner principal is not a network-location proof. The shipped web profile has not enabled this plugin or a complete tool-class inventory. Rejected calls that never reach pre-execute, and a trusted plugin short-circuiting before this listener, can be denied by the monotonic guard without a new audit fact; full denial coverage remains pending. Trusted host plugins can execute code outside the tools pipeline and are outside this guard's authority. Descendant/subagent admission, retention maintenance, approved-session transfer and RC actor binding require explicit integration. Policy readback is never a substitute for native sandbox enforcement.
