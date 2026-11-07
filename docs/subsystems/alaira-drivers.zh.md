# Alaira 驱动

可选的 [context policy](../../packages/alaira/context-policy/README.zh.md) 通过现有 Agent/LLM 事件，执行精确路由的字节、估算输入和输出预算。`ContextOverlay` 与 `ContextPolicySnapshot` 声明在其 `src/types.ts`；deployment 限制只能降低可编辑偏好，未知后端容量保持未知。输出上限在 dispatch 前进入持久请求 header。这不会激活 compaction/spill、授予工具权限或调整原生上下文。

[English](alaira-drivers.md) | 中文

本地引擎调度器对进程内原生操作排序，为明确的用户工作提供相对近期自动准备任务的五秒优先偏移。它保留活动所有权，在用户明确 Load 时提升已排队的匹配 llama.cpp 准备任务，并让旧后台任务先于新到达的用户工作执行。取消等待者不会释放其他所有者。这一策略不持久化 GPU 所有权、不授权接管，也不证明原生卸载；持久 fencing 与资源回读仍是独立工作。

可选的 [kernel-contracts](../../packages/alaira/kernel-contracts/README.zh.md) 服务提供 `ctx.alairaDrivers`，注册带版本的实现并返回声明，不探测或启动后端。模型操作复用 [LLM 流式协议](llm-streaming.zh.md)，委派执行复用[子 agent](../../packages/subagent/subagent/README.zh.md)的请求与所有权协议。驱动类型声明位于 `packages/alaira/kernel-contracts/src/types.ts`，不引入平行的消息或会话格式。

注册插件通过 `ctx.effect` 管理返回的释放函数。清理期间或失败后解析会失败，标识保留至清理成功。元数据不能证明原生就绪，也不授予文件系统、网络或工具权限；这些职责仍属于原生资源所有者和工具执行流水线。

驱动审计输入包含主机分配的调用、会话、驱动标识，以及准入来源、阶段、时间和原生读取事实。追加 Promise 表示写入已提交。存储、认证主体绑定、工具审批与保留策略由主机审计实现负责。这些声明不授予驱动伪造审计、权限或验证决定的权力。

一致性辅助函数检查流终态、agent 结果句柄释放和审计追加前缀保留。[合成测试设施](../../packages/test-support/driver-fake/README.zh.md)在不使用原生资源的情况下测试失败和清理路径。硬件、提供方、操作系统隔离和持久化存储声明必须由各自实现提供独立证据。

[API 驱动服务](../../packages/alaira/api-drivers/README.zh.md)通过同一模型协议发布已有提供方路由。其检查对受保护的 `llm.stream` 调用执行显式的每次请求估算费用限制；费率由部署声明。提供方适配器保留凭据和传输所有权，桥接负责自身取消和迭代器清理。注册与状态检查不请求提供方。这些检查不能证明提供方账单，也不能替代实时提供方证据。

仅主机可用的[审计服务](../../packages/alaira/audit/README.zh.md)将严格的 `AuditFact` 事实保存在带版本的 `AuditRecord` 中。它独立于 Session 格式和网络遥测。调用者须等待写入提交后才能发布特权决定；身份绑定与工具集成仍由准入/策略所有者负责。保留哈希链检测内部损坏，但不声称能防止特权主机主体替换整个数据库。

主动启用的[工具策略服务](../../packages/alaira/tool-policy/README.zh.md)将主机提示准入连接到审计事实及已有单调工具 guard。未绑定会话和未分类工具会安全拒绝。主机专用 `SessionAdmission` 提供方为非 owner 调用者签发临时 `SessionAuthority` 租约；持久化 actor、来源绑定不会恢复可执行租约。`ToolEffect` 分类调用，不证明隔离。审批后和分派前重新检查授权，撤回时取消活动任务。远程副作用要求显式审批；非本地管理权限及评估中的网络、进程执行被禁止。原生隔离提供方、评估准入及已发布 profile 部署仍待完成。

