---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-02-artifact-revisions

English | [中文](2026-11-02-artifact-revisions.zh.md)

## Summary

Adds complete session-owned SVG, Markdown and HTML artifact revisions under the artifacts/revision event discriminator.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-02-artifact-revisions
baseline: false
changes:
  - root: "event:artifacts/revision"
    previous: null
    after: "e583859fa6788509faf68e60e9486cf54eea457d7ebbfae24b954bdeb363b46b"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing event shapes and session versions are unchanged. New readers accept old sessions without artifacts. Older readers that do not recognize the new required event refuse such sessions through their existing unknown-event check instead of silently losing documents; no safe omission or downgrade is claimed. Artifact revisions are log-only and do not alter model message reconstruction.

<a id="verification"></a>
## Verification

Static review of Session.append, known-event recognition, replay and message projection; focused TypeScript compilation passed for tool-present and both ui-deliverables faces. No test suites or crash/recovery matrix were executed under the user's instruction. Generated catalogs and acknowledgement are checked separately.

<a id="dev-note"></a>
## Dev Note

None.
