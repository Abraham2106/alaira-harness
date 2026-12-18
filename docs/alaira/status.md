# Implementation status

English | [中文](status.zh.md)

This page describes the available source, not a guarantee that every model, engine or operating system has passed native conformance. The [research roadmap](roadmap.md) is a separate future objective.

## User-facing features

| Area | Current behavior and limits |
| --- | --- |
| Model library and marketplace | Online catalog, downloads, pause/resume, digest verification and references to existing local GGUF weights. Formats and engine compatibility vary. |
| Chat residency | Per-chat model selection and explicit Load/Unload. Optional automatic loading, serialized model operations and idle behavior reuse the engine lifecycle. |
| Execution profiles | Model metadata and hardware/memory estimates guide settings; estimates are advisory. A requested context is distinct from native readback. |
| Artifacts | Restricted HTML/SVG previews in chat, rather than arbitrary browser code execution. |
| Metrics | Native/host timing observations and device/system memory readings. Host first output is not necessarily native TTFT; whole-device VRAM is not per-process accounting. |
| Privacy | The public patch disables telemetry/session uploads and uses workspace permissions with approvals. Existing user settings are not overwritten. |

## Engines and developer APIs

llama.cpp has a managed native lifecycle, optional named-device selection and participating-instance ownership records. This does not establish a global GPU queue across every engine/home or automatic crash reconciliation. Ollama and QVAC adapters remain dependent on their native runtime/SDK; QVAC lifecycle qualification is incomplete. LM Studio is an optional external application integration and is not installed automatically. A catalog entry is not compatibility evidence.

The source includes ModelDriver/AgentDriver contracts, model-route bridges, policy and append-only audit components. CLI protocol wrappers and fixtures do not certify every third-party CLI's permissions, accounts or OS confinement. Unavailable or unqualified execution must not be presented as a working backend.

The task-suite library supplies deterministic verifiers, isolated CPU script execution, durable CPU-run state and opt-in model mediation for text and in-memory file tasks. These are explicit host APIs, not a complete evaluation page or unrestricted agent session. Generic Git-artifact verification exists; native Git-capture integration is still work in progress outside this publication branch. No aggregate native-model baseline is claimed.

## Self-improvement loop

The Alaira core (`alaira-core/`) runs bounded campaigns through the audited DSH SDK runtime. A proposer edits an allowlisted userland profile: prompts, and skills when the harness profile enables them. The evaluator measures held-in and held-out partitions, and a fixed gate (R1–R5) promotes or rejects each candidate in an append-only ledger with versioned profiles and rollback. Sealed checkpoints keep a durable evaluation budget outside the proposer and the gate. Each evaluation reaches its provider only through a loopback egress gateway, carries a policy audit and may stop at a per-task input-token budget. No campaign with real inference has promoted a profile yet.

## Pending work

Complete cross-engine lifecycle/conformance evidence, durable GPU recovery and scheduling, reproducible multi-task evaluation, configuration/context coverage and evaluation UI. Remote Control remains deferred. Evidence that the loop improves a profile with real inference, local-model campaigns and an evaluation UI remain open; the [research objective](roadmap.md) describes the target.
