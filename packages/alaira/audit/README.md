---
kind: package-reference
description: "Commit content-free host audit observations to a verified append-only SQLite ledger."
---

# Alaira host audit

English | [中文](README.zh.md)

## Summary

Cordis service `alairaAudit` commits host-authored decisions, approvals and outcomes to a local SQLite ledger. It is separate from Session transcripts and telemetry. It registers no tool, remote method or network exporter. Consumers must await `append` before authorizing privileged work. Storage alone does not integrate or certify a remote-control policy.

## Ownership and persistence

Configuration requires an absolute `path` and explicit positive `maxRecords`. The parent directory must be controlled by the host owner. Missing directories/files use owner-only POSIX modes; existing permissions remain unchanged. Windows access control inherits from the parent and must be enforced by deployment. The plugin never deletes or rotates retained observations. A full ledger rejects appends until deliberate host maintenance; there is no silent retention loss.

SQLite uses WAL, FULL synchronization and immediate write transactions. An append reuses the verified tip only while its connection sees no external database change; otherwise it validates the retained chain within the write transaction before committing the next sequence and SHA-256 link. Independent connections serialize through SQLite; a competing busy transaction fails instead of retrying privileged work. Update/delete triggers reject ordinary SQL modifications. Unsupported schema versions, malformed records, gaps and digest mismatches fail without deleting evidence. A decision without a later outcome remains incomplete; reading never invents success.

Facts contain operation, actor, optional Session, origin, nominal action, policy revision, phase and stable result. Input rejects extra fields and limits identifiers to a bounded character set. The caller must supply authenticated identities and registered action identifiers; a string validator cannot authenticate a principal or determine whether an arbitrary string is a secret. No prompts, tool arguments, file contents, headers or exception messages belong in this log.

`status()` verifies the chain and reports capacity, head hash and operation IDs requiring reconciliation. Admission grants are not unfinished actions. Missing outcomes and `unavailable` outcomes require host investigation; there is no automatic replay or invented success. `exportSnapshot(name)` flushes a verified JSONL snapshot beside the database and returns its checksum. Names are restricted basenames; exclusive creation prevents overwriting existing exports. It does not delete live records, reset capacity or change Windows ACLs. Increase the explicit retention bound only after archiving and reviewing storage capacity; automatic rotation is unavailable.

`append` and `read` return detached records. The service owns its connection and closes it with its fiber. Read/export is available only to trusted host consumers through `ctx.alairaAudit`; there is no HTTP export. Caller-side policy and admission integration remain separate responsibilities.

## Model Experience

### Host audit

#### What the model sees

Nothing from `AuditRecord`. Observations stay host-side and do not enter model prompts or Session messages.

#### Token effect

None. No request text or tools are added.

#### KV Cache effect

None. Audit operations do not load models or alter message order or cached prompts.

## Known Limitations and Deferred Work

The hash chain detects changes and missing records inside the retained database. It has no external trusted checkpoint: a privileged attacker replacing or truncating the entire database, or rebuilding its chain, is outside this guarantee. SQL triggers are accidental-mutation protection, not protection against an administrator who can drop them. Host directory ACLs and retention-bound changes remain deployment responsibilities. Tool policy supplies principal binding and action observations; snapshot export remains a trusted host capability without an HTTP or tool entry point. Full reads and revalidation are linear in retained records and bounded by `maxRecords`. An open connection rejects rewinds behind its observed tip; a reopened ledger has no independent trusted checkpoint. No schema migration is supplied; unknown versions reject. Live Remote Control remains unvalidated by this storage component.
