/** Nominate a prompt-only batching hypothesis from fixed-scope numeric development observations. */
const trigger=Object.freeze({minVerified:4,minReadCalls:48,minSubsequentInputFraction:0.75,minParallelReadBatch:6})
const hint='If you already know several independent relative paths you must read, request up to six reads together in one turn. Keep dependent or exploratory reads sequential and request only the files and ranges that the task needs. Wait for the results before deciding what to read next. Do not skip required evidence.'

export function proposeBoundedReadBatch(profile){
  if(profile?.schemaVersion!==1||profile.scope!=='four-approved-development-fixtures'||
    !Array.isArray(profile.traits)||profile.traits.length!==2) return null
  const base=profile.traits.find(r=>r.arm==='base')
  const nums=[base?.verified,base?.tasks,base?.tools?.read,base?.input,
    base?.firstRequestInput,base?.subsequentRequestInput,base?.toolFailures,base?.toolRepeats]
  if(nums.some(x=>!Number.isSafeInteger(x)||x<0)||base.verified!==trigger.minVerified||base.tasks!==base.verified||
    base.tools.read<trigger.minReadCalls||base.input<=0||base.firstRequestInput+base.subsequentRequestInput!==base.input||
    base.subsequentRequestInput/base.input<trigger.minSubsequentInputFraction||base.toolFailures>0) return null
  return {schemaVersion:1,stage:'unmeasured-development-hypothesis',component:'bounded-independent-read-batch',
    surface:'prompt',trigger,parameters:{maxIndependentReadsPerTurn:trigger.minParallelReadBatch},
    promptSuffix:hint,expectedEffect:'fewer model requests and less repeated input context',
    risk:'too many tool results can delay processing or crowd out useful context',
    baselineEvidence:{verified:base.verified,reads:base.tools.read,modelCalls:base.modelCalls,
      subsequentInputFraction:base.subsequentRequestInput/base.input},
    promotion:false}
}
