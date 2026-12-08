/** Receipt-only continuation: never treat an interrupted attempt as an evaluated arm. */
export function selectRetainedArm(previous, plan, route) {
  const [old, ...rows] = previous
  if (old?.experiment !== 'development-only-scout' || old.surface !== 'read-label' ||
      plan.surface !== 'read-label' || !plan.requestGapMs ||
      plan.tasks?.length !== 1 || rows.length !== 3 ||
      rows.at(-1)?.terminal !== 'interrupted') throw Error('Not a resumable paced READ pair')
  const frozen = ['tasks','arms','policy','requestGapMs','paceDigest','inputBoundaryDigest',
    'readLabelDigest','observerDigest','taskDeadlineMs','completionLimitPerGeneration']
  for (const field of frozen) {
    if (plan[field] === undefined || JSON.stringify(old[field]) !== JSON.stringify(plan[field])) throw Error('Frozen plan mismatch: '+field)
  }
  if (JSON.stringify(old.route) !== JSON.stringify(route)) throw Error('Model route mismatch')
  const [saved, failed] = rows
  if (saved.task !== plan.tasks[0].id || failed.task !== saved.task ||
      !['base','target'].includes(saved.arm) || !['base','target'].includes(failed.arm) ||
      saved.arm === failed.arm || !['pass','fail'].includes(saved.status) ||
      saved.cost?.complete !== true || saved.policyAudit?.state !== 'complete' ||
      !Number.isSafeInteger(saved.cost.total) || !Number.isSafeInteger(saved.cost.modelCalls) ||
      !Number.isSafeInteger(saved.policyAudit.violations) || !Number.isSafeInteger(saved.usage?.inputTokens) ||
      !Number.isSafeInteger(saved.usage?.outputTokens) ||
      saved.usage.inputTokens + saved.usage.outputTokens !== saved.cost.total ||
      failed.status !== 'infra' ||
      !((failed.providerFailures?.RATE_LIMIT ?? 0) > 0 || failed.category === 'rate-limit')) {
    throw Error('No settled arm and typed rate-limited counterpart')
  }
  return {receipt:saved,pending:failed.arm}
}
