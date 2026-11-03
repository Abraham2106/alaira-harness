# Alaira Harness

English | [中文](README.zh.md)

Alaira Harness is a local-model coding agent application derived from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), using its Cordis plugin architecture. The interface uses Alaira branding; original MIT attribution and internal package names are preserved.

## Local models

- Browse the online model catalog, download weights or reference GGUF files already on disk.
- Manage models through llama.cpp, Ollama and QVAC adapters. Support depends on the engine, format, native SDK and hardware; a catalog entry is not a compatibility guarantee.
- Select a model per chat and explicitly Load or Unload it. Automatic loading is optional.
- Generate execution profiles from model metadata and available memory. Fit estimates are advisory.

Prepared local inference does not require a cloud account. Initial catalog access and runtime/model downloads require internet. No model weights or API keys are included. Each model and engine retains its own license.

## Develop

Use a Node version supported by `package.json` and the pnpm version declared in `packageManager`. Run `pnpm install --frozen-lockfile` and `pnpm run build` from this checkout.

Follow [development and local startup](docs/alaira/development.md) to run this checkout with isolated data and the public product patch. Installing the upstream npm CLI does not install Alaira. See [Windows packaging](scripts/packaging/windows/README.md) for the separate tray installer sources.

## Configuration and privacy

The public product patch disables telemetry and session uploads, uses workspace permissions with approvals, and selects devices automatically. GPU selection, model choices, credentials and storage preferences belong in the user’s local configuration. Existing installations retain their settings during updates.

Review the [safety notice](SAFETY.md) before granting tools access to files or commands. Do not commit model weights, session logs, credentials or generated profiles; see the [publication boundary](docs/alaira/publication.md).

## Contribute and maintain

Read [CONTRIBUTING.md](CONTRIBUTING.md), [architecture](docs/architecture.md) and [UPSTREAM.md](UPSTREAM.md). The original layout is retained to make future upstream integrations manageable. APIs remain pre-stable; upstream changes and native SDK upgrades require review.

## License

Derived from DeepSeek Harness, copyright DeepSeek, under the [MIT license](LICENSE). Preserve this attribution when redistributing. See [third-party notices](THIRD_PARTY_NOTICES.md) for dependency notices.
