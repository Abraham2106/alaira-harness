import { LlmError, type GenerateOptions } from '@deepseek-ai/dsh-llm'
import { estimateMessage, estimateSystemMessage, estimateToolsTokens } from '@deepseek-ai/dsh-token-meter/estimate'
import type { RequestEstimate, RequestPolicy } from './types.ts'

/**
 * Validate owner-supplied tariffs at the configuration boundary, before requests can run.
 * @param policy Parsed configuration for one exact model.
 */
export function validatePolicy(policy:RequestPolicy):void{
  for(const value of [policy.inputMicroUsdPerMillion,policy.outputMicroUsdPerMillion,policy.maxEstimatedMicroUsd,policy.overheadTokens]){
    if(!Number.isSafeInteger(value)||value<0)throw new Error('API prices and limits must be nonnegative safe integers')
  }
  if(!Number.isSafeInteger(policy.maxOutputTokens)||policy.maxOutputTokens<1)throw new Error('API output limit must be a positive safe integer')
  const expiration=Date.parse(policy.validUntil)
  if(!Number.isFinite(expiration)||new Date(expiration).toISOString()!==policy.validUntil){
    throw new Error('API tariff expiration must be a canonical UTC ISO date')
  }
  if(!URL.canParse(policy.source))throw new Error('API pricing source must be a valid HTTPS reference')
  const source=new URL(policy.source)
  if(source.protocol!=='https:'||source.username||source.password)throw new Error('API pricing source must be credential-free HTTPS')
}

/**
 * Enforce one explicit estimated request ceiling without changing frozen Harness requests.
 * @param request Existing messages, tools and explicit output limit.
 * @param policy Exact-model tariff validated by the configuration parser.
 * @param contextWindow Adapter-declared context capacity, not guessed from a model name.
 * @param now Current host observation time.
 * @returns Content-free estimate; it does not certify the provider's eventual charge.
 */
export function estimateRequest(
  request:GenerateOptions,policy:RequestPolicy,contextWindow:number|undefined,now:number,
):RequestEstimate{
  if(Date.parse(policy.validUntil)<=now)throw new LlmError('The configured API tariff has expired','INVALID_CONFIG')
  const output=request.maxTokens
  if(output===undefined||!Number.isSafeInteger(output)||output<1||output>policy.maxOutputTokens){
    throw new LlmError('Set an explicit maxTokens within this API model request limit','INVALID_REQUEST')
  }
  if(request.messages.some(message=>message.content.some(block=>!['text','reasoning','tool-call'].includes(block.type)))){
    throw new LlmError('This API cost estimator supports text and tool calls; media requires a separate pricing policy','UNSUPPORTED_CONTENT')
  }
  const messageTokens=request.messages.reduce((total,message)=>total+estimateMessage(message),0)
  const systemTokens=estimateSystemMessage({ content:[{ type:'text',text:request.system??'' }] })
  const toolTokens=estimateToolsTokens(request.tools===undefined?undefined:{ tools:request.tools })
  const history=request.toolHistory
  const historyTokens=history===undefined?0:estimateToolsTokens(history)
    +history.updates.reduce((total,update)=>total+estimateToolsTokens({ tools:update.additions }),0)
  const input=messageTokens+systemTokens+toolTokens+historyTokens+policy.overheadTokens
  if(contextWindow===undefined||!Number.isSafeInteger(contextWindow)||!Number.isSafeInteger(input+output)||input+output>contextWindow){
    throw new LlmError(
      `Estimated API input: ${input} tokens, reserved output: ${output} tokens, adapter-declared context window: ${contextWindow??'missing'} tokens`,
      'INVALID_REQUEST',
    )
  }
  const units=BigInt(input)*BigInt(policy.inputMicroUsdPerMillion)+BigInt(output)*BigInt(policy.outputMicroUsdPerMillion)
  const microUsd=(units+999999n)/1000000n
  if(microUsd>BigInt(policy.maxEstimatedMicroUsd)){
    throw new LlmError(`Estimated API request cost ${microUsd} micro-USD exceeds its configured limit`,'INVALID_REQUEST')
  }
  return { inputTokens:input,outputTokens:output,microUsd:Number(microUsd),source:policy.source }
}
