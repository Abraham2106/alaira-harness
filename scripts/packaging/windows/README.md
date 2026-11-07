# Windows packaging

English | [中文](README.zh.md)

This directory contains the source for the Alaira Windows tray launcher and NSIS installer. It does not use an existing Harness home, private patches, model files or a developer's runtime cache. The Electron application in `apps/desktop` is a separate upstream packaging path.

## Prerequisites

- Windows x64, the repository's supported Node and pnpm versions, .NET Framework's C# compiler and NSIS 3 on PATH.
- A completed repository build (`pnpm run build`) and current lockfile.
- An official Windows x64 Node distribution extracted into a dedicated directory.
- A dedicated QVAC dependency directory installed with `npm install --prefix <directory> --ignore-scripts @qvac/sdk@0.22.0`. Set the environment variable below to its `node_modules`. Preserve the supplied dependency licenses. QVAC compatibility remains dependent on its native SDK.

From the repository root in PowerShell:

```powershell
$env:ALAIRA_NODE_DIRECTORY = 'D:/build-inputs/node-win-x64'
$env:ALAIRA_QVAC_NODE_MODULES = 'D:/build-inputs/qvac/node_modules'
./scripts/packaging/windows/build.ps1
```

The paths are examples, not required locations. Use a dedicated directory containing only QVAC and its dependencies. To select an NSIS installation outside PATH, pass `-MakeNsis <absolute-path-to-makensis.exe>`.

The build refuses to overwrite an existing `payload-final`; preserve or move that directory before another build. It generates a workspace dependency closure, deploys production packages, copies public defaults and licenses, compiles the launcher, materializes package links and builds the EXE into the repository's ignored `dist/`. No model weights are included; llama.cpp and Ollama are installed through the application when requested. Initial runtime/model downloads require internet.

The installed application uses authenticated loopback HTTP. New installations use workspace permissions with approvals, automatic device selection, and no telemetry/session uploads. Updates retain existing settings. The internal `DeepSeekHarnessLocal` data/registry identifiers remain for compatibility with previous installations; they are not product branding. Uninstall preserves data and model assets.

Packaging is not an installation check. Before publishing a release, validate it in a fresh user-data directory and record compiler, Node, pnpm, QVAC and NSIS versions and the EXE SHA-256. Never distribute generated packages merely because this script exited successfully. See [upstream maintenance](../../../docs/project/UPSTREAM.md) for dependency update policy.
