---
description: "Explicit synthetic model and agent fixtures for testing cancellation, deadlines, registry cleanup and audit conformance without native resources."
kind: "package-reference"
---

# Synthetic driver fixtures

English | [中文](README.zh.md)

## Summary

Explicit test-only Cordis service `scriptedDrivers` creates and registers synthetic model/agent drivers. Its plugin fiber owns their disposal. No shipped profile includes it, and it performs no filesystem, network, subprocess or GPU operation.

## Scripts and lifecycle

Each invocation consumes one script step: bounded output followed by success, a typed provider failure, or waiting for its single composed signal. Scripts contain at most64 steps and256 output items per step. Exhaustion is an error. Agent fixtures preserve upstream owned handles and terminal results, with a typed failure distinguishing cancellation and timeout. Unsupported agent capabilities fail before consuming a step.

Resource counters report active operations, abort listeners, remaining steps and driver disposal calls. Driver disposal cancels pending operations and closes paused model iterators. Per-run disposal stops only its own agent execution. Repeated disposal joins the original cleanup.

## Conformance

The focused suite exercises discovery, text/tool-call blocks, partial failure, cancellation, deadlines, paused-consumer cleanup, duplicate/version rejection, unavailable registration after failed cleanup, and invalid stream completion. Agent requests use production Agent objects from the upstream testkit. These scripts are synthetic authored data, not recorded API traffic or evidence of native tool execution.

## Model Experience

### Synthetic requests

#### What the model sees

No real model is called. Tests receive scripted `StreamChunk` values or `AgentDriverResult` output.

#### Token effect

No real tokens are consumed; scripted usage is never a performance measurement.

#### KV Cache effect

None. No weights or native runtime are loaded.

## Known Limitations and Deferred Work

Fixtures cannot certify provider APIs, GPU isolation, latency, durable audit storage or OS sandboxing. Native adapter suites must supply independent evidence. Mounting this service is an explicit test action; it is not a fallback for an unavailable local or remote provider.
