# Changelog

Notable Alaira source changes are recorded here using the [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) structure. This fork retains its upstream package versions; this file does not declare a new executable or npm release.

## [Unreleased]

### Added

- Alaira branding, local model catalog/library, downloads and references to existing weights.
- Per-chat model selection, explicit Load/Unload and model-aware execution profiles.
- Restricted chat artifact previews and runtime observations.
- Driver, policy, audit and deterministic-evaluation foundations, including opt-in isolated script and in-memory file mediation.
- Public development, implementation-status and research-roadmap documentation.

### Changed

- Public defaults use workspace permissions and approvals and disable cloud-account onboarding for prepared local inference.
- Upstream maintenance and publication instructions identify the Alaira repository while preserving DSH ancestry and package identifiers.

### Security

- Telemetry and session uploads are disabled by the public product patch; private settings, weights, credentials and development notes remain outside Git.
- The complete protected-kernel/self-improvement design remains a future objective, not a current security guarantee.

## Upstream foundation

Built on DeepSeek Harness `0.2.1-rc.3`, under its original MIT license. See [docs/project/UPSTREAM.md](docs/project/UPSTREAM.md) and [third-party notices](THIRD_PARTY_NOTICES.md). Optional runtimes and models retain their own licenses.
