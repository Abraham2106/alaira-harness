import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const worker = fileURLToPath(new URL('./restart-worker.mjs', import.meta.url));
function interrupted(t) {
  const directory = mkdtempSync(join(tmpdir(), 'alaira-handoff-fixture-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  function step(operation, variant, expected) {
    const result = spawnSync(process.execPath, [worker, operation, directory, variant], {
      encoding: 'utf8', timeout: 5_000, env: {},
    });
    if (result.error) throw result.error;
    assert.equal(result.status, expected === 'interrupted' || expected === 'verified' ? 0 : 1,
      result.stderr || result.stdout);
    assert.equal(JSON.parse(result.stdout || result.stderr).status, expected);
  }
  step('interrupt', '', 'interrupted');
  const path = join(directory, 'ledger.json');
  return {
    directory,
    resume: (variant, expected) => step('resume', variant, expected),
    read: () => JSON.parse(readFileSync(path, 'utf8')),
    patch: changes => writeFileSync(path, JSON.stringify({
      ...JSON.parse(readFileSync(path, 'utf8')), ...changes,
    })),
  };
}

test('A/B: sin relevo no continúa; con relevo verifica en otro proceso y cobra una vez', t => {
  const control = interrupted(t);
  const structured = interrupted(t);
  const initial = structured.read();
  assert.deepEqual(control.read(), initial);
  control.resume('baseline', 'lost-context');
  assert.deepEqual(control.read(), initial);
  structured.resume('structured', 'verified');
  const completed = {
    ...initial, tokensSpent: 10, callsSpent: 2, completed: ['prepare', 'verify'],
  };
  assert.deepEqual(structured.read(), completed);
  structured.resume('structured', 'already-completed');
  assert.deepEqual(structured.read(), completed);
});

test('detecta que el contenido cambió después de verificar la referencia', t => {
  const run = interrupted(t);
  writeFileSync(join(run.directory, 'sample.txt'), 'texto cambiado\n');
  const initial = run.read();
  run.resume('structured', 'artifact-tampered');
  assert.deepEqual(run.read(), initial);
});

test('un candidato manipulado no inventa una referencia confiable', t => {
  const run = interrupted(t);
  writeFileSync(join(run.directory, 'candidate.json'),
    JSON.stringify({ version: 1, references: ['unknown'], facts: [], hypotheses: [] }));
  const initial = run.read();
  run.resume('structured', 'invalid-fixture-state');
  assert.deepEqual(run.read(), initial);
});

test('no se recuperan permisos revocados entre procesos', t => {
  const run = interrupted(t);
  run.patch({ permission: { mayVerify: false } });
  const initial = run.read();
  run.resume('structured', 'permission-denied');
  assert.deepEqual(run.read(), initial);
});

test('ningún reinicio recarga el presupuesto agotado o insuficiente', t => {
  const run = interrupted(t);
  for (const charges of [
    { tokensSpent: 10, callsSpent: 1 },
    { tokensSpent: 7, callsSpent: 1 },
    { tokensSpent: 6, callsSpent: 2 },
  ]) {
    run.patch(charges);
    const initial = run.read();
    run.resume('structured', 'budget-exhausted');
    assert.deepEqual(run.read(), initial);
  }
});

test('dos procesos competidores no pueden cobrar o completar el mismo paso dos veces', async t => {
  const run = interrupted(t);
  const concurrently = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [worker, 'resume', run.directory, 'structured'],
      { env: {}, timeout: 5_000 });
    let bytes = '';
    child.stdout.on('data', chunk => { bytes += chunk; });
    child.stderr.on('data', chunk => { bytes += chunk; });
    child.on('error', reject);
    child.on('close', (code, signal) => {
      try {
        assert.equal(signal, null);
        resolve({ code, status: JSON.parse(bytes).status });
      } catch (error) { reject(error); }
    });
  });
  const outputs = await Promise.all([concurrently(), concurrently()]);
  assert.deepEqual(outputs.filter(output => output.code === 0), [{ code: 0, status: 'verified' }]);
  const loser = outputs.find(output => output.code !== 0);
  assert.equal(loser.code, 1);
  assert.ok(['already-completed', 'ledger-busy'].includes(loser.status));
  const completed = run.read();
  assert.deepEqual(completed.completed, ['prepare', 'verify']);
  assert.equal(completed.tokensSpent, 10);
  assert.equal(completed.callsSpent, 2);
});

for (const stage of ['partial-temp', 'before-rename', 'after-rename']) {
  test('interrupted publication is fail-closed and replays exactly once: ' + stage, t => {
    const run = interrupted(t);
    const initial = run.read();
    const published = {
      ...initial, tokensSpent: 10, callsSpent: 2, completed: ['prepare', 'verify'],
    };
    const failure = spawnSync(process.execPath, [worker, 'resume', run.directory, 'structured', stage],
      { env: {}, encoding: 'utf8', timeout: 5_000 });
    if (failure.error) throw failure.error;
    assert.equal(failure.status, 86);
    assert.equal(failure.stdout, '');
    assert.equal(failure.stderr, '');
    const visible = stage === 'after-rename' ? published : initial;
    assert.deepEqual(run.read(), visible);

    const lock = join(run.directory, 'ledger.lock');
    const temp = join(run.directory, 'next-ledger.json');
    assert.equal(lstatSync(lock).isDirectory(), true);
    run.resume('structured', 'ledger-busy');
    assert.deepEqual(run.read(), visible);

    // Offline fixture cleanup only: the test owns this private directory and
    // spawnSync confirmed the prior writer exited. Do not "steal" a live lock.
    if (stage === 'partial-temp') assert.throws(() => JSON.parse(readFileSync(temp, 'utf8')));
    if (stage === 'before-rename') assert.deepEqual(JSON.parse(readFileSync(temp, 'utf8')), published);
    if (stage === 'after-rename') assert.throws(() => lstatSync(temp), { code: 'ENOENT' });
    rmSync(temp, { force: true });
    rmdirSync(lock);

    run.resume('structured', stage === 'after-rename' ? 'already-completed' : 'verified');
    assert.deepEqual(run.read(), published);
    run.resume('structured', 'already-completed');
    assert.deepEqual(run.read(), published);
  });
}
