import { TaskCatalog } from '../../src/tasks/catalog.ts'
import { parseTaskManifest } from '../../src/tasks/manifest.ts'
import type { TaskDefinition } from '../../src/tasks/types.ts'

const common = {
  suite: 'alaira-task-suite', suiteVersion: '1.0.0', version: '1.0.0',
  limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
  metric: { name: 'fixture-match', unit: 'ratio' },
}

/** Includes a read-only starter fixture; the two verifier targets are new output files. */
export const evaluatorFileTask = parseTaskManifest({
  ...common, id: 'synthetic-contract-files', title: 'Write two output files', modality: 'files',
  input: {
    instructions: 'Leave starter.txt unchanged. Write alpha.txt with alpha and beta.txt with beta.',
    fixtures: { 'starter.txt': 'preserve this input exactly' },
  },
  verifier: {
    kind: 'file-set', expected: {
      'alpha.txt': { kind: 'text', text: 'alpha' },
      'beta.txt': { kind: 'text', text: 'beta' },
    }, allowExtra: false,
  },
  requires: ['files'],
}, 'synthetic-evaluator-files')

export const evaluatorGitTask = parseTaskManifest({
  ...common, id: 'synthetic-contract-git', title: 'Make a git change', modality: 'git-snapshot',
  input: { instructions: 'Change the tracked file.', fixtures: { 'tracked.txt': 'before' } },
  verifier: { kind: 'git-snapshot', status: ' M tracked.txt' }, requires: ['git-snapshot'],
}, 'synthetic-evaluator-git')

function campaignTask(index: number): TaskDefinition {
  return parseTaskManifest({
    ...common, id: 'synthetic-campaign-' + String(index).padStart(2, '0'), title: 'Synthetic campaign case ' + index, modality: 'text',
    input: { instructions: 'Return the status for synthetic case ' + index + '.', fixtures: {} },
    verifier: { kind: 'json-subset', expected: { status: 'ok' } }, requires: ['text'],
  }, 'synthetic-campaign-' + index)
}

/** Twelve independent authored test cases ensure default-ratio splits have all three partitions populated. */
export const campaignCatalog = TaskCatalog.from(Array.from({ length: 12 }, (_, index) => campaignTask(index + 1)))
