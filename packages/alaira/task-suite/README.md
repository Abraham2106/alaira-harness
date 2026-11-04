---
description: "Load versioned task manifests and apply deterministic read-only verifiers to explicit artifacts."
kind: "package-library"
---

# Alaira task suite

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-alaira-task-suite` is the Phase A data layer of the Alaira task catalog. It loads versioned `*.task.json` manifests, normalizes caller-supplied artifacts and applies deterministic verifiers. It never starts a model, shell, Git process, candidate program or workspace write. Every result is synthetic evidence; this package never claims a model baseline.

## Use this package

Import `loadTaskCatalog` and `evaluateTask` from `@deepseek-ai/dsh-alaira-task-suite`. Load a caller-selected directory, resolve an exact task revision with `catalog.get(id, version)` and evaluate an explicit artifact. This is a module API, with no service or profile layer to mount; see [the entry point](src/index.ts).

Definitions, catalog entries and result details are owned immutable snapshots. Hashes preserve every JSON key, including `__proto__`. Suite version `1.0.0` is supported; unknown fields in known schemas and other suite versions are errors. Unknown verifier kinds remain `unsupported`, with extension fields uninterpreted. Both catalog entry points reject empty input.

## Task format

A manifest fixes the suite identity, task id, immutable version, modality, explicit fixture input, verifier declaration, artifact limits within hard caps, optional metric and required capabilities. The catalog sorts tasks by identity and rejects duplicate `id@version` pairs. Unknown verifier kinds, unknown modalities or absent capabilities produce an `unsupported` declaration instead of a guessed evaluation.

```json
{
  "suite": "alaira-task-suite",
  "suiteVersion": "1.0.0",
  "id": "text-greeting",
  "version": "1.0.0",
  "title": "Return the canonical greeting",
  "modality": "text",
  "input": { "fixtures": { "prompt.txt": "Say hello.\n" } },
  "verifier": { "kind": "exact-text", "expected": "Hello, Alaira!", "normalize": "trim+crlf" },
  "requires": ["text"]
}
```

## Verifiers

### Text

`exact-text` compares the candidate text with a literal after `none`, `trim`, `crlf` or `trim+crlf` normalization. `json-subset` parses candidate JSON and asserts only the declared fields; arrays must match length and order. `text-checks` asserts required literals, forbidden literals and an optional line ceiling.

### Files

`file-set` compares a path-keyed candidate map with expected files declared either as exact text or as a SHA-256 digest. Extra files fail unless `allowExtra` is true.

### Git snapshot

`git-snapshot` inspects caller-captured `git status` and `git diff` text. It matches the complete status string and asserts `diff --git` path headers plus required lines. Git is never executed.

## Results and evidence

`evaluateTask` returns `pass`, `fail`, `error` or `unsupported`. A malformed artifact, an exceeded limit or a verifier observation error yields `error`; a missing capability yields `unsupported`. `metricValue` is `1` for pass, `0` for fail and `null` otherwise. The result always carries `evidenceKind: "synthetic"` and `baseline: false`.

## Boundaries

Path normalization rejects absolute paths, drive letters, empty segments, `.`/`..` traversal and NUL bytes. This is data hygiene for fixture keys, not operating-system confinement. The runner accepts an explicit artifact object; it does not read a workspace, resolve symlinks, spawn a process or enforce filesystem permissions.

## Known Limitations and Deferred Work

- No model, candidate process, shell, Git command or workspace access is implemented or authorized by this package.
- Baseline measurement, run isolation, sandboxing and aggregation belong to the WP2.3-dependent phase.
- Path checks sanitize manifest keys and cannot prove that a future host executes candidates safely.
- Verifier semantics are intentionally small: no regex, patch application, binary files or rename detection.
- Host TypeScript references, source aliases and the workspace lockfile include this library. No runtime profile mounts it. The example `tasks/` directory is repository-only; callers supply their own catalog directory.
