---
description: "Alaira package map for developers navigating driver registration and orchestration over upstream Harness services."
kind: "package-group"
---

# Alaira extensions

English | [中文](README.zh.md)

## Summary

This group owns optional Alaira orchestration over existing Harness services. It does not replace the upstream agent loop, LLM vocabulary, session persistence or tool executor.

| Package | Responsibility |
| --- | --- |
| [kernel-contracts](kernel-contracts/README.md) | Versioned driver declarations and Cordis-owned registration |
| [api-drivers](api-drivers/README.md) | Existing API routes with explicit estimated per-request cost admission |
| [context-policy](context-policy/README.md) | Opt-in exact-route context budgets before model dispatch |
| [audit](audit/README.md) | Host-owned append-only observations without transcript or telemetry export |
| [tool-policy](tool-policy/README.md) | Opt-in host admission and audited monotonic tool guards; non-local integration pending |
| [task-suite](task-suite/README.md) | Immutable synthetic task catalog and deterministic artifact verifiers |
| [harness-profile](harness-profile/README.md) | Host-declared editable paths and candidate diff admission |
| [proposer](proposer/README.md) | Explicit model/agent proposals from held-in failure evidence |
| [self-improving](self-improving/README.md) | Opt-in journaled candidate evaluation and profile transitions |
| [userland](userland/README.md) | Archived per-model revisions and disposable runtime snapshots |
| [gate](gate/README.md) | Fixed acceptance rules and host-owned verification marks |
| [experiment-ledger](experiment-ledger/README.md) | Bounded experiment records and atomic accepted-evaluation/mark pairs |
| [remote-control](remote-control/README.md) | Opt-in direct Tailscale carrier; remote prompt/tool integration pending |

The [driver subsystem](../../docs/subsystems/alaira-drivers.md) defines how these declarations relate to upstream models, subagents and host-owned audit. Synthetic providers belong to test-support and are excluded from shipped profiles.
