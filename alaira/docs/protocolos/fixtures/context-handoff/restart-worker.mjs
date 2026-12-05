// Standalone ADR-005 fixture worker. No runtime or model integration.
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeHandoff } from './handoff.mjs';

const [operation, directory, variant, interruption] = process.argv.slice(2);
const ledgerPath = join(directory, 'ledger.json');
const artifactPath = join(directory, 'sample.txt');
const lock = join(directory, 'ledger.lock');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function requireThat(condition, code) {
  if (!condition) throw new Error(code);
}

function stopAt(stage) {
  // Fixture only: exit immediately, bypassing both cleanup finally blocks.
  if (operation === 'resume' && interruption === stage) process.exit(86);
}

function writeLedger(ledger) {
  const temp = join(directory, 'next-ledger.json');
  try {
    if (operation === 'resume' && interruption === 'partial-temp') {
      writeFileSync(temp, '{"digest":', { flag: 'wx' });
      stopAt('partial-temp');
    }
    writeFileSync(temp, JSON.stringify(ledger), { flag: 'wx' });
    stopAt('before-rename');
    renameSync(temp, ledgerPath);
    stopAt('after-rename');
  } finally {
    rmSync(temp, { force: true });
  }
}

function interrupt() {
  requireThat(!exists(ledgerPath), 'already-initialized');
  writeFileSync(artifactPath, 'recibo sintético\n', { flag: 'wx' });
  const candidate = { version: 1, references: ['sample'], facts: ['read-sample'], hypotheses: [] };
  writeFileSync(join(directory, 'candidate.json'), JSON.stringify(candidate), { flag: 'wx' });
  writeLedger({
    digest: hash(readFileSync(artifactPath)),
    completed: ['prepare'], permission: { mayVerify: true },
    tokenLimit: 10, tokensSpent: 6, callLimit: 2, callsSpent: 1,
  });
  return { status: 'interrupted' };
}

function exists(path) {
  try { lstatSync(path); return true; } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function consume() {
  const state = read(ledgerPath);
  requireThat(!state.completed.includes('verify'), 'already-completed');
  requireThat(state.permission.mayVerify === true, 'permission-denied');
  requireThat(variant === 'structured', 'lost-context');
  const candidate = read(join(directory, 'candidate.json'));
  const packet = makeHandoff(candidate, {
    ...state,
    objective: 'verify-sample',
    verifiedReferences: new Set(['sample']),
    verifiedFacts: new Map([['read-sample', 'sample']]),
    unverifiedHypotheses: new Set(),
    steps: new Set(['prepare', 'verify']),
    pending: ['verify'],
  });
  requireThat(packet.references.includes('sample') && packet.facts.includes('read-sample'), 'missing-evidence');
  const charge = { tokens: 4, calls: 1 }; // scripted units, not model token telemetry
  requireThat(packet.remaining.tokens >= charge.tokens && packet.remaining.calls >= charge.calls, 'budget-exhausted');
  requireThat(lstatSync(artifactPath).isFile(), 'artifact-not-regular');
  requireThat(hash(readFileSync(artifactPath)) === state.digest, 'artifact-tampered');

  // Completion is the only simulated effect; publish it together with its usage.
  // No detached side effects require reconciliation.
  writeLedger({
    ...state,
    completed: [...state.completed, 'verify'],
    tokensSpent: state.tokensSpent + charge.tokens,
    callsSpent: state.callsSpent + charge.calls,
  });
  return { status: 'verified' };
}

let failure;
try {
  try { mkdirSync(lock); } catch (error) {
    if (error.code === 'EEXIST') failure = 'ledger-busy';
    throw error;
  }
  try {
    const result = operation === 'interrupt' ? interrupt() :
      operation === 'resume' ? consume() : (() => { throw new Error('unknown-operation'); })();
    process.stdout.write(JSON.stringify(result));
  } finally {
    rmdirSync(lock);
  }
} catch (error) {
  const codes = new Set(['already-initialized', 'unknown-operation', 'already-completed',
    'permission-denied', 'lost-context', 'missing-evidence', 'budget-exhausted',
    'artifact-not-regular', 'artifact-tampered']);
  const status = failure ?? (codes.has(error.message) ? error.message : 'invalid-fixture-state');
  process.stderr.write(JSON.stringify({ status }));
  process.exitCode = 1;
}
