---
kind: upgrade-guide
description: "Self-improving Loader rows preserve execution backend and gate settings, with absent optional paths."
---

# Self-improving Loader configuration

English | [中文](guide.zh.md)

## Change

The service now forwards its complete validated host configuration. The Loader schema declares `evaluationDocker`, `evaluationGitExecutable` and `gateAblation`; these settings previously failed to reach campaign construction. Executable paths must be absolute and Docker images must use immutable SHA-256 IDs.

Absent optional paths and campaign identifiers remain absent instead of becoming empty strings. The owning host can therefore choose its workspace, profile directory and campaign ID. The source verifier resolves its TSX ESM hook independently of the caller's working directory; built workers continue to use plain Node.

## Migration

1. Omit optional `gitRoot`, `profilesDirectory` and `campaignId` when using defaults. Remove empty-string sentinels. Configure explicit workspace and durable paths for reproducible campaigns.
2. Put selected Docker/Git executables in the Loader row using absolute paths. Supply an immutable `sha256:…` Docker image ID. These settings do not install a runtime or certify OS confinement.
3. Preregister `gateAblation` flags with the experiment. C1/C4 intentionally omit gate criteria; a promotion under an ablation is not a full R1–R5 acceptance. Agents must not edit these host settings.
4. Preserve historical receipts. Rerun the relevant baseline under changed backend or gate settings rather than attributing old results to newly effective configuration. See the [service reference](../../../../packages/alaira/self-improving/README.md).
