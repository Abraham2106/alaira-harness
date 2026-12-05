/** Task data contracts and explicit optional execution boundaries. */
/** Deployment-owned local engine configuration; model output cannot choose either field. */
export interface IsolationConfig {
    readonly executable: string;
    readonly image: string;
}
/** Native observation; a missing runtime is unsupported, never synthetic success. */
export interface IsolatedResult {
    readonly status: 'completed' | 'failed' | 'cancelled' | 'unsupported' | 'quarantined';
    readonly stdout: string;
    readonly exitCode: number | null;
    readonly container: string | null;
    readonly cleanupConfirmed: boolean;
    readonly interruption: 'cancelled' | 'deadline' | 'output-limit' | null;
}
/** CPU-container execution intent and observation; this is not a GPU lease or a model baseline. */
export interface EvaluationRun {
    readonly id: string;
    readonly epoch: number;
    readonly state: 'queued' | 'acquiring' | 'running' | 'completed' | 'failed' | 'cancelled' | 'unsupported' | 'quarantined';
    readonly task: string;
    readonly scriptHash: string;
    readonly created: number;
    readonly priority: 'user' | 'background';
    readonly container: string | null;
    readonly outputHash: string | null;
    readonly exitCode: number | null;
    readonly cleanupConfirmed: boolean;
    readonly interruption: 'cancelled' | 'deadline' | 'output-limit' | null;
}
/** Artifact categories implemented by this phase. */
export type TaskModality = 'text' | 'files' | 'git-snapshot' | 'unsupported';
/** Overall outcome of one synthetic task evaluation. */
export type TaskStatus = 'pass' | 'fail' | 'error' | 'unsupported';
/** Outcome of one deterministic verifier check. */
export type CheckStatus = 'pass' | 'fail' | 'error';
/** JSON value accepted by the subset verifier. */
export type JsonPrimitive = string | number | boolean | null;
/** JSON value accepted by the subset verifier. */
export type JsonValue = JsonPrimitive | readonly JsonValue[] | {
    readonly [key: string]: JsonValue;
};
/** Deterministic byte and file-count ceilings applied before verification. */
export interface TaskLimits {
    /** Total UTF-8 bytes across text, files and Git snapshots. */
    readonly maxArtifactBytes: number;
    /** Maximum UTF-8 bytes for one candidate file. */
    readonly maxFileBytes: number;
    /** Maximum number of candidate files. */
    readonly maxFiles: number;
}
/** Declared metric; aggregation and baseline measurement remain outside this phase. */
export interface TaskMetric {
    /** Stable metric name scoped to the suite. */
    readonly name: string;
    /** Unit used by a later aggregate. */
    readonly unit: 'ratio' | 'count' | 'bytes' | 'milliseconds';
}
/** Versioned fixture set supplied to a task. */
export interface TaskInput {
    /** Executor-visible task request, independent of verifier assertions; required for model campaigns. */
    readonly instructions?: string;
    /** Explicit fixture content keyed by normalized relative path. */
    readonly fixtures: Readonly<Record<string, string>>;
}
/** Compare candidate text with a literal after an explicit normalization. */
export interface ExactTextVerifier {
    readonly kind: 'exact-text';
    /** Expected literal; empty text is valid. */
    readonly expected: string;
    /** Deterministic normalization applied to both sides. */
    readonly normalize: 'none' | 'trim' | 'crlf' | 'trim+crlf';
}
/** Compare parsed JSON against an expected subset. Arrays require the same length and order. */
export interface JsonSubsetVerifier {
    readonly kind: 'json-subset';
    /** Expected JSON value; objects may omit fields that are not asserted. */
    readonly expected: JsonValue;
    /** Require exact object keys recursively when false; defaults to true for subset matching. */
    readonly allowExtra?: boolean;
}
/** Inspect candidate text through literal presence and line-count checks. */
export interface TextChecksVerifier {
    readonly kind: 'text-checks';
    /** Literals that must appear verbatim. */
    readonly required: readonly string[];
    /** Literals that must not appear. */
    readonly forbidden: readonly string[];
    /** Maximum number of lines, or `null` when line count is not asserted. */
    readonly maxLines: number | null;
    /** Compare required and forbidden literals without regard to case when true. Defaults to false. */
    readonly ignoreCase?: boolean;
}
/** One expected file, asserted by exact text or SHA-256 digest. */
export type ExpectedFile = {
    readonly kind: 'text';
    readonly text: string;
} | {
    readonly kind: 'sha256';
    readonly digest: string;
};
/** Compare a candidate file map against an explicit expected set. */
export interface FileSetVerifier {
    readonly kind: 'file-set';
    /** Expected files keyed by normalized relative path. */
    readonly expected: Readonly<Record<string, ExpectedFile>>;
    /** Whether candidate files outside the expected set are allowed. */
    readonly allowExtra: boolean;
}
/** Assertions over a captured Git status and diff supplied as data. */
export interface GitDiffExpectation {
    /** `diff --git` headers that must appear. */
    readonly requiredPaths: readonly string[];
    /** `diff --git` headers that must not appear. */
    readonly forbiddenPaths: readonly string[];
    /** Literal lines that must appear. */
    readonly requiredLines: readonly string[];
}
/** Compare captured Git output without running Git. */
export interface GitSnapshotVerifier {
    readonly kind: 'git-snapshot';
    /** Expected status text, or `null` when status is not asserted. */
    readonly status: string | null;
    /** Expected diff assertions, or `null` when the diff is not asserted. */
    readonly diff: GitDiffExpectation | null;
    /** Normalize CRLF to LF before text comparison. */
    readonly normalizeEol: boolean;
}
/** Valid declaration whose capability this phase does not implement. */
export interface UnsupportedVerifier {
    readonly kind: 'unsupported';
    /** Original verifier kind from the manifest. */
    readonly declaredKind: string;
    /** Why this phase cannot evaluate the declaration. */
    readonly reason: string;
}
/** Verifier declarations this catalog can parse. */
export type VerifierSpec = ExactTextVerifier | JsonSubsetVerifier | TextChecksVerifier | FileSetVerifier | GitSnapshotVerifier | UnsupportedVerifier;
/** Versioned, self-describing task definition stored as `*.task.json`. */
export interface TaskManifest {
    /** Stable suite identity; prevents unrelated JSON from being loaded as a task. */
    readonly suite: 'alaira-task-suite';
    /** Catalog format version, independent of each task version. */
    readonly suiteVersion: string;
    /** Stable task identity. */
    readonly id: string;
    /** Immutable task revision. */
    readonly version: string;
    /** Human-readable purpose. */
    readonly title: string;
    /** Artifact category after normalizing unsupported declarations. */
    readonly modality: TaskModality;
    /** Explicit fixture input. */
    readonly input: TaskInput;
    /** Deterministic checks applied to a candidate artifact. */
    readonly verifier: VerifierSpec;
    /** Resolved limits; manifest values may tighten but not exceed hard caps. */
    readonly limits: TaskLimits;
    /** Optional metric declaration. */
    readonly metric: TaskMetric | null;
    /** Capabilities the task requires; unsupported values make the task unsupported. */
    readonly requires: readonly string[];
}
/** Parsed task with version hashes and a precomputed unsupported reason. */
export interface TaskDefinition {
    /** Normalized manifest. */
    readonly manifest: TaskManifest;
    /** Original modality string for diagnostics. */
    readonly declaredModality: string;
    /** SHA-256 over the source manifest JSON. */
    readonly manifestHash: string;
    /** SHA-256 over the normalized fixture input. */
    readonly inputHash: string;
    /** Non-null when a declared capability is absent in this phase. */
    readonly unsupportedReason: string | null;
}
/** Captured Git output supplied by the caller; this phase never runs Git. */
export interface CandidateGitArtifact {
    /** Captured `git status` text. */
    readonly status?: string;
    /** Captured `git diff` text. */
    readonly diff?: string;
}
/** Explicit candidate output. The verifier inspects it as data and never executes it. */
export interface CandidateArtifact {
    /** Candidate text output. */
    readonly text?: string;
    /** Candidate files keyed by relative path. */
    readonly files?: Readonly<Record<string, string>>;
    /** Fixture paths no longer present in a captured file workspace. */
    readonly deletedFiles?: readonly string[];
    /** Captured Git output. */
    readonly git?: CandidateGitArtifact;
}
/** One deterministic verifier observation. */
export interface TaskCheck {
    /** Stable check identity within the task run. */
    readonly id: string;
    /** Check outcome. */
    readonly status: CheckStatus;
    /** Sanitized diagnostic without candidate content dumps. */
    readonly detail: string | null;
}
/** Result of one synthetic evaluation. */
export interface TaskResult {
    /** Task identity copied from the manifest. */
    readonly taskId: string;
    /** Task revision copied from the manifest. */
    readonly taskVersion: string;
    /** Manifest hash used for traceability. */
    readonly manifestHash: string;
    /** Input hash used for traceability. */
    readonly inputHash: string;
    /** Hash of the normalized artifact, or `null` when the artifact could not be normalized. */
    readonly artifactHash: string | null;
    /** Evidence class; this phase never reports a model baseline. */
    readonly evidenceKind: 'synthetic';
    /** Baseline flag is always false in this phase. */
    readonly baseline: false;
    /** Overall outcome. */
    readonly status: TaskStatus;
    /** Sanitized top-level reason for unsupported or evaluation errors. */
    readonly detail: string | null;
    /** Individual checks in deterministic order. */
    readonly checks: readonly TaskCheck[];
    /** Declared metric, or `null` when the task declares none. */
    readonly metric: TaskMetric | null;
    /** 1 for pass, 0 for fail, `null` for error or unsupported. */
    readonly metricValue: number | null;
}
