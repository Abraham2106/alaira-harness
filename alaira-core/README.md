# @alaira/core

Alaira's Node-only acceptance and campaign core. Public entrypoints and command definitions are in [package.json](package.json). See the [upstream guide](../docs/project/UPSTREAM.md#alaira-core) for integration and the [protocols](../alaira/docs/decisiones.md) for project decisions. Deployment-specific pins belong to the host.

![RSI loop: run a baseline, propose a bounded prompt change, compare independently, then apply R1–R5 to promote or keep the active profile.](docs/rsi-loop.svg)

## Running checks

From the repository root on Node 24, run `node --experimental-transform-types alaira-core/scripts/verify.mjs`. This verifier uses fixtures and local resources, not real inference. CI checks generated TypeScript declarations against `types/`; use the same compiler as CI and an empty output directory to avoid stale files and differences in member ordering.

```sh
output="$(mktemp -d)"
pnpm exec tsc -p tsconfig.alaira-core.json --outDir "$output/types" --tsBuildInfoFile "$output/build.tsbuildinfo"
node alaira-core/scripts/sync-types.mjs --from="$output/types" --check
```

To refresh the declarations, omit `--check` and inspect the diff.

The [source SDK wire smoke](test/hosts/dsh-sdk-real.test.ts) and [Docker smoke](test/hosts/dsh-sdk-docker.test.ts) are opt-in fixture tests. The former requires `ALAIRA_DSH_CHECKOUT` with dependencies installed; the latter requires a local Docker executable and a pinned image. A fixture result is not evidence of real inference or of confinement in a different deployment.

## SDK trust and R2 audit coverage

A temporary host home and workspace separate per-task state; they do not confine tools. Do not run untrusted candidates in the host SDK evaluator. The default host fingerprint is path-based; the isolated audit composition pins direct inputs but does not attest transitive modules. The pinned Docker text evaluator is a separate evaluation surface, not a real-provider or candidate-patch path. Its lifecycle and limits are tested in the [Docker evaluator tests](test/hosts/dsh-sdk-docker.test.ts).

Ordinary `alaira run` cannot certify R2 through DSH SDK or direct OpenRouter. Only a trusted embedding owner can opt in using `CampaignRunSeams.auditedDshEvaluator`; a process reply claiming coverage is not authority. The [launcher tests](test/launcher/launcher.test.ts) cover missing coverage, incomplete receipts and denials. An audited turn also needs a live session and clean shutdown. R2 coverage does not establish complete cost, transitively attest plugin cleanup or enable the experimental conditions in the ordinary launcher.

## Publication and recovery

The committed experiment ledger is the recovery authority if it leads the active pointer. Consumers use the active pointer, not the archive identity index, to resolve an active revision. Use one ledger and directory for a campaign; out-of-protocol writes, manual cross-ledger coordination and power-loss guarantees are outside this contract.

The [campaign loop tests](test/loop/self-improving.test.ts), [launcher tests](test/launcher/launcher.test.ts) and [invariant evidence](../alaira/evidencias/core-invariants/README.md) specify admission, rollback, observed cost and recovery. Embedders own campaign exclusion and must supply comparable authority and isolation before opting into audited per-task concurrency. Archive publication requires hard-link support within its archive directory. The journal detects rewind of a prefix observed by an open handle, not replacement by an older valid journal before reopen.

## Comparing proposer sampling strategies

The OpenRouter launcher defaults to temperature zero and omits the seed. To explore multiple proposals, set the following fields in a fresh campaign's `run.proposer` object alongside `kind`, `model` and `maxTokens`.

```json
{ "temperature": 0.7, "seed": "pilot-01" }
```

Temperature ranges from 0 to 2. A seed label requires a positive temperature. The launcher derives a numeric seed from the label, round and candidate index using `alaira-proposer-seed-v1`. The manifest records the sampling configuration and each successful proposal records the requested numeric seed. Providers may vary in how they honor seeds. Resume with the original configuration or start another campaign.

For a controlled comparison, run the zero-temperature baseline and the seeded variant in separate directories from the same profile. Hold the model, task split, repetitions, candidate count, round limit and token budget fixed. Measure distinct patch digests per admitted candidate, completed evaluations, independently verified promotions, held-out regressions and tokens per improvement. Keep held-out data out of the proposer. Repeat with multiple seed labels before attributing an improvement to sampling.

