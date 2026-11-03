---
kind: upgrade-guide
description: "Web-profile API calls now require an explicit estimated request-cost policy for protected routes."
---

# Explicit API request-cost policies

English | [中文](guide.zh.md)

## Change

The web bundle mounts `alaira-api-drivers`. Requests to protected routes, initially `openrouter` and `deepseek-official`, now require an exact provider/model tariff and an explicit output limit before generation. Previously these routes could run without this guard. The ceiling applies to a local estimate, not the provider's final invoice; it creates no reservations or period balances.

## Migration

1. Configure the `alaira-api-drivers` row in your Cordis patch. Set `providers` to the route ids you protect, including custom aliases, and add their exact model ids under `policies`.
2. Supply every [request-policy field](../../../../packages/alaira/api-drivers/README.md), using current owner-verified pricing, a source reference, an expiration and a chosen per-request ceiling. The plugin supplies no monetary defaults.
3. Keep the model request's explicit `maxTokens` within `maxOutputTokens`. Unknown context, missing or expired tariffs and excess estimates reject before generation. `alairaApiDrivers.status()` inspects configured declarations without contacting a provider. Live validation still requires an authorized existing account.
