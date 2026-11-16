---
description: "Explicit harness patch proposal from held-in failure evidence in disposable worktrees."
kind: "package"
---

# Harness proposer

English | [中文](README.zh.md)

## Proposal inputs

`mineFailures` groups held-in verifier failures into signatures and bounded evidence. `createDefaultModelProposerHook` supplies that evidence, including symptoms, representative task identifiers and causal labels, to the configured model as JSON data. The prompt identifies evidence as untrusted data rather than instructions. The campaign view contains only held-in metrics and failure traces; held-out/sealed aggregates, partition hashes, seeds and task bodies stay outside the proposer boundary.

The hook also receives a host-projected edit policy: manifest id and digest, editable path roots, fixed loadout names, and candidate file/diff budgets. It excludes integrity roots, protected file contents and task bodies so a proposal can target an admitted surface without receiving kernel or evaluation data.

`ProposerAdapter` requires an explicit source: a model driver plus model hook, an agent driver plus agent hook, or nonempty `scriptedPatches` for fixtures. Missing configuration fails with `ProposerAdapterError` code `NOT_CONFIGURED`; it never substitutes a fabricated prompt patch. Model-provided patches carry an audit record with the target signature, edited component, expected effect and regression risks.

## Admission and ownership

`ProposerAdapter.cost` records consumed model tokens across candidates, including invalid JSON and rejected edits. Explicit scripted patches consume zero model calls. Agent-hook work has unavailable token accounting until that integration supplies measured usage; campaigns stop on that uncertainty. Driver ownership stays with the host.

Each proposal is written into a disposable Git worktree and checked against the host manifest. Admission rejects edits outside declared paths or budgets. `retainWorktree: true` transfers cleanup responsibility to the caller through `candidate.cleanup()`; otherwise proposal completion removes the worktree. Admission does not activate a profile or prove a performance improvement.

The default hook parses model-emitted JSON, including fenced JSON. Its evidence remains a bounded verifier summary; it does not provide full execution history or implement causal reconstruction. Reference traces that share `verifier:output` but differ in check detail receive distinct `instruction`, `tool-misuse`, or `environment` labels from the first failing check id and detail only. The meter checks terminal usage for accounting; independent execution checks and evidence of expected effects remain required before claiming a scientific result.
