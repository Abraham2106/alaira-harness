---
kind: upgrade-guide
description: "Custom local-model compositions now require the Alaira driver registry and native applied-context readback."
---

# Local models require the driver registry

English | [中文](guide.zh.md)

## Change

`@deepseek-ai/dsh-host-local-models` now injects `alairaDrivers`. Previously, custom Cordis compositions could mount the local-model plugin without this service. The shipped web bundle includes the new registry row and dependency.

llama.cpp residency confirmation also requires `default_generation_settings.n_ctx` from authenticated `/props`. A missing or invalid applied context now prevents a ready state; requested flags no longer substitute for native readback.

## Migration

1. For a custom composition, include `@deepseek-ai/dsh-alaira-kernel-contracts` in the manifest that resolves its plugins. Mount a row with id `alaira-drivers` and name `@deepseek-ai/dsh-alaira-kernel-contracts` in the same Cordis entry array as the local-model plugin. The shipped web bundle already does this.
2. If using a custom llama.cpp runtime, ensure its `/props` response includes `is_sleeping` and `default_generation_settings.n_ctx`. Keep the endpoint on authenticated loopback. The managed runtime used by the native smoke provides these fields.
3. Open a local-model chat, Load its model and then Unload it. Inventory includes the registered bridge under `drivers`; loaded engine status reports `contextWindowSource: native`. No model files or Session logs require migration.
