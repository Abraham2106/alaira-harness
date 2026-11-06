---
kind: upgrade-guide
description: "ACP children negotiating an unsupported protocol version now fail before session creation."
---

# ACP protocol negotiation

English | [中文](guide.zh.md)

## Change

`subagent-acp` checks the peer's negotiated `initialize.protocolVersion` against the mounted ACP SDK's `PROTOCOL_VERSION`. Previously the client proceeded to `session/new` without checking that response field. Incompatible versions now fail startup, clean up the private child process and send no task prompt. Native product versions and SDK package versions are not ACP protocol versions.

## Migration

Use a peer that negotiates the protocol version supported by the pinned SDK. A protocol upgrade requires updating and verifying the client and its fixtures; do not relabel an incompatible response or skip validation. Existing peers negotiating the supported version require no configuration changes. This check adds no authentication exchange or OS sandbox. Keep providers requiring unsupported authentication or unproven confinement unavailable until those integrations are verified.
