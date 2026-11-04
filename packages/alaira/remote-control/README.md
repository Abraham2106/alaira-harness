---
kind: package-reference
description: "Configure an optional direct Tailscale HTTP carrier with a dedicated expiring token and exact node/session grants."
---

# Alaira Remote Control

English | [中文](README.zh.md)

## Summary

Expose the existing shared Connection API on a separate, verified Tailscale IPv4 address. Admission requires a dedicated token and a stable node identity reported by the local daemon. This optional plugin is absent from shipped profiles and disabled by default. Host-issued leases now bind verified callers to permitted sessions; native tool confinement, product Gateway validation and a real two-device tailnet validation remain pending. This component alone is not a complete Remote Control feature.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>

## Use this package

Mount the default service export as an explicit Cordis plugin row. An omitted config keeps `enabled: false` and opens no listener. Enabling requires an absolute trusted Tailscale executable, an exact assigned IPv4 address and the existing Connection, RemoteAccess, credential, local subprocess, audit and tool-policy services. The shared API must retain its Gateway authorization. No account is created and no Tailscale installer, Serve or Funnel command is run.

Each `grants` item declares `node` (daemon stable node ID), `sessions` (exact existing session IDs) and `actions` (exact namespace/method endpoints). Grants confer no global resource access. `port: 0` selects an available port; `origin` becomes available only after binding and exact socket-address readback. IPv6 is currently unsupported. Browser Origin requests are rejected: this carrier currently serves authenticated native HTTP callers, not the browser UI or WebSocket streams.

The dedicated credential reference defaults to `ALAIRA_REMOTE_CONTROL_TOKEN` and must remain in the `ALAIRA_REMOTE_CONTROL_` namespace. Activation generates a fresh random token into the host credential store. It never returns the secret through RPC, status or audit. Host-only `rotateToken()` replaces it and disconnects old callers; `revoke()` invalidates it, closes the listener and cancels owned Peers. TTL defaults to 900000 ms. A retained store value is unusable after revocation, and a new instance rotates before listening. Store confidentiality remains the credential provider's responsibility.

<a id="understand-the-implementation"></a>

## Understand the implementation

Requests use `Authorization: Bearer <token>` and the exact bound Host header. The credential is re-resolved per request; replacing/removing its stored value rejects the old token. Identity comes exclusively from the direct socket source and `tailscale whois --json`; forwarded identity headers are ignored. A running native daemon must confirm the listener address through `tailscale status --json`. Queries use the local managed subprocess provider, bounded output and deadlines; a failed or unreaped query denies admission. The global attempt bucket, concurrent connections and request bodies are bounded by config. Audit admission must commit before dispatch; bodies, credentials, raw node IDs and paths are not recorded.

## Model Experience

### Remote carrier

#### What the model sees

No new model-visible content, tools or origin-setting argument. A registered host admission provider accepts only this carrier's live Peer, explicit session/prompt grant and current stored token. Its lease lasts for the token lifetime rather than one HTTP response and is invalidated by rotation/revocation. It does not silently replace a different actor/origin already bound to the chat. Tools remain denied until a native confinement provider can certify each call.

#### Token effect

No new prompts or tool schemas.

#### KV Cache effect

No model loads, prompt rewriting or KV-cache changes.

## Known Limitations and Deferred Work

Local tests use synthetic daemon/credential providers and loopback sockets; they do not prove tailnet reachability or product Gateway dispatch. Native tool confinement and its dangerous-tool approval integration, descendant admission, approved chat transfer, UI handoff, WebSocket streams and complete rejection/lifecycle audit coverage remain pending. Revocation requests agent cancellation, but RC teardown does not yet explicitly await every background agent's quiescence. This carrier records node-admission decisions; ToolPolicy records session/tool decisions. An unavailable policy or ledger must not be replaced with owner access. The host configuration, executable and credential store are trusted boundaries. Direct HTTP relies on Tailscale transport encryption and never binds LAN/wildcard addresses; no public-network security claim is made.
