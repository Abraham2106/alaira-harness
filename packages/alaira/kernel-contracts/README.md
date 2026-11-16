---
description: "Register versioned model and agent drivers over existing Harness protocols, with owned cleanup and conformance checks."
kind: "package-reference"
---

# Alaira kernel drivers

English | [中文](README.zh.md)

## Summary

Cordis service `alairaDrivers` owns discovery and registration of versioned model and agent drivers. The web bundle mounts it for local-engine integration; other profiles may opt in. Registration never loads a model, starts a child, connects a provider or grants tool permissions.

## Protocols and ownership

`ModelTokenMeter` observes the consumed stream without owning the driver. Its snapshot records total input/output tokens, model-call count and completeness. The final usage event covers one call; repeated usage events are not added together. Missing or invalid usage, failed streams or incomplete consumption leave a lower bound with `complete: false`. It never substitutes time for tokens.

`ModelDriver` reuses `LlmAdapter.stream/listModels/resolveModel`, including `GenerateOptions`, `StreamChunk` and `ToolSchema`. An optional `resolveNativeModelIdentity` readback can bind evaluation to verified artifact bytes, a provider manifest or provider-reported runtime metadata; it must not load weights. Missing readback remains route-only identity. `AgentDriver` reuses the upstream subagent request, parent Agent, capabilities and owned-run lifecycle. Its result adds an optional existing `LlmFailure` so a deadline remains distinguishable from caller cancellation without changing upstream stop reasons. Metadata carries API version1 and the implementation's identity; declarations alone do not prove backend compatibility.

The registering plugin attaches `registerModel` or `registerAgent` cleanup with `ctx.effect`. Duplicate identities within a driver kind fail. Cleanup is idempotent, waits for `driver.dispose()`, and removes the registration only after successful release. During cleanup, and after a cleanup failure, resolution fails and the identity remains reserved. This registry does not implement GPU scheduling or native residency.

Compose a caller signal and deadline through `dsh-timeout.deadline` using `DriverError.deadlineCode`, and dispose the deadline at the operation's end. Pass only its `signal` to the existing request. `DriverError.fromSignal` maps the winning deadline to `TIMEOUT` and caller cancellation to `ABORTED`, without exposing the caller's reason. Adapters remain responsible for stopping native work and awaiting resource release.

`RoutedModelDriver` binds one existing `llm` route to `ModelDriver`. It preserves the LLM middleware, request content, tool declarations, loop-request provenance and freezing while adding an owned cancellation signal. Wrong routes, pre-cancelled requests and calls after disposal fail before dispatch. Native identity resolution is route-bound and read-only. Disposal closes admission synchronously, cancels and joins its iterators, then invokes the optional provider-owned resource cleanup once. Cleanup failures remain unavailable. The helper owns no transport, model files or GPU policy; providers retain those responsibilities.

The success conformance helper rejects both error and cancelled terminal chunks; a terminal cancellation is not a successful provider run.

`RoutedAgentDriver` binds an existing one-shot provider to managed `SubagentRuntime.startActivation`, never raw `provider.start`. Mandatory trusted-host admission runs before each activation; provider identity is rechecked afterwards. The runtime retains exact-parent, capability, schema, depth, catalog and process checks. Results use caller delivery. Metadata/capability snapshots do not certify native version or confinement. This helper installs no provider or permission grant automatically.

The bridge composes cancellation with disposal, joins starts racing publication, and retains published owners until their memoized cleanup succeeds. Cancelled results carry a typed failure without the abort reason. Published cleanup failure, including cancellation before handle publication, keeps driver disposal failed so registry removal cannot certify release. Earlier runtime startup failures retain upstream's cleanup obligation. Completed results still require disposal; infrastructure rejections remain rejections. Version negotiation and qualified native admission remain deployment prerequisites; no shipped profile enables CLI execution through this helper.

## Tools, events and audit

Models emit upstream tool-call blocks; they do not execute host tools. Agent permissions remain the host's responsibility. `DriverTool` and `DriverSessionEvent` reuse upstream declarations without introducing persistence events. `DriverAuditRecord` and `DriverAuditSink` define content-free, host-authored invocation facts and a committed append obligation; this package does not implement a durable audit backend. Native engine/model/version/device facts must come from readback, not inference from a successful registration.

## Conformance

`src/conformance.ts` exercises discovery/resolution, complete streamed outcomes, owned agent-result cleanup and audit append-prefix preservation through a supplied writer/readback. Consumer suites must also exercise error, cancellation, deadline and disposal against their implementation. The synthetic suite lives in `packages/test-support/driver-fake`; passing it does not certify a real provider, durable storage or resource release on hardware.

## Model Experience

### Driver registration

#### What the model sees

Nothing. `DriverMetadata` stays host-side; requests and streamed outputs retain `GenerateOptions` and `StreamChunk`.

#### Token effect

None from registration or discovery.

#### KV Cache effect

None. Registration does not load or unload weights or change prompts.

## Known Limitations and Deferred Work

The service supplies no policy enforcement, GPU queue or persistent audit writer. Adapter bridges belong to their owning providers. Failed cleanup deliberately retains an unavailable registration; the owning backend must diagnose and recover its resources before it can safely be replaced. Conformance of llama.cpp, APIs and CLI adapters is established in their owning packages, not by these declarations.
