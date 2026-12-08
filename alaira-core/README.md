# @alaira/core

Alaira's Node-only acceptance and campaign core. Public entrypoints and command definitions are in [package.json](package.json). See the [upstream guide](../docs/project/UPSTREAM.md#alaira-core) for integration and the [protocols](../alaira/docs/decisiones.md) for project decisions. Deployment-specific pins belong to the host.

![RSI loop: run a baseline, propose a bounded prompt change, compare independently, then apply R1–R5 to promote or keep the active profile.](docs/rsi-loop.svg)

## Running checks

From the repository root on Node 24, run `node --experimental-transform-types alaira-core/scripts/verify.mjs`. This verifier uses fixtures and local resources, not real inference. CI checks generated TypeScript declarations against `types/`; to refresh them, build with [tsconfig.alaira-core.json](../tsconfig.alaira-core.json) and run `node alaira-core/scripts/sync-types.mjs --from=.alaira-core/types`.

The [source SDK wire smoke](test/hosts/dsh-sdk-real.test.ts) and [Docker smoke](test/hosts/dsh-sdk-docker.test.ts) are opt-in fixture tests. The former requires `ALAIRA_DSH_CHECKOUT` with dependencies installed; the latter requires a local Docker executable and a pinned image. A fixture result is not evidence of real inference or of confinement in a different deployment.

## SDK trust and R2 audit coverage

A temporary host home and workspace separate per-task state; they do not confine tools. Do not run untrusted candidates in the host SDK evaluator. The default host fingerprint is path-based; the isolated audit composition pins direct inputs but does not attest transitive modules. The pinned Docker text evaluator is a separate evaluation surface, not a real-provider or candidate-patch path. Its lifecycle and limits are tested in the [Docker evaluator tests](test/hosts/dsh-sdk-docker.test.ts).

Ordinary `alaira run` cannot certify R2 through DSH SDK or direct OpenRouter. Only a trusted embedding owner can opt in using `CampaignRunSeams.auditedDshEvaluator`; a process reply claiming coverage is not authority. The [launcher tests](test/launcher/launcher.test.ts) cover missing coverage, incomplete receipts and denials. An audited turn also needs a live session and clean shutdown. R2 coverage does not establish complete cost, transitively attest plugin cleanup or enable the experimental conditions in the ordinary launcher.

## Publication and recovery

The committed experiment ledger is the recovery authority if it leads the active pointer. Consumers use the active pointer, not the archive identity index, to resolve an active revision. Use one ledger and directory for a campaign; out-of-protocol writes, manual cross-ledger coordination and power-loss guarantees are outside this contract.

The [campaign loop tests](test/loop/self-improving.test.ts), [launcher tests](test/launcher/launcher.test.ts) and [invariant evidence](../alaira/evidencias/core-invariants/README.md) specify admission, rollback, observed cost and recovery. Embedders own campaign exclusion and must supply comparable authority and isolation before opting into audited per-task concurrency. Archive publication requires hard-link support within its archive directory. The journal detects rewind of a prefix observed by an open handle, not replacement by an older valid journal before reopen.
