import * as module from './alaira-core/src/evals/diagnosis.ts'
const render=module.renderDiagnosisMarkdown
if(typeof render!=='function') throw new Error('renderer not exported')
const row=(caseKey,p,c,n,m,direction)=>({caseKey,family:'F1',category:'edge',previousPassRate:p,currentPassRate:c,
 previousExecutions:n,currentExecutions:m,direction})
const improving=[row('improve-a',0.25,0.75,11,13,'improved'),row('improve-b',0.25,0.75,9,13,'improved')]
const worsening=[row('regress-a',0.8,0.2,19,23,'worsened')]
const groups=[{family:'F2',category:'typical',reason:'example miss',failedChecks:['checkAlpha','checkBeta'],executions:17,cases:['case-a']}]
const standard={groups,improving,worsening,comparisons:[...improving,...worsening],hypothesisTemplate:'hypothesis placeholder'}
const hostile='left|right`\r\n# INJECTED_HEADING\r\n<img src=x>'
const stress={...standard,groups:[{...groups[0],reason:hostile,failedChecks:[hostile],cases:[hostile]}],
 improving:[{...improving[0],caseKey:hostile}]}
const empty={groups:[],improving:[],worsening:[],comparisons:[],hypothesisTemplate:'fixture'}
const freeze=o=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o)};return o}
const before=JSON.stringify(standard)
const main=render(freeze(standard))
console.log(JSON.stringify({main,empty:render(freeze(empty)),stress:render(freeze(stress)),stable:main===render(standard),pure:before===JSON.stringify(standard)}))
