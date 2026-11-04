---
kind: package-reference
description: "将提示准入绑定到主机身份，并在工具执行前要求已提交审计的授权。"
---

# Alaira 工具策略

[English](README.md) | 中文

## 概述

可选 Cordis 服务 `alairaToolPolicy` 连接 Session Controller 主机准入 hook、真实工具流水线和本地审计存储。没有已记录主机准入的会话不能执行工具。它在可扩展审批之后添加最终单调 guard，其他 pre-execute listener 不能强制放行未经审计的调用。已发布 profile 尚未挂载；远程/评估执行及部署集成仍待完成。

## 准入与决定

配置必须提供 `revision` 标识及 `classes`，将精确工具名映射到 `read-only`、`workspace-write`、`network`、`process` 或 `admin`。没有自动分类或宽松兜底。未分类工具在 body 前失败。对于已认证本地所有者会话，已有工具和审批策略继续生效；分类本身不授予文件系统或网络权限。

`api-session/admit-prompt` waterfall 接收 Gateway 进程内 invocation，而非提示字段。已认证 owner principal 具有本地主机权限，但这不证明回环传输。非 owner 类型要求主机专用的 `registerAdmission` 提供方：它验证精确 invocation 和会话，并返回包含不透明 actor、非本地来源、撤销 signal、同步存活检查与异步逐调用授权的 `SessionAuthority`。无提供方或权限不可用时拒绝。没有主机 invocation 的内部调用也会被拒绝。没有远程 origin setter。

准入串行提交绑定写入，在入队前追加审计，并在启动时从保留事实重建 actor、来源绑定。主体或来源冲突导致恢复失败；已有本地聊天不会悄然成为远程主体拥有的聊天。可执行的非本地租约只存在于内存，不从审计恢复。新的已认证准入可以更新同一 actor 的租约，旧租约的待执行许可随之失效。提供方撤回、策略释放和租约撤销会取消审批等待、正在执行的工具 signal，并通过现有取消 API 取消所绑定的活动 agent。每次非本地模型请求都在分派前检查当前租约。不引入新的 Session 持久化事件。审计目录仍是可信主机边界；能重写数据库的特权主体也能替换这些绑定。

Pre-execute 要求非本地提供方确认精确调用的权限及实际隔离；效果分类本身不授予权限。非本地禁止 `admin`；评估还禁止 `process`、`network`。远程写入、网络和进程即使已有 pre-policy 放行，也要求显式审批。上游审批服务继续生效：`never` 拒绝请求，不跳过审批。在审批后、最终单调 guard 以及分派前的异步步骤重新检查授权。Guard 还检查绑定、当前租约及精确参数的内部摘要；摘要不持久化。Around-dispatch 等待结果追加，并区分取消与失败。审计错误隔离后续调用，但无法撤回之后结果写入失败前已完成的副作用。

Post-execute 为 earlier pre-policy listener 或最终 guard 在 body wrapper 运行前拒绝的调用提交拒绝记录。它保留已有操作标识，不重复已提交的结果。此覆盖要求调用到达该 post-execute listener；最终同步结果通知并未变成等待持久化的 hook。

## 模型体验

本地进程内后代仅在活动 AgentRegistry 确认运行时所有权、且经过验证的父 catalog 含有指向该精确子 agent 的 continuable 边时，继承已准入本地父级的 actor。仅有 header 血缘不授予权限。在子级模型请求或工具 preflight 前等待准入并提交审计。此路径不会把远程、评估权限转为本地权限；没有显式提供方时其后代仍不可用。已有的委派 sandbox、审批限制继续生效。

### 工具准入

#### 模型看到的内容

已有工具 schema 和消息保持不变。被拒绝的 `ToolExecution` 返回主机拒绝结果；审计事实或主体凭据不会进入模型提示。

#### Token 影响

没有新增提示或工具 schema。拒绝结果和已有审批行为保留上游 token 影响。

#### KV Cache 影响

不重写提示、不调整消息顺序、不加载模型。保留权限属于主机审计状态，独立于 KV cache。

## 已知限制与延期工作

RC 载体现在提供已认证 prompt 租约，但在原生隔离提供方实现前仍拒绝所有工具。授权矩阵测试使用合成提供方，不是 OS 隔离证据。尚无产品级评估准入提供方。G1 仍未关闭。Local-owner principal 不证明网络位置。已发布 Web profile 尚未启用此插件及完整工具分类清单。跳过 post-execute 的早期最终结果，或可信插件在两个策略 listener 前均短路的调用，可能缺少审计记录；完整拒绝覆盖仍待完成。可信主机插件可在流水线之外执行代码，不属于此 guard 权限范围。子 agent 准入、保留维护及已授权会话转移需要显式集成。策略读取不能替代原生 sandbox 执行。
