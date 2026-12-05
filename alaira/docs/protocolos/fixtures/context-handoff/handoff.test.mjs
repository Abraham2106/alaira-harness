import assert from 'node:assert/strict';
import test from 'node:test';
import { makeHandoff } from './handoff.mjs';

function fixture() {
  return {
    candidate: { version: 1, references: ['receipt-a'], facts: ['assertion-a'], hypotheses: ['guess-b'] },
    ledger: {
      objective: 'check-inventory',
      verifiedReferences: new Set(['receipt-a', 'receipt-b']),
      verifiedFacts: new Map([['assertion-a', 'receipt-a'], ['assertion-b', 'receipt-b']]),
      unverifiedHypotheses: new Set(['guess-b']),
      steps: new Set(['verify-a', 'verify-b']),
      completed: ['verify-a'],
      pending: ['verify-b'],
      tokenLimit: 1_000,
      tokensSpent: 875,
      callLimit: 10,
      callsSpent: 9,
    },
  };
}

test('recupera IDs verificados, preserva la distinción de estados y deriva el saldo', () => {
  const { candidate, ledger } = fixture();
  assert.deepEqual(makeHandoff(candidate, ledger), {
    version: 1, objective: 'check-inventory', references: ['receipt-a'],
    facts: ['assertion-a'], hypotheses: ['guess-b'], completed: ['verify-a'],
    pending: ['verify-b'], remaining: { tokens: 125, calls: 1 },
  });
});

test('rechaza duplicados, artefactos no verificados y hechos sin su referencia', () => {
  const { candidate, ledger } = fixture();
  for (const change of [
    { references: ['receipt-a', 'receipt-a'] },
    { references: ['receipt-z'] },
    { references: ['receipt-b'] },
    { facts: ['assertion-b'] },
  ]) assert.throws(() => makeHandoff({ ...candidate, ...change }, ledger), /Relevo inválido/);
});

test('no permite ascender hipótesis a hechos ni mezclar ambos registros', () => {
  const { candidate, ledger } = fixture();
  assert.throws(() => makeHandoff({ ...candidate, facts: ['guess-b'] }, ledger), /Relevo inválido/);
  assert.throws(() => makeHandoff({ ...candidate, hypotheses: ['assertion-a'] }, ledger), /Relevo inválido/);
  ledger.unverifiedHypotheses.add('assertion-a');
  assert.throws(() => makeHandoff({ ...candidate, hypotheses: ['assertion-a'] }, ledger), /Relevo inválido/);
});

test('relevar dos veces desde el mismo registro nunca recarga ni reserva saldo', () => {
  const { candidate, ledger } = fixture();
  const before = makeHandoff(candidate, ledger);
  assert.deepEqual(makeHandoff(candidate, ledger).remaining, before.remaining);
  ledger.tokensSpent = 1_000;
  ledger.callsSpent = 10;
  assert.deepEqual(makeHandoff(candidate, ledger).remaining, { tokens: 0, calls: 0 });
  for (const invalid of [1_001, -1, NaN, 0.25]) {
    ledger.tokensSpent = invalid;
    assert.throws(() => makeHandoff(candidate, ledger), /Relevo inválido/);
  }
});

test('ningún permiso o dato libre cruza el relevo; sus errores no reflejan datos del agente', () => {
  const { candidate, ledger } = fixture();
  const sentinel = 'do-not-emit-opaque-fixture-data';
  ledger.permissions = Object.freeze({ grant: sentinel, revoked: true });
  ledger.sessionPath = sentinel;
  ledger.toolOutput = sentinel;
  const packet = makeHandoff(candidate, ledger);
  assert.ok(!JSON.stringify(packet).includes(sentinel));
  assert.ok(!Object.hasOwn(packet, 'permissions'));
  assert.ok(Object.isFrozen(packet) && Object.isFrozen(packet.remaining));
  for (const change of [
    { permissions: ['write'] }, { remaining: { tokens: 900 } },
    { note: sentinel }, { hypotheses: [sentinel] }, { references: ['../' + sentinel] },
  ]) assert.throws(() => makeHandoff({ ...candidate, ...change }, ledger), {
    name: 'TypeError', message: 'Relevo inválido',
  });
});

test('no deja un paso terminado en la lista que se debe retomar', () => {
  const { candidate, ledger } = fixture();
  assert.throws(() => makeHandoff({ ...candidate, pending: ['verify-a'] }, ledger), /Relevo inválido/);
  ledger.pending.push('verify-a');
  assert.throws(() => makeHandoff(candidate, ledger), /Relevo inválido/);
});
