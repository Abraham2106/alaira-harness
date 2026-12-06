import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { recomputeExpected, taskIds } from './build.mjs';

const catalog = fileURLToPath(new URL('../../catalogs/agent-v1/', import.meta.url));
const buildScript = fileURLToPath(new URL('./build.mjs', import.meta.url));
const names = taskIds.map(id => `${id}.task.json`).sort();
assert.equal(names.length, 24);
assert.equal(new Set(names).size, 24);

function exactKeys(value, keys, label) {
  assert(value && typeof value === 'object' && !Array.isArray(value), label);
  assert.deepEqual(Object.keys(value).sort(), keys.split(' ').sort(), label);
}

function validate(task, filename) {
  exactKeys(task, 'suite suiteVersion id version title modality input verifier metric requires', filename);
  assert.equal(task.suite, 'alaira-task-suite');
  assert.equal(task.suiteVersion, '1.0.0');
  assert.equal(task.version, '1.0.0');
  assert.equal(task.modality, 'text');
  assert.match(task.id, /^ag-[a-z]+-0[1-4]-[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(filename, `${task.id}.task.json`);
  assert(typeof task.title === 'string' && task.title.trim(), filename);
  assert.deepEqual(task.metric, { name: 'task-complete', unit: 'ratio' });
  assert.deepEqual(task.requires, ['text']);

  exactKeys(task.input, 'instructions fixtures', filename);
  const { instructions, fixtures } = task.input;
  assert(typeof instructions === 'string' && instructions.trim(), filename);
  assert(fixtures && typeof fixtures === 'object' && !Array.isArray(fixtures), filename);
  const files = Object.entries(fixtures);
  assert(files.length >= 5 && files.length <= 15, filename);
  for (const [path, content] of files) {
    assert.match(path, /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)+$/);
    assert.equal(typeof content, 'string', path);
  }

  exactKeys(task.verifier, 'kind expected allowExtra', filename);
  assert.equal(task.verifier.kind, 'json-subset');
  assert.equal(task.verifier.allowExtra, false);
  const { expected } = task.verifier;
  assert(expected && typeof expected === 'object' && !Array.isArray(expected), filename);
  const values = Object.values(expected);
  assert(values.length > 0 && values.every(value =>
    Number.isSafeInteger(value) || typeof value === 'string' ||
    (Array.isArray(value) && value.every(item => typeof item === 'string'))), filename);

  const output = /\n\nOutput: respond with a single JSON object and nothing else: no Markdown fences and no commentary\. Use exactly these fields:\n((?:- \w+ \([^\n]+\)\n)+)Format example \(different data, shape only\): (\{[^\n]+\})$/.exec(instructions);
  assert(output, filename);
  const fields = [...output[1].matchAll(/^- (\w+) /gm)].map(match => match[1]);
  assert.deepEqual(fields.sort(), Object.keys(expected).sort(), filename);
  const example = JSON.parse(output[2]);
  exactKeys(example, fields.join(' '), filename);
  assert(!isDeepStrictEqual(example, expected), filename);
}

assert.deepEqual(readdirSync(catalog).filter(name => name.endsWith('.task.json')).sort(), names);
const tasks = names.map(name => {
  const task = JSON.parse(readFileSync(join(catalog, name), 'utf8'));
  validate(task, name);
  return task;
});
console.log(`Format: ${tasks.length}/24`);

const recomputed = tasks.map(({ id, input, verifier }) => {
  const expected = recomputeExpected(id, input.fixtures);
  assert.deepEqual(verifier.expected, expected, id);
  return expected;
});
console.log(`Recomputed answers: ${recomputed.length}/24`);

for (const [index, task] of tasks.entries()) {
  const perturbed = structuredClone(task.verifier.expected);
  const [field, value] = Object.entries(perturbed)[0];
  if (Array.isArray(value)) value.push('perturbed');
  else perturbed[field] = typeof value === 'number' ? value + 1 : value + '-perturbed';
  assert(!isDeepStrictEqual(perturbed, recomputed[index]), task.id);
}
console.log(`Perturbed answers rejected: ${tasks.length}/24`);

const tempDirs = [];
try {
  for (let run = 0; run < 2; run++) {
    const cwd = mkdtempSync(join(tmpdir(), 'agent-v1-check-'));
    tempDirs.push(cwd);
    execFileSync(process.execPath, [buildScript], { cwd, stdio: 'inherit' });
  }
  const generated = tempDirs.map(dir => join(dir, 'catalog'));
  for (const dir of generated) assert.deepEqual(readdirSync(dir).sort(), names);
  for (const name of names) {
    const first = readFileSync(join(generated[0], name));
    assert(first.equals(readFileSync(join(generated[1], name))), `Builds differ for ${name}`);
    assert(first.equals(readFileSync(join(catalog, name))), `Catalog differs for ${name}`);
  }
  console.log(`Byte-for-byte reproducibility: ${names.length}/24`);
} finally {
  // These are the exact directories returned by mkdtempSync for this run.
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
}
