# Alaira Harness

English | [中文](README.zh.md)

A local-first workspace for running, using and evaluating AI models. **Built on [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness)**, retaining its Cordis plugin architecture and original MIT attribution. Alaira adds local-model management, execution profiles and evaluation components to that foundation.

## Available today

- Browse a model marketplace, download weights, or reference GGUF files already on your computer.
- Select a model per chat and explicitly Load or Unload it; automatic loading is optional.
- Configure execution profiles using model metadata and available memory. Fit estimates remain advisory.
- Preview HTML/SVG chat artifacts with restricted rendering.
- Inspect runtime metrics and use opt-in driver, audit and deterministic-evaluation APIs.

Engine coverage and qualification differ. See [implementation status](docs/alaira/status.md) before relying on an optional backend or an experimental evaluation feature. No weights, credentials or native engine binaries are included. Prepared local inference needs no cloud account; initial downloads need internet, and optional cloud providers require their own credentials.

<a id="develop"></a>
<a id="run"></a>
<a id="run-from-source"></a>

## Develop and run

Use Node `>=24.9.0` and pnpm `11.28.5`. Native compiler requirements depend on platform; follow [development setup](docs/alaira/development.md).

```sh
git clone https://github.com/Abraham2106/alaira-harness.git
cd alaira-harness
pnpm install --frozen-lockfile
pnpm run build
```

After building, follow the [isolated local startup recipe](docs/alaira/development.md). It selects Alaira's public patch, a private home and a loopback listener. Open the authentication URL printed by the server; this protects local access and is not cloud registration. Installing the upstream npm CLI does not install this fork. See [Windows packaging](scripts/packaging/windows/README.md) for the separate installer sources.

## Configuration and privacy

Public defaults disable telemetry and session uploads and use workspace permissions with approvals. Personal GPU/model choices, credentials and storage preferences stay in local configuration. Existing installations keep their settings. [`.env.example`](.env.example) lists supported process variables; it is a reference, not an automatically loaded configuration file.

Read [docs/project/SAFETY.md](docs/project/SAFETY.md) before granting tools file or command access, and follow the [publication boundary](docs/alaira/publication.md). A local model still acts through the permissions granted to its harness.

## Self-improving harness

Alaira wraps DSH in an audited improvement loop (`alaira-core/` and `alaira/`). A campaign evaluates the active harness profile on development tasks. A proposer model then drafts one bounded change to prompts, skills or harness components, such as dropping inherited workspace context, narrowing the tool surface or shortening the system prompt. An independent evaluator applies the R1–R5 gate to promote the change or keep the active profile, and records each decision with its evidence.

Model traffic goes through a loopback egress gateway. DSH only receives a dummy key; the gateway holds the provider key (Vercel AI Gateway or OpenRouter) and forwards only requests that match the scope pinned from a local capture of the same evaluation. It refuses anything else, including local paths and credentials. The proposer uses its own gateway under the same rule.

**Status:** the loop runs end to end with a real model and has issued official decisions. So far they are rejections, and no profile has been promoted. Efficiency rounds have measured token savings on development tasks, but not yet faster runs or a held-out confirmation. Run results stay local and are not part of the repository. See the [roadmap](docs/alaira/roadmap.md) for what remains.

Check it offline, without a key or network access beyond loopback:

```sh
node --experimental-transform-types alaira-core/scripts/verify.mjs
ALAIRA_CAMPAIGN_REHEARSAL=1 sh alaira/campanas/dsh-api-v1/run.sh alaira/campanas/dsh-api-v1/mix-guarded-r1.json
```

A real campaign reads the provider key from an untracked `.env.local` (`AI_GATEWAY_API_KEY`, or `OPENROUTER_API_KEY` with `ALAIRA_PROVIDER=openrouter`).

## Repository and contribution

`packages/` contains plugins and libraries; `apps/` contains application carriers; `alaira-core/` and `alaira/` contain the improvement loop, its evaluation tools and task catalogs; `native/`, `python/` and `vendor/` retain their upstream roles. Start at the [documentation index](docs/README.md). Read [docs/project/CONTRIBUTING.md](docs/project/CONTRIBUTING.md), [testing](docs/testing.md) and [docs/project/UPSTREAM.md](docs/project/UPSTREAM.md) before contributing or integrating DSH changes. See [CHANGELOG.md](CHANGELOG.md) for Alaira's source changes.

## License

Derived from DeepSeek Harness, copyright DeepSeek, under the [MIT license](LICENSE). Preserve the original copyright and permission notice when redistributing. [Third-party notices](THIRD_PARTY_NOTICES.md) cover dependencies; engines and models retain their own licenses.
