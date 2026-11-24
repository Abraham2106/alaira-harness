---
description: "Host-declared editable harness paths, immutable kernel checks and candidate diff admission."
kind: "package"
---

# Harness profile admission

English | [中文](README.zh.md)

## Host-owned policy

`HarnessProfileAdmission` loads the host's declared userland paths and checks kernel integrity when an integrity specification is available. A model cannot choose the policy. `admitHarnessEdit` validates proposed paths; `admitCandidateDiff` also validates the worktree and diff budgets. Paths beneath `kernel` and `partitions` remain forbidden even if listed as editable.

The local Web launcher supplies `ALAIRA_KERNEL_INTEGRITY_ROOT`. In this checkout, startup compares SHA-256 pins for the compiled CLI, bundle patches and Alaira runtime packages before the app proceeds. A test fixture may use its own explicit integrity list. These host pins detect artifact drift; they do not replace a signed or read-only deployment root.

## Package consumers

Candidate writers import `assertRelativePosixPrefix`, `pathWithinSurface` and `isForbiddenHarnessTouch` through the package entry. These helpers enforce portable relative paths and declared prefixes; filesystem containment and diff admission remain separate checks. Compiled consumers use that entry rather than loading another package's TypeScript sources.

Path admission does not grant process privileges or demonstrate OS confinement. Tool execution, partition isolation, promotion and rollback require their owning services and integrated evidence.
