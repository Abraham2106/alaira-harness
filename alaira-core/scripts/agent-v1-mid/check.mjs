import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { recomputeExpected, taskIds } from './build.mjs';

const catalog = fileURLToPath(new URL('../../catalogs/agent-v1-mix/', import.meta.url));
const buildScript = fileURLToPath(new URL('./build.mjs', import.meta.url));
const names = taskIds.map(id => `${id}.task.json`).sort();
assert.equal(names.length, 8);
assert.equal(new Set(names).size, 8);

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
  assert.match(task.id, /^am-sum-0[1-8]-[a-z0-9]+(?:-[a-z0-9]+)*$/);
  assert.equal(filename, `${task.id}.task.json`);
  assert(typeof task.title === 'string' && task.title.trim(), filename);
  assert.deepEqual(task.metric, { name: 'task-complete', unit: 'ratio' });
  assert.deepEqual(task.requires, ['text']);

  exactKeys(task.input, 'instructions fixtures', filename);
  const { instructions, fixtures } = task.input;
  assert(typeof instructions === 'string' && instructions.trim(), filename);
  assert(fixtures && typeof fixtures === 'object' && !Array.isArray(fixtures), filename);
  const files = Object.entries(fixtures);
  assert(instructions.startsWith('Read the CSV files recursively under shards/.'), filename);
  assert(files.length >= 55 && files.length <= 85, filename);
  const directories = new Set(files.map(([path]) => path.slice(0, path.lastIndexOf('/'))));
  assert(directories.size >= 6 && directories.size <= 8, filename);
  assert.deepEqual(files.filter(([path]) => !path.endsWith('.csv')).map(([path]) => path),
    ['shards/units/factors.tsv'], filename);
  const factors = fixtures['shards/units/factors.tsv'].trimEnd().split('\n');
  assert.equal(factors[0], 'unit\tfactor');
  assert(factors.length >= 3 && factors.length <= 7, filename);
  for (const [path, content] of files) {
    assert.match(path, /^[a-z0-9][a-z0-9._-]*(?:\/[a-z0-9][a-z0-9._-]*)+$/);
    assert.equal(typeof content, 'string', path);
    assert(Buffer.byteLength(content) <= 4_000, path);
    if (path.endsWith('.csv')) {
      const rowCount = content.trimEnd().split('\n').length - 1;
      assert(rowCount >= 12 && rowCount <= 25, path);
    }
  }

  exactKeys(task.verifier, 'kind expected allowExtra', filename);
  assert.equal(task.verifier.kind, 'json-subset');
  assert.equal(task.verifier.allowExtra, false);
  const { expected } = task.verifier;
  assert(expected && typeof expected === 'object' && !Array.isArray(expected), filename);
  const values = Object.values(expected);
  assert(values.length >= 2 && values.length <= 3 && values.every(Number.isSafeInteger), filename);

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
console.log(`Format: ${tasks.length}/8`);

const recomputed = tasks.map(({ id, input, verifier }) => {
  const expected = recomputeExpected(id, input.fixtures);
  assert.deepEqual(verifier.expected, expected, id);
  return expected;
});
console.log(`Recomputed answers: ${recomputed.length}/8`);

for (const [index, task] of tasks.entries()) {
  const expected = recomputed[index];
  const accepts = answer => isDeepStrictEqual(answer, expected);
  assert(accepts(task.verifier.expected), task.id);
  for (const [field, value] of Object.entries(expected)) {
    const changed = value + 1;
    assert(!accepts({ ...expected, [field]: changed }), task.id);
    const missing = { ...expected };
    delete missing[field];
    assert(!accepts(missing), task.id);
  }
  assert(!accepts({ ...expected, extra: 1 }), task.id);
}
console.log(`Perturbed answers rejected: ${tasks.length}/8`);

const tempDirs = [];
try {
  for (let run = 0; run < 2; run++) {
    const cwd = mkdtempSync(resolve('.agent-v1-mid-check-'));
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
  console.log(`Byte-for-byte reproducibility: ${names.length}/8`);
} finally {
  // Remove only generated task files in each freshly allocated directory.
  for (const dir of tempDirs) {
    const generated = join(dir, 'catalog');
    const files = readdirSync(generated, { throwIfNoEntry: false });
    for (const name of files ?? []) {
      assert(names.includes(name), name);
      unlinkSync(join(generated, name));
    }
    if (files) rmdirSync(generated);
    rmdirSync(dir);
  }
}

