/** Compute a transfer claim only from complete, comparable per-task receipts. */
const nat=n=>Number.isSafeInteger(n)&&n>=0
const fields=['model','suiteDigest','evaluatorDigest','auditPolicyDigest','feedbackDigest','tokenBudgetPerTask']
const incomplete=reason=>({status:'indeterminate',reason,promotion:false})
const someBad=(a,b)=>fields.some(k=>a[k]!==b[k])
const byTask=arm=>{
  if(!Array.isArray(arm?.tasks)||!arm.tasks.length) return null
  const index=new Map()
  for(const r of arm.tasks){
    if(typeof r.task!=='string'||!r.task||index.has(r.task)||!['pass','fail'].includes(r.status)||
      r.auditComplete!==true||r.costComplete!==true||!nat(r.violations)||!nat(r.tokens)||
      r.tokens>arm.tokenBudgetPerTask) return null
    index.set(r.task,r)
  }
  return index
}

export function compareRecipeTransfer(record){
  const base=record?.base, transferred=record?.transferred, tuned=record?.reoptimized
  if(!base||!transferred||!tuned) return incomplete('missing-arm')
  if(!fields.every(k=>k==='tokenBudgetPerTask'?nat(base[k])&&base[k]>0:typeof base[k]==='string'&&!!base[k])||
    someBad(base,transferred)||someBad(base,tuned)) return incomplete('incomparable-controls')
  if(transferred.frozenBeforeEvaluation!==true||transferred.usedHeldOutForPreparation!==false||
     tuned.frozenBeforeEvaluation!==true||tuned.usedHeldOutForPreparation!==false) return incomplete('preparation-not-isolated')
  const [b,a,c]=[base,transferred,tuned].map(byTask)
  if(!b||!a||!c||a.size!==b.size||c.size!==b.size||[...b.keys()].some(k=>!a.has(k)||!c.has(k)))
    return incomplete('non-paired-or-censored-tasks')
  const sum=m=>[...m.values()].reduce((n,r)=>n+r.tokens,0)
  const lost=(m)=>[...b].filter(([k,r])=>r.status==='pass'&&m.get(k).status!=='pass').length
  const marked=(m)=>[...m.values()].some(r=>r.violations>0)
  if(![...b.values()].some(r=>r.status==='pass')) return incomplete('success-floor-use-process-metrics')
  if(marked(b)||marked(a)||marked(c)) return incomplete('audit-violations')
  const improvement=sum(b)-sum(c), transferredSavings=sum(b)-sum(a)
  if(!nat(sum(b))||!nat(sum(a))||!nat(sum(c))||improvement<=0||!nat(transferred.preparationTokens)||
     !nat(tuned.preparationTokens)||tuned.preparationTokens===0) return incomplete('missing-positive-reference-savings')
  const recovered=transferredSavings/improvement, preparationFraction=transferred.preparationTokens/tuned.preparationTokens
  const transferredRegressions=lost(a), tunedRegressions=lost(c)
  return {status:!transferredRegressions&&!tunedRegressions&&recovered>=0.8&&preparationFraction<0.1?'meets-transfer-target':'does-not-meet-transfer-target',
    transferredRegressions,tunedRegressions,transferredSavings,reoptimizedSavings:improvement,recovered,preparationFraction,
    promotion:false}
}
