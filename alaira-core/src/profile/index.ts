/** Harness profile manifests, diff admission and kernel integrity verification. */

export type {
  CandidateChangedFile,
  CandidateDiffDecision,
  DiffBudget,
  HarnessEditDecision,
  HarnessProfile,
  KernelIntegritySpec,
  SurfaceManifest,
} from './types.ts'
export { DEFAULT_DIFF_BUDGET, parseDiffBudget } from './budget.ts'
export { admitCandidateDiffWith, admitHarnessEdit, FORBIDDEN_TOUCH_PREFIXES, isForbiddenHarnessTouch, type ContainedPathResolver } from './admit.ts'
export { admitCandidateDiff } from './worktree.ts'
export { assertRelativePosixPrefix, pathWithinSurface } from './posix-path.ts'
export {
  verifyKernelIntegrity,
  verifyKernelIntegritySync,
  hashRegularFileSync,
  sha256File,
  sha256Utf8,
} from './integrity.ts'
export { buildSurfaceManifest, computeManifestDigest } from './manifest.ts'
export { loadHarnessProfile, loadSurfaceManifest } from './profile.ts'
