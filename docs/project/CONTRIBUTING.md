# Contributing

English | [中文](CONTRIBUTING.zh.md)

Alaira Harness retains the architecture and MIT attribution of DeepSeek Harness. Read [development setup](../alaira/development.md), [architecture](../architecture.md) and applicable `AGENTS.md` instructions before making changes.

Keep changes focused. Use existing Cordis extension points, brand slots and adapters rather than changing the agent loop for product-specific behavior. Preserve the upstream directory layout and internal package identifiers; follow [docs/project/UPSTREAM.md](UPSTREAM.md) when integrating original-project changes.

Use generic fixtures. Do not submit account credentials, device identifiers, personal file paths, model weights, session transcripts or build payloads. Personal permissions, GPU choices and storage settings belong outside Git. See the [publication boundary](../alaira/publication.md).

Build affected packages and run focused checks appropriate to the change under the [testing policy](../testing.md). State the commands run and limitations in the change description. Changes to native engines require evidence for the relevant hardware and format; catalog metadata alone does not prove inference support. Keep public setup and configuration documentation current.

Do not change telemetry/session-upload defaults or introduce a required cloud account for local inference. Preserve license notices and document third-party runtime and model requirements. Submit Alaira changes to [Abraham2106/alaira-harness](https://github.com/Abraham2106/alaira-harness), not to upstream automatically.
