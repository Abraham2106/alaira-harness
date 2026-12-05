// ADR-005 offline fixture. Never import into the production launcher.
const invalid = () => { throw new TypeError('Relevo inválido'); };
const idPattern = /^[a-z][a-z0-9-]{0,47}$/;
function id(value) {
  if (typeof value !== 'string' || !idPattern.test(value)) invalid();
  return value;
}
function shape(value, keys) {
  if (value === null || typeof value !== 'object' ||
      Object.getPrototypeOf(value) !== Object.prototype ||
      Object.keys(value).length !== keys.length ||
      keys.some(key => !Object.hasOwn(value, key))) invalid();
}
function amount(value) {
  if (!Number.isSafeInteger(value) || value < 0) invalid();
  return value;
}
function selected(values, allowed) {
  if (!Array.isArray(values) || values.length > allowed.size) invalid();
  const unique = new Set();
  for (const value of values) {
    if (!allowed.has(id(value)) || unique.has(value)) invalid();
    unique.add(value);
  }
  return Object.freeze([...unique]);
}

// candidate: JSON-parsed untrusted selection, never a source of authority.
// ledger: synthetic snapshot maintained by the fixture verifier, not the model.
export function makeHandoff(candidate, ledger) {
  shape(candidate, ['version', 'references', 'facts', 'hypotheses']);
  if (candidate.version !== 1) invalid();

  // Remaining budget comes from original ceilings and charges already booked.
  // This snapshot displays budget; it does not grant or reserve it.
  const tokenLimit = amount(ledger.tokenLimit);
  const tokensSpent = amount(ledger.tokensSpent);
  const callLimit = amount(ledger.callLimit);
  const callsSpent = amount(ledger.callsSpent);
  if (tokensSpent > tokenLimit || callsSpent > callLimit) invalid();

  const references = selected(candidate.references, ledger.verifiedReferences);
  const referenceSet = new Set(references);
  const facts = selected(candidate.facts, ledger.verifiedFacts);
  for (const fact of facts) {
    if (!referenceSet.has(ledger.verifiedFacts.get(fact))) invalid();
  }
  const hypotheses = selected(candidate.hypotheses, ledger.unverifiedHypotheses);
  if (hypotheses.some(hypothesis => ledger.verifiedFacts.has(hypothesis))) invalid();

  const completed = selected(ledger.completed, ledger.steps);
  const pending = selected(ledger.pending, ledger.steps);
  const completedSet = new Set(completed);
  if (pending.some(step => completedSet.has(step))) invalid();

  return Object.freeze({
    version: 1,
    objective: id(ledger.objective),
    references,
    facts,
    hypotheses,
    completed,
    pending,
    remaining: Object.freeze({ tokens: tokenLimit - tokensSpent, calls: callLimit - callsSpent }),
  });
}
