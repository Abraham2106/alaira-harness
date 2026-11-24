---
kind: upgrade-guide
description: "Git diff verifiers require complete path header lines instead of accepting embedded substrings."
---

# Git verifiers require actual diff headers

English | [中文](guide.zh.md)

## Change

The task suite previously accepted a required path header appearing inside another diff line. Path checks now match complete header lines. A content addition such as `+diff --git a/file b/file` no longer certifies that `file` changed; forbidden-path checks also inspect complete headers.

## Migration

Regenerate captures with trusted Git rather than inserting header text in candidate content. Reevaluate stored outcomes that depended on substring matches; do not promote them as verified successes. Use example `git-snapshot@1.0.1` for real model-tool capture, which provides the initial tracked file. Revision `1.0.0` remains unchanged. No sessions, runs or audit data are migrated or deleted.
