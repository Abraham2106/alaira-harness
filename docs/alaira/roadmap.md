# Research objective and roadmap

English | [中文](roadmap.zh.md)

**The architecture paper describes the goal of Alaira Harness, not its current implementation.** It is a design and methodology draft without reported experimental results. The current product is built on DSH's TypeScript/Cordis architecture; the paper's possible Rust kernel is not an implemented component.

The intended principle is that an agent proposes bounded edits while an independent, protected gate decides whether to promote them. The scope is the harness around a model, not changing model weights or open-ended self-modification. See [implementation status](status.md) for what exists today.

## 1. Finish the execution and measurement foundation

Qualify local engines and agent backends individually; preserve explicit model residency, resource ownership, cancellation and native observations. Build reproducible task campaigns with pinned task/driver/model versions, generation settings, verifier evidence and clear cost/timing scopes. Complete the basic local workflow before expanding Remote Control.

## 2. Separate editable userland from protected components

Define and enforce an allowlist for prompts, skills, tool/guard definitions and per-model harness profiles. Bound candidate edit size. Protect the kernel, security policy, evaluator, partitions, acceptance rules, rollback and ledger from the proposer. Version profiles and permit explicit restoration of prior states.

This is an intended enforced boundary, not a claim that ordinary file permissions or an isolated Git worktree already make the current kernel immutable.

## 3. Introduce independent evaluation and promotion

Use a fixed evaluator and three disjoint partitions:

- **Held-in:** failure traces and verifier evidence may guide the proposer.
- **Held-out:** only the gate evaluates it for regression; the proposer cannot access its contents.
- **Sealed:** neither proposer nor gate accesses it. A separate process queries it only at predefined evaluation checkpoints, with no feedback into optimization.

The proposed acceptance rule requires no regression on held-in or held-out and a strict improvement on at least one. It also requires zero hard-invariant violations, cost within a predefined tolerance, admissible bounded edits and completion within resource limits. These conditions are research targets, not demonstrated guarantees.

## 4. Add the bounded improvement loop

Evaluate the current profile, group observed failures, request minimal candidate edits, validate them in isolation and promote only accepted candidates. Revalidate combinations of edits: two individually successful changes may interact. Record every decision and support rollback. The proposer is interchangeable and does not control evaluation, policy or promotion.

Keep the loop outside the user's active turn and disabled by default when introduced. Add lineage inspection and adversarial checks before treating promotions as suitable for everyday work.

## 5. Validate the research claim

Define repetitions, budgets, partition sizes and checkpoints before a campaign. Compare against a fixed baseline, report failures and unsupported cases, and separate task-score changes from safety, cost and generalization. The draft is not evidence of superiority over other products or of autonomous improvement in this repository. Publish results only after conducting the experiment.
