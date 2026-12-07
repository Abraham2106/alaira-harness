import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { baselineReport } from './baseline-report.mjs'

/** This is an offline projection only. It carries no fixture text, answers, messages, or held-out rows. */
export function projectDevelopmentEvidence(report) {
  if (report.phase !== 'baseline-held-in-only' || report.officialVerdict !== null ||
      report.tasksExpected !== 12 || report.tasks.length !== 12 ||
      new Set(report.tasks.map(row => row.id)).size !== 12) throw new Error('expected exactly the approved development cohort')
  const natural = report.tasks.filter(row=>row.state==='fail' && row.accountingMatched===true && row.auditViolations===0)
  const audit = report.tasks.filter(row=>Number.isSafeInteger(row.auditViolations) && row.auditViolations>0)
  const coverageComplete = report.completed === report.tasksExpected &&
    report.tasks.every(row=>['pass','fail'].includes(row.state) && row.accountingMatched===true && row.unsettledRequests===0)
  const settled = coverageComplete && report.usage.requestsWithoutSettlement === 0
  const result = !settled
    ? 'waiting-for-complete-baseline' : natural.length === 0 ? 'no-audited-natural-failure' : 'local-diagnostic-ready'
  return {phase:report.phase,status:result,coverage:{complete:report.completed,expected:report.tasksExpected},
    blockers:{
      notStarted:report.tasks.filter(row=>row.state==='not-started').length,
      pending:report.tasks.filter(row=>row.state==='pending').map(({id,rateLimit,unsettledRequests})=>
        ({id,rateLimit:rateLimit ?? null,unsettledRequests:unsettledRequests ?? 0})),
      requestsWithoutSettlement:report.usage.requestsWithoutSettlement,
    },
    eligibleNaturalFailures:(settled ? natural : []).map(({id,settled,providerResponses})=>({id,confirmedTokens:settled,providerResponses})),
    auditProblems:audit.map(({id,auditViolations})=>({id,violations:auditViolations})), externalProposerAuthorized:false}
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  try { console.log(JSON.stringify(projectDevelopmentEvidence(baselineReport(resolve(process.argv[2]??'.runtime/campaigns'))),null,2)) }
  catch(e) { console.error(e.message); process.exitCode=1 }
}