To test the [FreeHand](https://github.com/microsoft/FreeHand) hypothesis separately, compare the current task prompt with a minimal one that specifies only the objective, available tools, memory and budget. Keep tool permissions, evaluation and sampling fixed. A successful scripted campaign demonstrates wiring only. Evidence of improvement requires real inference.

### Candidate history

Set `run.proposer.history` to `true` for OpenRouter to include prior evaluated edits, including rejected attempts. Omit the option for the original prompt. The manifest records this option so changing it requires a separate campaign. The audited gateway accepts the configured temperature and seeds from the campaign schedule, with up to 100,000 seeded slots.

[Hermit's Meta-Harness Adapter](https://github.com/Infini-AI-Lab/hermit/blob/main/docs/methods/meta_harness_adapter.md) searches over adapter files with a fixed acting agent. Alaira uses a smaller projection. At the first proposal of a round the launcher reads completed earlier rounds from the journal, parses each saved draft and checks its digest against the admitted patch. A mismatch stops that proposal before the model call. A draft is not judged again against the current files, so an edit to a skill deleted since then still appears. Preserve the proposals directory with the journal when resuming.

The model sees the round, candidate index, editable file path, replacement content and held-in mean score; under prompt v2 also the held-in cost, the edited file's bytes and deletions. It receives up to eight recent edits in chronological order within 16 KiB of serialized UTF-8. The launcher checks at most eight eligible drafts, skipping edits that exceed the remaining byte budget so smaller earlier edits can still fit. Only finite pass rates in [0, 1] qualify. For identical patch digests and scores the newest observation is retained after verifying every eligible digest. Different scores for the same patch remain visible. The projection excludes gate decisions, held-out metrics, raw traces and current-round siblings.

Set `run.proposer.meter` to `true` independently of history to show an OpenRouter proposer the current round, remaining scheduled rounds and candidates in this round, per-response output limit and prior proposer token use in the current round. The latter is null when accounting is incomplete. The schedule is an upper bound because stopping rules can end a campaign early. The meter excludes evaluator costs, held-out feedback and monetary estimates. It does not change enforcement. Omit both switches for the legacy prompt. Use separate campaign IDs for each combination, since the manifest binds both switches.

Compare two candidates per round with and without history, using the same seed schedule and starting profile. Count duplicate patch digests and independent gains separately. The offline two-round test checks that an evaluated edit with no improvement reaches the next prompt. It does not measure learning.

### Proposer prompt v2

New OpenRouter campaigns record `proposer.prompt: "v2"` in the manifest. The v2 instruction does not presuppose a missing rule. It asks whether the profile should change and ranks deleting or shortening redundant text, then changing one instruction that a listed failure contradicts, then no change, ahead of adding a rule. A reply of `{"patches":[]}` abstains: the slot is journaled as rejected with `proposer-abstained` and no violation. Each patch names the mined held-in failure group it addresses, or `simplify` for a deletion or a shortening. A patch may delete an editable skill (`"delete": true` without content) and, when the profile sets `skillSurface`, create `userland/skills/<kebab-name>/SKILL.md`. When `userland/harness/components.json` is editable, the prompt describes each component; `budgetMeter` is described only in a campaign that sets `run.taskTokenBudget`, because the evaluator refuses it otherwise. A scripted proposer abstains with a `{"abstain":true}` slot. A missing slot is still a fault (R4).

A manifest without the field resumes as v1, which replays the earlier prompt and validation: an empty draft is a fault and there are no deletions or components file. Set `run.proposer.prompt` to `"v1"` to start a new campaign that way. A recorded campaign refuses a different prompt.

### Gate gamma-4

Set `gate.kappa` (0 < kappa < 1) to start a campaign under gate gamma-4. R1 then also accepts a candidate whose held-in and held-out pass rates do not drop when its complete cost is at most (1 − kappa) times the baseline's, or when its stored profile is smaller. The host sums the size from the verified archive, never from the proposer. R3 is anchored to the campaign's first baseline cost, so promotions cannot compound the cost ceiling. Ledger rows, marks and round starts record `gamma-4`. A recorded campaign refuses a different gate version or policy on resume. At a saturated audited baseline a gamma-4 campaign keeps proposing only while a cheaper or smaller profile is possible; `maxRounds`, `tauPar` and the cost budget still bound it. `alpha`, an exact paired sign test on a gain, exists only in the core: an embedding host must supply per-task pairs, and `alaira run` supplies none. Without `kappa` the gate stays gamma-3 and its bytes and digests are unchanged.

### Rehearse two rounds without credentials

From a built checkout on Node 24, run these commands at the repository root.

```sh
node --experimental-transform-types --no-warnings alaira/eficiencia/testing/history-e2e.mts --control
node --experimental-transform-types --no-warnings alaira/eficiencia/testing/history-e2e.mts
```

The test creates a fresh directory under `.runtime`, selects three development tasks from the original held-in set and splits this reduced catalog again. It runs DSH against a loopback model. The scripted proposer changes its second edit only when it sees its previous edit with a score of zero. The scripted acting model always answers with an empty JSON object. Expect two rejections for lack of improvement, complete audit coverage and no promotion. The generated configuration and summary remain in the printed directory. Run the test entrypoint again to repeat it. Running its JSON directly without the rehearsal environment would select a live provider.

The audited entrypoint `alaira/rsi-auditado.mts` supports these opt-in settings.

- `ALAIRA_CAMPAIGN_REHEARSAL=1` selects the local scripted provider and avoids reading provider keys.
- `ALAIRA_REHEARSAL_PATCH=1` only applies in rehearsal. It enables nonempty drafts and omits the simulated forbidden read used by the default negative test.
- `ALAIRA_MINIMAL_PERSONA=1` removes the exact SDK model introduction and suppresses the bundled skill catalog when the skill tool is unavailable. The same projection applies before capture and enforcement. The privacy rules still inspect every forwarded request. This changes the evaluator fingerprint, so start a separate campaign.

To verify that the candidate prompt survives the projection and altered tool results are still blocked, run `ALAIRA_MINIMAL_PERSONA=1 node --experimental-transform-types --no-warnings alaira/eficiencia/testing/campaign-candidate-e2e.mts` on Linux.

### Measure request size on development tasks

Run `node --experimental-transform-types --no-warnings alaira/eficiencia/testing/minimal-profile-check.mts` from the built repository root. The script compares the default and minimal components using the same task prompt, isolated homes and a scripted loopback model. It then applies the minimal persona projection to the captured minimal requests, checking the tool schema, static options, non-catalog user messages and tool results.

On revision `6b56ced6` with the comparison script added, the first three held-in tasks from `agent-v1-hard` produced four requests per task. Each row totals UTF-8 request bodies over those twelve requests.

| Configuration | Tools | Advertised skills | Bytes |
| --- | ---: | ---: | ---: |
| Default components | 20 | 24 | 403,172 |
| Minimal components | 3 | 3 | 85,868 |
| Same minimal requests after projection | 3 | 0 | 64,940 |

The projection reduced the minimal request volume by 24.4%. The larger difference from the default includes tool removal and other profile changes. The projected row reuses the recorded trajectory. It cannot show whether a provider would choose different actions, solve more tasks, or charge less. All three tasks belong to the same task family. Recheck other families and independently measured quality before changing defaults.

### Vercel AI Gateway free profile

The audited launcher accepts `alaira/campanas/dsh-api-v1/nemotron-free.json` (`agent-v1-hard`) and `free-mix-nemotron-r1.json` (`agent-v1-mix`, five repetitions). Both select `nvidia/nemotron-3.5-lightning-free` for the acting model and proposer, declare its 1,000,000-token window in `model.contextWindow` and stop a task past 1,000,000 metered input tokens (`run.taskTokenBudget`). The internal DSH route is named `openrouter`. Use `ALAIRA_PROVIDER=vercel` and `ALAIRA_MINIMAL_PERSONA=1`. The host reads `AI_GATEWAY_API_KEY` from its environment or the ignored root `.env.local`. Keep that file private and out of Git.

Before a live audited campaign whose ID starts with `free-`, the host checks [Vercel pricing](https://ai-gateway.vercel.sh/v1/models) for both models. It also checks that the window the DSH route declares (`model.contextWindow`, 1,048,576 when omitted) fits the window the catalog advertises for the acting model. Set `ALAIRA_FREE_ONLY=1` to require the same check for other audited campaign IDs. A missing price, failed lookup or nonzero rate stops startup. This is a catalog check at launch, not a billing cap. The model provider may retain prompts and responses for model improvement. Only use data approved for that destination.

### Interpreting an audited stop

A complete baseline at full accuracy on both partitions leaves no possible gain under R1. When R2 audit coverage is required, the campaign records `baseline_saturated` before generating a candidate. Reopening that campaign reads the terminal record. Use a new campaign with a more discriminating development set for the next experiment. A saturated baseline gives no evidence of self-improvement.

The audited DSH gateway first resends a transient HTTP 429 itself, at most twice, before DSH sees any byte: it waits for the provider's Retry-After (or 5 s, then 10 s) and does not retry when Retry-After exceeds 60 s. Each attempt is a forwarded request and a row in the gateway log. If the limit persists, the gateway retries the whole evaluation up to three times only when the 429 hit the first request. A 429 after earlier requests interrupts the evaluation to avoid replaying the task. The proposer client applies the same in-place retry to its single request. The interruption carries any observed token usage as an incomplete lower bound. Check the gateway log and provider quota before scheduling another run.
