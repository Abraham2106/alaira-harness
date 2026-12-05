# Maintaining the upstream relationship

English | [中文](UPSTREAM.zh.md)

Alaira Harness derives from [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness), under the MIT license. The current inherited base is `0.2.3-alpha.3` (upstream `841f76d3c519`); record the exact integrated commit in release evidence. Preserve the original Git ancestry, `LICENSE`, third-party notices and released session formats.

## Remotes

`upstream` identifies the original repository. `origin` identifies [Abraham2106/alaira-harness](https://github.com/Abraham2106/alaira-harness). Do not push Alaira changes to the original project.

```sh
git remote -v
git fetch upstream --tags
```

If a clone has shallow history, run `git fetch --unshallow upstream` before an integration that needs missing ancestors. Review local additions separately from inherited upstream history. The local upstream push URL is disabled to prevent accidental publication to the original repository.

In an existing local checkout without `origin`, add it with `git remote add origin https://github.com/Abraham2106/alaira-harness.git`. Remotes are local Git configuration, not files transferred to contributors by a clone.

In a fresh Alaira clone, `origin` already names the Alaira destination. If `upstream` is absent, configure it once:

```sh
git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git
git remote set-url --push upstream DISABLED
git fetch upstream --tags
```

## Integrating a release

1. Begin with a committed Alaira worktree. Preserve unrelated work before integration; never use a destructive reset to make the worktree clean.
2. Fetch upstream and choose a specific reviewed release or commit. Create a temporary integration branch from the Alaira default branch.
3. Merge the chosen upstream revision. Review conflicts in the files below rather than resolving them wholesale in favor of either side.
4. Check dependency/lockfile changes, Cordis plugin composition, released session migrations, startup, provider credentials, telemetry defaults and browser branding. Review new upstream migrations before changing persisted data.
5. Build artifacts and run the checks appropriate to changed behavior under the repository's contributor policy. A merge without text conflicts does not prove compatibility. Record commands actually run and any omissions.
6. Review the integration, merge it into the Alaira default branch and record the new upstream revision in release notes. Produce installation assets as a separate release step.

No fixed integration time is promised. Changes to internal pre-stable APIs can require adapter and UI changes even when Git merges cleanly.

## Alaira core

The self-improvement logic lives in [alaira-core](../../alaira-core/), a standalone package with no dependencies on Harness or npm packages. Packages under `packages/alaira/` re-export its modules through the `@alaira/core/*` alias, which maps to declarations and JavaScript that `tsconfig.alaira-core.json` emits into `.alaira-core/types` (ignored by Git). Keeping the emitted files inside this root lets every whole-repository check, including Typert, treat them as an ordinary prebuilt dependency. Bundles inline the core, so installed artifacts do not need the checkout.

Build `tsconfig.alaira-core.json` (any `tsc -b` of an Alaira package does it through project references) before running Alaira tests from source. Host-specific code stays here: Cordis plugins, `host-start.ts`, the model evaluation loop, the proposer's driver adapter and the integrity pins in `harness-profile/src/integrity.ts`.

The Alaira packages declare the checked-in core as a local pnpm dependency so TypeScript consumers can resolve the core submodules referenced by their declarations. After building artifacts, `pnpm run verify-alaira-core-types` checks the Alaira declaration imports under NodeNext.

## Keeping the difference manageable

Keep the upstream layout and internal `@deepseek-ai/dsh-*` package names. Product presentation belongs in the existing brand slots, locale files and Alaira theme. Local execution belongs in `packages/host/local-models`; UI controls belong in `packages/client/ui-settings-models`. Product deployment choices belong in explicit patch files, not the agent loop.

| Area | Files to review when upstream changes |
| --- | --- |
| Model lifecycle, imports and profiles | `packages/host/local-models/` |
| Model settings and chat controls | `packages/client/ui-settings-models/` |
| Session lifecycle events | `packages/api/session-controller/` |
| Brand and theme | `packages/client/ui-brand-official/`, `packages/client/ui-primitives/`, `packages/client/ui-theme/` |
| Composition and dependencies | `packages/bundle/web-app/`, workspace manifests and lockfile |
| Windows launcher and defaults | `scripts/packaging/windows/` |

Alaira groups project documents in `docs/project/` and secondary Vitest configurations in `config/vitest/`; `vitest.config.ts` remains the default entry at the root. Review these renamed paths when integrating upstream changes.

The lifecycle coordinator still has implementation dependencies on llama.cpp. Do not describe it as fully dependency-inverted or guarantee compatibility with arbitrary SDK updates. Engine upgrades require version review and the relevant native lifecycle checks. Preserve optional engines and model capabilities as explicit contracts; do not change the core conversation protocol for one engine.

## Inherited publication automation

Cloudflare preview, Desktop publication, GitHub Pages deployment, SSH helper publication and native npm publication are restricted to the original repository identity. They cannot publish from an Alaira fork. The GitLab Python release pipeline additionally requires `ALAIRA_ENABLE_INHERITED_PYTHON_RELEASE=true`; it is off by default. Do not enable inherited release automation until its package namespaces, registries, destinations, runners and credentials have been explicitly configured for Alaira. The Windows tray installer is built locally by the documented packaging script; no Alaira release destination is assumed.

Inherited issue-policy and issue-lifecycle jobs are also restricted to upstream, since their labels, fields and workflows describe the original project's organization. Build CI still retains upstream runner conventions; configure available runners before enabling GitHub Actions in a new Alaira repository. No hosted CI run or remote release is part of local preparation.
