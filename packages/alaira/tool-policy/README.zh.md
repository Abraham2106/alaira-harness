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

`api-session/admit-prompt` waterfall 接收 Gateway 进程内 invocation，而非提示字段。当前实现将已认证 owner principal 视为本地主机权限。此分类表示所有权权限，不证明回环传输。RC 传输/隔离准入实现前拒绝非 owner invocation。挂载此策略后，没有主机 invocation 的内部调用也会被拒绝。没有远程 origin setter。

准入在入队前追加审计事实，启动时从保留事实重建绑定。主体/来源冲突导致恢复失败。会话权限不会隐式替换。不引入新的 Session 持久化事件。审计目录仍是可信主机边界；能重写数据库的特权主体也能替换这些绑定。

Pre-execute 等待审计决定提交，再由已有审批服务处理 `ask`。审批及结果关联到同一操作。最终 registry guard 检查当前绑定及精确工具参数的内部摘要；摘要不持久化。Around-dispatch 等待结果追加后才返回。审计错误阻止授权并隔离后续调用，但不能撤回结果写入失败前已完成的副作用。此类操作保留未完成决定，等待对账。

## 模型体验

### 工具准入

#### 模型看到的内容

已有工具 schema 和消息保持不变。被拒绝的 `ToolExecution` 返回主机拒绝结果；审计事实或主体凭据不会进入模型提示。

#### Token 影响

没有新增提示或工具 schema。拒绝结果和已有审批行为保留上游 token 影响。

#### KV Cache 影响

不重写提示、不调整消息顺序、不加载模型。保留权限属于主机审计状态，独立于 KV cache。

## 已知限制与延期工作

当前部分实现尚不提供非本地工具；G1 未满足。没有 Tailscale 认证、远程权限矩阵、OS 隔离验证或评估准入。Local-owner principal 不证明网络位置。已发布 Web profile 尚未启用此插件及完整工具分类清单。未到达 pre-execute 的调用，以及可信插件在此 listener 前短路的调用，可能被单调 guard 拒绝但没有新增审计事实；完整拒绝覆盖仍待完成。可信主机插件可在工具流水线之外执行代码，不属于此 guard 权限范围。子 agent 准入、保留维护、已授权会话转移及 RC actor 绑定需要显式集成。策略读取不能替代原生 sandbox 执行。
