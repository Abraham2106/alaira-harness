---
kind: package-reference
description: "Publish existing API routes as drivers and reject requests exceeding explicit estimated cost limits."
---

# Alaira API drivers

English | [中文](README.zh.md)

## Summary

Cordis service `alairaApiDrivers` publishes existing LLM routes through `alairaDrivers` and checks a configured estimated cost ceiling before generation. The web bundle mounts it; other profiles may opt in. It reuses provider adapters and credential handling. Registration and status inspection perform no network requests. It creates no account, payment, budget balance or reservation ledger.

## Configuration and admission

Mount beside `llm` and `alairaDrivers`. `providers` lists protected route ids, defaulting to `openrouter` and `deepseek-official`. `policies` defaults to an empty dictionary; a protected request without an exact provider/model policy fails before generation. Custom provider aliases must appear in `providers` to receive this guard.

Each model policy requires `inputMicroUsdPerMillion`, `outputMicroUsdPerMillion`, `maxEstimatedMicroUsd`, `maxOutputTokens`, `overheadTokens`, `validUntil` and `source`. Monetary fields are nonnegative safe integers in micro-USD; rates are per million tokens. There is no default tariff or monetary ceiling. `validUntil` is a canonical UTC ISO timestamp, and `source` is an owner-declared HTTPS reference, never fetched automatically. Use the highest applicable input/cache rate.

Requests need an explicit positive `maxTokens` within the policy. The input estimate counts serialized system/messages/tools/history bytes plus the configured framing allowance; it is not a tokenizer. Input estimate plus output limit must fit adapter-declared context. Cost arithmetic rounds up with integer arithmetic. Unknown or expired pricing, unknown context, unsupported media and excess estimates fail before generation. Frozen Harness requests remain unchanged.

Both ordinary `llm.stream` calls and published driver calls use the same guard. Drivers preserve upstream tools and chunks. Each bridge cancels and closes only its own iterators on disposal; the original provider retains adapter and credential ownership.

## Model Experience

### Request admission

#### What the model sees

Accepted `GenerateOptions` reach the existing provider without new prompt text or tool definitions. A rejected request produces a host diagnostic before generation.

#### Token effect

No added model tokens. The estimate describes a local admission decision, not measured provider usage or an invoice guarantee.

#### KV Cache effect

Accepted messages, order and tool history remain unchanged. The guard does not load local models or modify prompt caching.

## Known Limitations and Deferred Work

This guard supports text, reasoning history and tool calls; media pricing needs a separate implementation. Tariffs and framing allowances are supplied by the deployment owner and can differ from provider billing. Configure provider-side key limits when a billing limit is needed. There is no period budget, reservation or reconciliation. Other clients' account usage is outside this plugin. Loopback HTTP fixtures use real adapters with synthetic responses; they do not establish current cloud-provider availability or invoice accuracy. Live validation requires an authorized existing account and remains separate.
