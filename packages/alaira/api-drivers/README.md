---
kind: package-reference
description: "Publish existing API routes as drivers and reject requests exceeding explicit estimated cost limits."
---

# Alaira API drivers

English | [中文](README.zh.md)

## Summary

Cordis service `alairaApiDrivers` publishes existing LLM routes through `alairaDrivers` and checks a configured estimated cost ceiling before generation. The web bundle mounts it; other profiles may opt in. It reuses provider adapters and credential handling. Registration and status inspection perform no network requests. It creates no account, payment, budget balance or reservation ledger.

The `policies` field is editable in the existing Plugins configuration form and persists in the profile patch. A volatile update replaces the live tariff snapshot without recreating the driver; each new request reads and validates it. Invalid tariff values are rejected by the host configuration boundary. Credentials remain in the existing provider credential flow, outside this form.

## Configuration and admission

Mount beside `llm` and `alairaDrivers`. `providers` lists protected route ids, defaulting to `openrouter` and `deepseek-official`. `policies` defaults to an empty dictionary; a protected request without an exact provider/model policy fails before generation. Custom provider aliases must appear in `providers` to receive this guard.

Each model policy requires `inputMicroUsdPerMillion`, `outputMicroUsdPerMillion`, `maxEstimatedMicroUsd`, `maxOutputTokens`, `overheadTokens`, `validUntil` and `source`. Monetary fields are nonnegative safe integers in micro-USD; rates are per million tokens. There is no default tariff or monetary ceiling. `validUntil` is a canonical UTC ISO timestamp, and `source` is an owner-declared HTTPS reference, never fetched automatically. Use the highest applicable input/cache rate.

Requests need an explicit positive `maxTokens` within the policy. For agent requests to a protected route with a policy, the service fills a missing `maxTokens` with the policy's `maxOutputTokens` and lowers a larger one to it; direct `llm.stream` calls are not changed. The input estimate counts serialized system/messages/tools/history bytes plus the configured framing allowance; it is not a tokenizer. Input estimate plus output limit must fit adapter-declared context. Cost arithmetic rounds up with integer arithmetic. Unknown or expired pricing, unknown context, unsupported media and excess estimates fail before generation. Frozen Harness requests remain unchanged.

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

## Live validation utility

The repository-only `scripts/alaira-api-live-smoke.mjs` reads an explicitly supplied OpenRouter key from stdin, without terminal echo or command-line credentials. It selects a currently free text/tool model from the official catalog and uses synthetic input. Its `text`, `tools`, `cancel`, `agent` and `web` modes report different scopes: `agent` exercises the production AgentLoop and local audit; `web` launches the supported `dsh web` profile in a temporary home and drives its authenticated Gateway/SessionController over HTTP. The web mode permits only a harmless echo tool, disables telemetry/session uploads and limits model calls. It does not drive browser clicks, verify DeepSeek official/OpenCode credentials or prove provider-side compute stops after client cancellation. Reports omit keys, prompts and session content. Built package artifacts must match the source before running; a stale SessionController bundle can omit the admission hook and correctly cause tool denial. No utility mounts Remote Control or changes the user's home.
