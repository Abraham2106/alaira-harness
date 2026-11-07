# Developing Alaira Harness

English | [中文](development.zh.md)

Alaira is a derivative of DeepSeek Harness. The upstream architecture and package layout are retained; start with [architecture](../architecture.md) and the repository's `AGENTS.md` before editing packages. Public docs describe reproducible setup, not a developer's home directory or hardware.

## Setup

Install a Node version matching the root `package.json` engine constraint and the pnpm version in `packageManager`. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm run build
```

Build scripts may require native compiler tooling on the selected platform; see [upstream development](../development.md). Do not use `npx @deepseek-ai/dsh` to launch this fork: that installs the upstream product rather than the checked-out Alaira source.

## Local run

For an isolated development home, use these PowerShell commands from the repository root after building:

```powershell
$env:DSH_HOME = Join-Path (Get-Location) '.runtime/public-home'
$env:DSH_WORKSPACE_ROOT = Join-Path (Get-Location) '.runtime/workspace'
$env:DSH_TELEMETRY_MODE = 'DISABLED'
$env:DSH_TELEMETRY_DISABLED = '1'
New-Item -ItemType Directory -Force $env:DSH_HOME, $env:DSH_WORKSPACE_ROOT | Out-Null
pnpm run start:web --patch scripts/packaging/windows/defaults/cordis.patch.yml --host 127.0.0.1 --port 3080
```

The patch is ordinary Cordis configuration despite living next to Windows packaging sources. For shell-based setups, export the same environment variables as absolute paths and run the same pnpm command. The server prints a local authentication URL: keep its token private. Stop it with Ctrl+C. Run `pnpm run dev:web -- --help` for watcher options and pass the same explicit patch, host and port to the supported dev launcher; standalone Vite lacks the Harness backend.

The public patch uses workspace permissions and approvals, disables telemetry/session exports and API-key onboarding, and leaves device selection automatic. Existing home configuration is not overwritten. Local models do not need a cloud account; cloud providers are optional and require their own credentials. Downloading catalog metadata, runtimes and models requires network access; prepared local inference does not.

## Models and configuration

Open Settings > Local models to install an engine, choose storage, download weights or reference existing GGUF files. File references do not move or delete the originals. Choose a model in the chat and use Load; Unload releases the native model. Automatic loading is optional. Model metadata and available memory guide profiles; fit estimates are advisory.

The public default is `llamaDevice: auto`, not a named GPU. A deployment may override `llamaDevice` using the exact detected device name. Keep that override in an ignored home patch. QVAC defaults to CPU; GPU pinning and native support differ between engines. Do not infer support from a catalog listing alone.

Use `cordis.patch.yml` in the chosen home/profile for personal changes. Plugin configuration and validation live in `packages/host/local-models/src/index.ts`; public starting values live in `scripts/packaging/windows/defaults/cordis.patch.yml`. Patches replace a row's configuration: retain all required values when overriding a row. Do not commit generated profiles, hardware inventories, credentials, logs or model weights.

## Build and contribute

Use the scripts declared in root `package.json`; consult [testing](../testing.md) for focused checks. Report which checks ran, rather than treating previous evidence as proof of new code. Generated `lib`, web `dist`, Node dependencies and build caches stay untracked. [Windows packaging](../../scripts/packaging/windows/README.md) describes the separate tray installer.

Read [docs/project/UPSTREAM.md](../project/UPSTREAM.md) before moving upstream files or changing shared contracts. Keep model execution behind adapters, preserve MIT attribution, use generic fixtures and document provider/runtime limitations.
