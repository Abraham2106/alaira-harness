---
description: "Bounded host-owned experiment records, verification marks and atomic accepted-pair commits."
kind: "package-reference"
---

# Experiment ledger

English | [中文](README.zh.md)

## Ownership and data

`ExperimentLedger.open(path, maximum)` opens an absolute owner-controlled SQLite path with an explicit retention bound. Reads validate schemas, consecutive sequence numbers and the retained hash chain. Candidate entries contain numeric partition metrics and adapter metadata; task bodies, prompts and transcripts are rejected. `exportSnapshot` writes one verified JSONL snapshot beside the database, using a new basename and restrictive file mode. It does not publish an HTTP endpoint or model tool.

The default Cordis service, `ExperimentLedgerHost`, registers `alairaExperimentLedgerConfig` with `enabled`, `path` and `maxRecords`. It stores configuration only and is disabled by default. The [self-improving host](../self-improving/README.md) owns its campaign ledger I/O explicitly.

## Accepted evaluations and marks

`issueAcceptedCandidateMark` checks the host credential and commits the accepted candidate and verification mark in one SQLite transaction. The ledger compares the prepared tip while holding the write transaction. A changed tip, invalid mark, mismatched gate version, retention failure or interrupted transaction cannot leave only the acceptance. Both records retain their ordinary version-1 layout and hash-chain sequence.

The [gate](../gate/README.md) prepares the exact accepted summary and mark fields. Its durable journal can retry this prepared pair after a crash before commit, without re-running the model. The credential is never serialized. `issueVerificationMark` remains a separate host operation for existing consumers; it is not the atomic promotion path.

## Model Experience

### Host-owned records

#### What the model sees

No ledger record, credential or export is inserted into model requests by this package.

#### Token effect

None. Ledger validation and storage do not add request text or dispatch model calls.

#### KV Cache effect

None. This package does not construct or reorder model context or manage model residency.

## Known Limitations and Deferred Work

The chain and SQL triggers detect retained-record corruption and ordinary mutation, not replacement of the whole database by a privileged host. Validation is linear in the bounded record count. The configuration service does not open or migrate a campaign automatically. Pointer activation is a separate durable effect owned by the gate/host journal; an atomic ledger pair does not make filesystem pointer changes or rollback globally transactional. Host ACLs, retention changes and safe handling of exported metadata remain deployment responsibilities.

Rollback entries can carry `transition` with source/target profile digests and the target’s optional existing mark. `appendCandidate` can require an exact ledger tip inside its write transaction. The gate writes this transition before restoring the filesystem pointer. Existing records retain their bytes and hashes; legacy rollback rows remain readable but cannot authorize target recovery. Older strict readers reject these additional fields. This does not change SQLite table layout or make pointer writes part of the SQL transaction. See [migration](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.md).

An optional `sealedDecision` records the registered check, policy and two checkpoint receipt digests plus the observed late-regression count. It requires a rollback transition and explicit sealed-regression/consumption reason codes. It carries no sealed task text or score vector. Validation does not independently certify that a caller queried a model; the [independent host operation](../self-improving/README.md) reads completed budget receipts before authorizing this field. See [sealed decision migration](../../../docs/upgrade-guide/v0.2.1-rc.3/sealed-regression-rollback/guide.md).