可选的 [Remote Control 载体](../../packages/alaira/remote-control/README.zh.md) 仅在本地 daemon 验证后绑定单独的 Tailscale IPv4 监听器。它组合独立的到期凭据、由 socket 推导的节点身份、精确的会话和端点授权，以及已提交的准入审计。其主机提供方只为存活且由此载体拥有的 Peer 签发 prompt 租约，令牌轮换或到期时撤销；没有原生隔离实现时明确不授权任何工具。它复用 Connection HTTP bridge 及已审计工具策略。本地 fixture 不证明产品 Gateway 分派、tailnet 可达性或 OS 隔离。

`AuditStatus`（声明于 `packages/alaira/audit/src/types.ts`）报告验证后的记录数、容量、剩余空间、链头及需核查的操作标识。只有可信主机消费者可以查询状态或导出已刷新到磁盘的 JSONL 快照；导出不删除保留记录。工具策略根据活动 Agent 归属观察模型流，记录不含内容的关联决定和结果。缺少终态的流保持 unavailable，不记为成功。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxalairaapidrivers--apidrivers"></a>

### `ctx.alairaApiDrivers` — `ApiDrivers`

Tariffs are explicit deployment configuration; a missing or expired tariff never authorizes a request.

```ts cordis-catalog
/** Inspect declarations without resolving credentials, loading catalogs or making network requests.
 * @returns Protected routes, registration facts and the count of explicitly configured model tariffs.
 */
status():{ provider:string;adapterRegistered:boolean;configuredModels:number }[]
```

Source: [`packages/alaira/api-drivers/src/index.ts`](../../packages/alaira/api-drivers/src/index.ts)

<a id="ctxalairaaudit--audit"></a>

### `ctx.alairaAudit` — `Audit`

Host-only audit capability; no remote RPC, tool or network exporter is registered.

```ts cordis-catalog
/**
 * Commit a host observation before returning authorization or an outcome.
 * @param fact Strict observation without prompt, arguments, credentials or file content.
 * @returns Committed envelope; failures propagate to the calling operation.
 */
async append(fact:AuditFact):Promise<AuditRecord>

/**
 * Read and verify the retained log through the host capability.
 * @returns Ordered detached records; corruption fails without deleting evidence.
 */
async read():Promise<AuditRecord[]>

/** Inspect capacity and unfinished effects without replaying them or modifying historical facts.
 * @returns Verified chain head and operations requiring host reconciliation; admission grants are not actions.
 */
async status():Promise<AuditStatus>

/** Export one verified snapshot beside the database through the trusted host capability only.
 * @param name New basename ending in .jsonl; existing files are never overwritten.
 * @returns Snapshot count and checksum after flush; no live records are removed or rotated.
 */
async exportSnapshot(name:string):Promise<{ records:number;sha256:string }>
```

Source: [`packages/alaira/audit/src/index.ts`](../../packages/alaira/audit/src/index.ts)

<a id="ctxalairacontextpolicy--contextpolicy"></a>

### `ctx.alairaContextPolicy` — `ContextPolicy`

Deployment bounds are fixed; the existing settings editor owns durable, atomic overlay changes.

```ts cordis-catalog
/** Resolve an exact profile against current adapter metadata, without initiating generation.
 * @param provider Existing provider route; unconfigured routes pass through unchanged.
 * @param model Exact model id, never a fallback or wildcard.
 * @param signal Cancellation for adapter-owned metadata resolution.
 * @returns Current preferences, hash, applied bounds and known/unknown window; no transcript content.
 */
async inspect(provider: string, model: string, signal?: AbortSignal): Promise<ContextPolicySnapshot | null>
```

Source: [`packages/alaira/context-policy/src/index.ts`](../../packages/alaira/context-policy/src/index.ts)

<a id="ctxalairadrivers--driverregistry"></a>

### `ctx.alairaDrivers` — `DriverRegistry`

Drivers remain reserved and unavailable if their cleanup cannot confirm resource release.

