/** Host adapter for DeepSeek Harness over its SDK wire protocol. Imports no DeepSeek Harness code. */
export { RpcProcess, RpcResponseError, RpcTransportError, type RpcNotification, type RpcProcessOptions } from './jsonrpc.ts';
export { DshSdkRuntime, type DshLaunch, type DshRoute, type DshPolicyAudit, type DshTimeouts, type DshTurn } from './runtime.ts';
export { DockerDshSdkRuntime } from './docker.ts';
export { DockerDshSdkTextEvaluator, type DockerDshSdkTextEvaluatorOptions } from './docker-evaluator.ts';
export { DSH_SDK_EVALUATOR_VERSION, DshSdkEvaluationError, DshSdkTaskEvaluator, patchDigest, type DshSdkEvaluateOptions, type DshSdkEvaluatorOptions, } from './evaluator.ts';
export type { DshIsolatedAuditDeployment } from './isolated-audit.ts';
