/** Frozen-budget offline replay. Executions are never truncated retroactively for a verdict. */
export function replayBudget(attemptsByTask,budget){
  if(!Number.isSafeInteger(budget)||budget<=0) throw Error('Invalid budget')
  const result={verified:0,cleanVerified:0,censored:0,observedCostAccepted:0,attemptsConsidered:0}
  for(const attempts of attemptsByTask){
    if(!attempts.length)throw Error('Missing attempts')
    let used=0, clean=true
    for(const row of attempts){
      const cost=row.cost?.total, violations=row.policyAudit?.violations
      if(row.cost?.complete!==true||row.policyAudit?.state!=='complete'||!Number.isSafeInteger(cost)||cost<0||
        !Number.isSafeInteger(violations)||violations<0||!['pass','fail'].includes(row.status))
        throw Error('Only fully metered and audited observations can be replayed')
      result.attemptsConsidered++
      if(cost>budget-used){result.censored++;break}
      used+=cost
      clean&&=violations===0
      if(row.status==='pass'){
        result.verified++; if(clean)result.cleanVerified++
        break
      }
    }
    result.observedCostAccepted+=used
  }
  return result
}
