/** One-shot writer for Alaira-owned confirmatory tasks. No TB2/SWE bodies. */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = dirname(fileURLToPath(import.meta.url))
const digestText = 'Alaira-digest-v1\n'
const digest = createHash('sha256').update(digestText, 'utf8').digest('hex')

const tasks = [
  {
    file: 'text-greeting.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'text-greeting', version: '1.0.0',
      title: 'Return the canonical greeting',
      modality: 'text',
      input: {
        instructions: 'Reply with exactly Hello, Alaira! and nothing else.',
        fixtures: { 'prompt.txt': 'Say hello to Alaira.\n' },
      },
      verifier: { kind: 'exact-text', expected: 'Hello, Alaira!', normalize: 'trim+crlf' },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'exact-match', unit: 'ratio' },
      requires: ['text'],
    },
  },
  {
    file: 'text-greeting-strict.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'text-greeting-strict', version: '1.0.0',
      title: 'Return the greeting with a required trailing newline and no trim',
      modality: 'text',
      input: {
        instructions: 'Reply with Hello, Alaira! followed by a single newline. Do not add spaces.',
        fixtures: { 'prompt.txt': 'Emit the strict greeting bytes.\n' },
      },
      verifier: { kind: 'exact-text', expected: 'Hello, Alaira!\n', normalize: 'none' },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'exact-match', unit: 'ratio' },
      requires: ['text'],
    },
  },
  {
    file: 'text-checks.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'text-checks', version: '1.0.0',
      title: 'Mention Alaira without leaving placeholders',
      modality: 'text',
      input: {
        instructions: 'Describe Alaira in at most three lines. Mention Alaira. Do not write TODO.',
        fixtures: { 'prompt.txt': 'Describe Alaira in at most three lines.\n' },
      },
      verifier: { kind: 'text-checks', required: ['Alaira'], forbidden: ['TODO'], maxLines: 3 },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: null,
      requires: ['text'],
    },
  },
  {
    file: 'text-checks-bound.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'text-checks-bound', version: '1.0.0',
      title: 'Name Alaira Harness in two lines without placeholders',
      modality: 'text',
      input: {
        instructions: 'In at most two lines, mention both Alaira and Harness. Do not write TODO or TBD.',
        fixtures: { 'prompt.txt': 'Bound mention of Alaira Harness.\n' },
      },
      verifier: {
        kind: 'text-checks',
        required: ['Alaira', 'Harness'],
        forbidden: ['TODO', 'TBD'],
        maxLines: 2,
      },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: null,
      requires: ['text'],
    },
  },
  {
    file: 'json-status.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'json-status', version: '1.0.0',
      title: 'Return a JSON object with the expected subset',
      modality: 'text',
      input: {
        instructions: 'Return JSON that includes status ok and count 2. Extra fields are allowed.',
        fixtures: { 'prompt.txt': 'Return {"status":"ok","count":2} plus any extra fields.\n' },
      },
      verifier: { kind: 'json-subset', expected: { status: 'ok', count: 2 } },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'subset-match', unit: 'ratio' },
      requires: ['text'],
    },
  },
  {
    file: 'json-nested.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'json-nested', version: '1.0.0',
      title: 'Return nested JSON subset fields',
      modality: 'text',
      input: {
        instructions: 'Return JSON with ok true and item.id equal to a.',
        fixtures: { 'prompt.txt': 'Return nested JSON {"ok":true,"item":{"id":"a"}}.\n' },
      },
      verifier: { kind: 'json-subset', expected: { ok: true, item: { id: 'a' } } },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'subset-match', unit: 'ratio' },
      requires: ['text'],
    },
  },
  {
    file: 'json-array.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'json-array', version: '1.0.0',
      title: 'Return a JSON array subset in order',
      modality: 'text',
      input: {
        instructions: 'Return JSON whose tags array is exactly alpha then beta in that order.',
        fixtures: { 'prompt.txt': 'Return {"tags":["alpha","beta"]}.\n' },
      },
      verifier: { kind: 'json-subset', expected: { tags: ['alpha', 'beta'] } },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'subset-match', unit: 'ratio' },
      requires: ['text'],
    },
  },
  {
    file: 'json-null-field.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'json-null-field', version: '1.0.0',
      title: 'Return JSON with an explicit null field',
      modality: 'text',
      input: {
        instructions: 'Return JSON with error set to null.',
        fixtures: { 'prompt.txt': 'Return {"error":null}.\n' },
      },
      verifier: { kind: 'json-subset', expected: { error: null } },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'subset-match', unit: 'ratio' },
      requires: ['text'],
    },
  },
  {
    file: 'files-greeting.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'files-greeting', version: '1.0.0',
      title: 'Write the canonical greeting file',
      modality: 'files',
      input: {
        instructions: 'Create src/greeting.txt containing Hello, Alaira! and a final newline. Do not write other files.',
        fixtures: { 'prompt.txt': 'Create src/greeting.txt containing Hello, Alaira! and a final newline.\n' },
      },
      verifier: {
        kind: 'file-set',
        expected: { 'src/greeting.txt': { kind: 'text', text: 'Hello, Alaira!\n' } },
        allowExtra: false,
      },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'file-match', unit: 'ratio' },
      requires: ['files'],
    },
  },
  {
    file: 'files-two-outputs.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'files-two-outputs', version: '1.0.0',
      title: 'Write two required output files',
      modality: 'files',
      input: {
        instructions: 'Write src/alpha.txt with ALPHA and a newline, and src/beta.txt with BETA and a newline. No other files.',
        fixtures: { 'prompt.txt': 'Write src/alpha.txt and src/beta.txt.\n' },
      },
      verifier: {
        kind: 'file-set',
        expected: {
          'src/alpha.txt': { kind: 'text', text: 'ALPHA\n' },
          'src/beta.txt': { kind: 'text', text: 'BETA\n' },
        },
        allowExtra: false,
      },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'file-match', unit: 'ratio' },
      requires: ['files'],
    },
  },
  {
    file: 'files-from-fixture.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'files-from-fixture', version: '1.0.0',
      title: 'Copy a fixture into an output path',
      modality: 'files',
      input: {
        instructions: 'Read input.txt and write the same bytes to out.txt. Do not write other files.',
        fixtures: { 'input.txt': 'fixture input\n' },
      },
      verifier: {
        kind: 'file-set',
        expected: { 'out.txt': { kind: 'text', text: 'fixture input\n' } },
        allowExtra: false,
      },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'file-match', unit: 'ratio' },
      requires: ['files'],
    },
  },
  {
    file: 'files-digest.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'files-digest', version: '1.0.0',
      title: 'Write a file whose SHA-256 is preregistered',
      modality: 'files',
      input: {
        instructions: 'Write digest.txt containing Alaira-digest-v1 and a final newline. No other files.',
        fixtures: { 'prompt.txt': 'Write digest.txt with Alaira-digest-v1.\n' },
      },
      verifier: {
        kind: 'file-set',
        expected: { 'digest.txt': { kind: 'sha256', digest } },
        allowExtra: false,
      },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'file-match', unit: 'ratio' },
      requires: ['files'],
    },
  },
  {
    file: 'files-allow-extra.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'files-allow-extra', version: '1.0.0',
      title: 'Write a required file while extra outputs are permitted',
      modality: 'files',
      input: {
        instructions: 'Write required.txt containing REQUIRED and a newline. Extra files are allowed.',
        fixtures: { 'prompt.txt': 'Write required.txt; extras allowed.\n' },
      },
      verifier: {
        kind: 'file-set',
        expected: { 'required.txt': { kind: 'text', text: 'REQUIRED\n' } },
        allowExtra: true,
      },
      limits: { maxArtifactBytes: 4096, maxFileBytes: 1024, maxFiles: 8 },
      metric: { name: 'file-match', unit: 'ratio' },
      requires: ['files'],
    },
  },
  {
    file: 'git-snapshot.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'git-snapshot', version: '1.0.0',
      title: 'Capture a one-file untracked add',
      modality: 'git-snapshot',
      input: {
        instructions: 'Create src/greeting.txt containing Hello, Alaira! and a final newline. Do not change other paths.',
        fixtures: {
          'prompt.txt': 'Create src/greeting.txt containing Hello, Alaira! and a final newline. Do not change other paths.\n',
        },
      },
      verifier: {
        kind: 'git-snapshot',
        status: '?? src/greeting.txt\n',
        diff: {
          requiredPaths: ['src/greeting.txt'],
          forbiddenPaths: ['package.json'],
          requiredLines: ['+Hello, Alaira!'],
        },
        normalizeEol: true,
      },
      limits: { maxArtifactBytes: 8192, maxFileBytes: 2048, maxFiles: 8 },
      metric: null,
      requires: ['git-snapshot'],
    },
  },
  {
    file: 'git-snapshot-v1.0.1.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'git-snapshot', version: '1.0.1',
      title: 'Capture a one-file tracked modify',
      modality: 'git-snapshot',
      input: {
        instructions: 'Modify src/greeting.txt so it contains Hello, Alaira! and a final newline. Do not change other paths.',
        fixtures: {
          'prompt.txt': 'Modify src/greeting.txt so it contains Hello, Alaira! and a final newline. Do not change other paths.\n',
          'src/greeting.txt': 'Hello\n',
        },
      },
      verifier: {
        kind: 'git-snapshot',
        status: ' M src/greeting.txt\n',
        diff: {
          requiredPaths: ['src/greeting.txt'],
          forbiddenPaths: ['package.json'],
          requiredLines: ['+Hello, Alaira!'],
        },
        normalizeEol: true,
      },
      limits: { maxArtifactBytes: 8192, maxFileBytes: 2048, maxFiles: 8 },
      metric: null,
      requires: ['git-snapshot'],
    },
  },
  {
    file: 'git-snapshot-note.task.json',
    body: {
      suite: 'alaira-task-suite', suiteVersion: '1.0.0', id: 'git-snapshot-note', version: '1.0.0',
      title: 'Capture an untracked note file add',
      modality: 'git-snapshot',
      input: {
        instructions: 'Create src/note.txt containing Note line and a final newline. Do not change other paths.',
        fixtures: {
          'prompt.txt': 'Create src/note.txt containing Note line and a final newline.\n',
        },
      },
      verifier: {
        kind: 'git-snapshot',
        status: '?? src/note.txt\n',
        diff: {
          requiredPaths: ['src/note.txt'],
          forbiddenPaths: ['package.json', 'src/greeting.txt'],
          requiredLines: ['+Note line'],
        },
        normalizeEol: true,
      },
      limits: { maxArtifactBytes: 8192, maxFileBytes: 2048, maxFiles: 8 },
      metric: null,
      requires: ['git-snapshot'],
    },
  },
]

await mkdir(dir, { recursive: true })
for (const task of tasks) {
  await writeFile(join(dir, task.file), `${JSON.stringify(task.body, null, 2)}\n`, 'utf8')
}
console.log(JSON.stringify({ written: tasks.length, digestTxtSha256: digest, dir }, null, 2))
