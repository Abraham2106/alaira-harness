export { ProposerHost } from './host.ts'
export {
  mineFailures,
  normalizeDinFailures,
  signatureKey,
  classifyHeldInFailureTrace,
  classifyDinFailure,
  FailureMinerError,
  FAILURE_DIAGNOSIS_BASIS,
  REFERENCE_HELD_IN_FAILURES,
  type DinFailureRecord,
  type EditableSurface,
  type EvidencePackage,
  type FailureDiagnosis,
  type FailureDiagnosisClass,
  type FailurePhi,
  type FailureSignatureGroup,
  type MineFailuresOptions,
} from './miner.ts'
export {
  assertWorktreeSigmaClean,
  createCandidateWorktree,
  extractWorktreeDelta,
  initFixtureGitRepo,
  writeUserlandFile,
  CandidateWorktreeError,
  type CandidateWorktreeHandle,
  type WorktreeChangedFile,
} from './worktree.ts'
export {
  buildProposerPrompt,
  assertProposerSampling,
  deriveProposerSeed,
  createDefaultModelProposerHook,
  extractJsonFromModelText,
  parseModelProposerPatches,
} from './model-json.ts'
export {
  ProposerAdapter,
  ProposerAdapterError,
  mapWorktreeDelta,
  type CandidateAuditRecord,
  type ProposerAdapterOptions,
  type ProposerSession,
  type ProposerAgentHook,
  type ProposerCandidate,
  type ProposerDriverContext,
  type ProposerEditPolicy,
  type ProposerModelHook,
  type ScriptedProposerPatch,
} from './proposer.ts'
export { default } from './host.ts'
