# Repository agent instructions

<a id="run-relevant-checks-locally"></a>

DeepSeek Harness uses Cordis plugins. Work on the requested surface and choose checks that match its risk. Report what ran, what was skipped, and what used fixtures rather than a real provider. Keep credentials, private sessions, and local records out of commits and tool output. Do not publish or change infrastructure without the required authorization.

<a id="commands"></a>

## Read only for the work at hand

- Alaira: use [alaira/AGENTS.md](alaira/AGENTS.md) for operational permissions and [the core README](alaira-core/README.md) for offline checks. Avoid historical runs unless requested.
- Package changes: consult [architecture](docs/architecture.md) and [defensive patterns](docs/defensive-patterns/README.md) for the affected seam. Prefer an extension point to changing the loop; verify ownership, cancellation, cleanup, and failure behavior where relevant.
- Existing sessions and model-visible input: preserve released generations and replay semantics. Use [session format status](docs/session-format-status.md) and [persistence review](docs/cookbook/reviewing-persistence-type-changes.md). Update affected TypeScript/Python SDK outputs and session snapshots; distinguish an externally perceptible breaking change from an internal refactor.
- Docs and UI: use [documentation rules](docs/AGENTS.md), [testing policy](docs/testing.md), and the owning surface's instructions. Keep one source per fact; document behavior, not control flow. Match snapshots and previews to the user-visible change. Request designer approval for new official artwork.
- Builds, upstream, and releases: use [development](docs/development.md), [vendor sync](vendor/README.md), and the repository's actual scripts. Review Windows signing instructions only when working on signing. Before an authorized PR or rebase, follow [the contribution process](.github/CONTRIBUTING.md); never bypass required checks or rewrite someone else's history.

<a id="conventions"></a>

Use types for same-process contracts and validate external or durable input where it enters. Do not turn an unresolved dependency, invalid state, or unknown outcome into silent success. When a rule can be checked automatically, add an executed check and a negative example instead of repeating it here.
