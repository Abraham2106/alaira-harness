# Harness arms (evaluation only)

Two fixed profiles, same model, same catalog, same partition, same budgets; only the harness differs. Replicates the
"harness on vs off" measurement inside the audited evaluation (no proposer, no profile change).

| Arm | Config | Profile directory | Harness |
| --- | --- | --- | --- |
| full | `free-harness-arms-full.json` | `harness-arms/full` | DSH default deployment persona and tools (no shell: the audited host forbids it), no components |
| minimal | `free-harness-arms-minimal.json` | `harness-arms/minimal` | `userland/harness/components.json`: `systemPrompt: "minimal"`, `contextBoundary: true`, `tools: ["glob","grep","read"]` |

Both use `nvidia/nemotron-3.5-lightning-free` (context 1,000,000), `agent-v1-mix`, `outcomeProtocol: v2`,
`repetitions: 10`, `maxTokens: 16384`, `taskTokenBudget: 1000000`, and the persona text `Follow the task instructions.`

How it stays evaluation-only: `run.evaluationOnly: true` makes the campaign evaluate the starting profile on held-in
and held-out, journal it, and stop with `evaluation_only` before any proposer is created. There is no token budget
(`loop.costBudget` is absent). The run manifest records `plan.evaluationOnly`, so the same campaign cannot later be
resumed as a proposing one. `run.proposer` is still required by the config: it is a scripted no-op
(`harness-arms-noop.scripted.json`, parsed at startup and never used).

Reading the summary of `rsi-auditado.mts`:

- `outcome: "evaluated"`, exit 0: the arm finished. Read `baseline[0].tasks` (passes per partition) and `cost`.
- `outcome: "interrupted-before-decision"`, exit 2, `stopReason: "baseline_incomplete"`: a task errored or lost its
  policy audit, so the measurement is incomplete and must not be compared.
- Any other outcome, exit 2: a failure (for example `cost-unavailable`).

Re-running a finished arm with the same config does not evaluate again; it reports the recorded result.

## What N=10 can detect (exact binomial, no inference; see `alaira/eficiencia/POWER.md`)

Each arm yields 18 evaluated tasks × 10 repetitions = 180 outcomes. At 80% power and one-sided alpha 0.05, assuming
independent outcomes at a base rate of 0.5, the comparison detects a gap of about **13.5 points**. Detecting 10 points
needs about N=18 and 5 points about N=70 on `agent-v1-mix`; a pooled 80-task catalog would need N=6 and N=21. If
repetitions of a task are correlated, more repetitions do not help and more tasks are needed. A smaller observed gap
is not evidence of no effect.

    node --experimental-transform-types --no-warnings alaira/eficiencia/power.mts alaira/campanas/dsh-api-v1/free-harness-arms-full.json --target 0.05,0.1

## Offline rehearsal (no key, no network; MOCK, plumbing only)

    DSH_TELEMETRY_DISABLED=1 node --experimental-transform-types --no-warnings alaira/eficiencia/testing/harness-arms-e2e.mts

It spawns DSH against loopback scripted models (about 2.5 minutes) and also re-runs each finished arm to check that it
is not evaluated again.

## Real run (needs the user's explicit authorization: it calls the provider)

    ALAIRA_ROOT=$PWD ALAIRA_PROVIDER=vercel DSH_TELEMETRY_DISABLED=1 \
      node --experimental-transform-types --no-warnings alaira/rsi-auditado.mts alaira/campanas/dsh-api-v1/free-harness-arms-full.json
    ALAIRA_ROOT=$PWD ALAIRA_PROVIDER=vercel DSH_TELEMETRY_DISABLED=1 \
      node --experimental-transform-types --no-warnings alaira/rsi-auditado.mts alaira/campanas/dsh-api-v1/free-harness-arms-minimal.json

Run the arms one after the other, never concurrently (one evaluation at a time through the gateway). Do not mix receipts
produced with different `ALAIRA_BRIDGE` revisions. Outputs go to `.runtime/campaigns/free-harness-arms-<arm>/`. A
directory left by an earlier version of these configs (with `loop.costBudget: 1`) is refused as a configuration change;
move it aside before the run.
