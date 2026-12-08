import {test} from 'node:test'
import assert from 'node:assert/strict'
import {compareRecipeTransfer} from './compare-recipe-transfer.mjs'
const setup={model:'m',suiteDigest:'s',evaluatorDigest:'e',auditPolicyDigest:'a',feedbackDigest:'f',
  tokenBudgetPerTask:1000,frozenBeforeEvaluation:true,usedHeldOutForPreparation:false}
const row=(task,tokens,status='pass')=>({task,tokens,status,auditComplete:true,costComplete:true,violations:0})
const experiment={base:{...setup,tasks:[row('t',100),row('u',100,'fail')]},
  transferred:{...setup,preparationTokens:2,tasks:[row('t',60),row('u',60,'fail')]},
  reoptimized:{...setup,preparationTokens:30,tasks:[row('t',50),row('u',50,'fail')]}}
test('compares three frozen arms and charges preparation separately',()=>{
 const r=compareRecipeTransfer(experiment)
 assert.equal(r.recovered,0.8); assert.equal(r.preparationFraction,2/30)
 assert.equal(r.status,'meets-transfer-target'); assert.equal(r.promotion,false)
})
test('a rescue never cancels a regression, and different control fingerprints are refused',()=>{
 const swapped={...experiment,transferred:{...experiment.transferred,tasks:[row('t',60,'fail'),row('u',60)]}}
 assert.equal(compareRecipeTransfer(swapped).transferredRegressions,1)
 assert.equal(compareRecipeTransfer(swapped).status,'does-not-meet-transfer-target')
 assert.equal(compareRecipeTransfer({...experiment,transferred:{...experiment.transferred,evaluatorDigest:'changed'}}).reason,'incomparable-controls')
})
test('censored arms, floor and unrecorded optimization budget do not yield a transfer claim',()=>{
 assert.equal(compareRecipeTransfer({...experiment,reoptimized:null}).reason,'missing-arm')
 assert.equal(compareRecipeTransfer({...experiment,base:{...experiment.base,tasks:[row('t',100,'fail'),row('u',100,'fail')]}}).reason,'success-floor-use-process-metrics')
 assert.equal(compareRecipeTransfer({...experiment,transferred:{...experiment.transferred,preparationTokens:null}}).reason,'missing-positive-reference-savings')
})