```ts cordis-catalog
/**
 * Register one model driver; the owning plugin attaches the returned cleanup with `ctx.effect`.
 * @param driver Existing adapter operations plus versioned identity and disposal.
 * @returns Idempotent cleanup that removes the entry only after owned resources are released.
 */
registerModel(driver: ModelDriver): () => Promise<void>

/**
 * Register one agent driver without starting a task.
 * @param driver Upstream subagent operations plus versioned identity and disposal.
 * @returns Idempotent cleanup to attach to the registering plugin's fiber.
 */
registerAgent(driver: AgentDriver): () => Promise<void>

/**
 * Resolve an available model driver, without loading it.
 * @param id Host registry identity.
 * @returns Registered implementation; absent or disposing registrations fail visibly.
 */
model(id: DriverId): ModelDriver

/**
 * Resolve an available agent driver, without starting a process.
 * @param id Host registry identity.
 * @returns Registered implementation; no fallback provider is selected.
 */
agent(id: DriverId): AgentDriver

/**
 * Enumerate declarations without invoking any native inventory or credential provider.
 * @returns Detached metadata and registration cleanup state; these are not native readiness claims.
 */
list(): { metadata: DriverMetadata; disposing: boolean }[]
```

Source: [`packages/alaira/kernel-contracts/src/index.ts`](../../packages/alaira/kernel-contracts/src/index.ts)

<a id="ctxalairaremotecontrol--remotecontrol"></a>

### `ctx.alairaRemoteControl` — `RemoteControl`

Independent listener; no local browser credential, forwarded identity or owner principal is accepted.

```ts cordis-catalog
/**
 * Replace the dedicated host credential and disconnect every old Peer/socket.
 * The secret is available only through the injected host credential store, never in this result.
 */
async rotateToken():Promise<void>

/** Stop admission, invalidate the token, close listener and cancel all owned Peer scopes. */
async revoke():Promise<void>
```

Source: [`packages/alaira/remote-control/src/index.ts`](../../packages/alaira/remote-control/src/index.ts)

<a id="ctxalairatoolpolicy--toolpolicy"></a>

### `ctx.alairaToolPolicy` — `ToolPolicy`

No unbound session inherits local authority; the registry guard is final after extensible approval policy.

```ts cordis-catalog
/**
 * Register one non-owner host admission provider in the calling plugin's fiber.
 * @param kind - exact principal kind; owner and duplicate providers are forbidden.
 * @param resolve - validates transport identity and returns ephemeral scoped authority.
 * @returns disposer withdrawing the provider and invalidating its retained leases.
 */
registerAdmission(kind:string,resolve:SessionAdmission):()=>void
```

Source: [`packages/alaira/tool-policy/src/index.ts`](../../packages/alaira/tool-policy/src/index.ts)

<a id="ctxscripteddrivers--scripteddrivers"></a>

### `ctx.scriptedDrivers` — `ScriptedDrivers`

Creates synthetic drivers and binds their registration/cleanup to the fixture plugin's fiber.

```ts cordis-catalog
/**
 * Create and register one model fixture, without running it.
 * @param id Unique test registry identity and provider route.
 * @param script Bounded synthetic output and termination steps.
 * @returns Fixture with observable resource counters.
 */
model(id: DriverId, script: readonly ScriptStep<StreamChunk>[]): ScriptedModelDriver

/**
 * Create and register one agent fixture, without starting a turn.
 * @param id Unique test registry identity and provider route.
 * @param script Bounded synthetic output and termination steps.
 * @returns Fixture preserving owned-run disposal and upstream result semantics.
 */
agent(id: DriverId, script: readonly ScriptStep<ContentBlock>[]): ScriptedAgentDriver
```

Types: [ContentBlock](llm-streaming.zh.md) · [StreamChunk](llm-streaming.zh.md)

Source: [`packages/test-support/driver-fake/src/index.ts`](../../packages/test-support/driver-fake/src/index.ts)
<!-- END GENERATED cordis-surface -->
