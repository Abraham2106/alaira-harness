---
kind: package-reference
description: "Apply owner-selected context budgets without rewriting frozen agent requests."
---

# Alaira context policy

English | [中文](README.zh.md)

## Summary

Optional service `alairaContextPolicy` applies exact-provider/model context preferences over the existing `agent/request` and `llm/stream` events. It changes no native allocation, prompt text, tools, permissions or historical session data. Profiles without this plugin or without a matching overlay retain their existing behavior.

## Configuration

Mount `@deepseek-ai/dsh-alaira-context-policy` beside `llm`. Supply immutable `deployment` limits: `maxInputBytes`, `maxEstimatedInputTokens` and `maxOutputTokens`, all positive safe integers. These are explicit owner decisions; the package supplies no universal hardware budget. `overlays` defaults to an empty array and is editable through the existing Plugins settings form. Loader/config-editor owns persistence, revision conflicts and atomic rejection of invalid updates.

Each overlay requires `version: 1`, unique `id`, positive `revision`, content-free `source`, exact `provider`, exact `model`, and `limits` with the same three fields. At most 128 overlays are accepted. Unknown keys, duplicate identities/routes and invalid numbers reject the whole update. Compaction, spill, prompt replacement and permission settings are unsupported keys. Store no credentials or prompt text in identifiers.

`inspect(provider, model, signal)` returns the canonical overlay, its SHA-256, effective bounds and the source of each bound. Backend capacity remains `unknown` when the adapter does not report it. Identity and limits determine the hash; key order does not. Restoring a prior valid overlay through settings restores its policy and hash; removing it disables these additional checks without deleting history.

## Enforcement

The agent request waterfall caps output before the loop records its request header. Direct streaming callers must provide an explicit positive `maxTokens` within the active cap. Admission counts the complete serialized system/messages/tools/history envelope in UTF-8 bytes and uses the shared token-meter text-density estimator on that envelope. Its token count is an estimate, including serialization overhead; it is not a tokenizer or a guarantee that the native context fits. Known backend capacity also bounds estimated input plus output. Unsupported media fails before generation. Accepted requests remain unchanged and frozen loop requests retain their identity.

Deployment bounds can only lower profile preferences. Adapter window capacity can lower them further; it never enlarges deployment bounds. A profile changed during asynchronous metadata resolution rejects preparation and asks for retry. Already admitted calls keep their captured policy; edits do not retroactively rewrite completed runs. Cancellation propagates through metadata resolution and streaming. Disposing the owning fiber removes both listeners.

## Model Experience

### Context admission

#### What the model sees

Accepted prompts and tools are unchanged. The recorded output cap can be smaller. Rejections produce a host diagnostic before generation; no hidden truncation or injected policy prompt occurs.

#### Token effect

No added prompt tokens. Input admission uses an explicitly labeled local estimate; measured provider usage remains provider-owned.

#### KV Cache effect

No native context resize, model load or KV-cache replacement. Original message order and tool history are preserved.

## Known Limitations and Deferred Work

This package implements bounded request admission, not all of WP2.4. Compaction/spill activation, per-session disk quotas and secret redaction are not implemented here. Enabling those editable controls requires their real storage/backend guarantees first. It provides no exact tokenizer, media pricing, profile UI, experiment ledger or sandbox authority. Adapter metadata lookup can perform provider-owned I/O; it is not a passive inventory query. Native overflow remains the backend's responsibility. The supported web smoke uses a synthetic model with real Gateway, AgentLoop, settings persistence and durable request headers; it is not native inference evidence. The package is opt-in and does not alter the user's current app profile.
