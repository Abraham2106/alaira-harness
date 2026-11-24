---
description: "有界、由主机拥有的实验记录、验证标记和接受记录对的原子提交。"
kind: "package-reference"
---

# 实验 ledger

[English](README.md) | 中文

## 所有权与数据

`ExperimentLedger.open(path, maximum)` 使用显式保留上限打开由主机拥有的绝对 SQLite 路径。读取会验证 schema、连续序号及保留记录的哈希链。候选条目包含数值分区指标和适配器元数据；任务正文、提示词和会话内容会被拒绝。`exportSnapshot` 使用新的基础文件名及受限文件权限，在数据库旁写入一个已验证 JSONL 快照。它不发布 HTTP 端点或模型工具。

默认 Cordis 服务 `ExperimentLedgerHost` 注册包含 `enabled`、`path` 和 `maxRecords` 的 `alairaExperimentLedgerConfig`。它仅存储配置，且默认禁用。[自改进主机](../self-improving/README.zh.md) 显式拥有其活动 ledger I/O。

## 接受评估和标记

`issueAcceptedCandidateMark` 检查主机凭据，在同一个 SQLite 事务中提交接受的候选和验证标记。ledger 在持有写事务时比较预备 tip。tip 变化、标记无效、门控版本不匹配、保留上限不足或事务中断，都不会只留下接受记录。两个记录仍保留普通 version-1 布局和哈希链序号。

[门控](../gate/README.zh.md) 准备精确的接受摘要和标记字段。提交前崩溃时，其持久 journal 可以重试该预备记录对，无须重新调用模型。凭据不会被序列化。`issueVerificationMark` 仍为既有调用方提供独立主机操作，但不是原子提升路径。

## 模型体验

### 主机拥有的记录

#### 模型看到什么

本包不会将 ledger 记录、凭据或导出内容插入模型请求。

#### Token 影响

无。ledger 验证和存储不会添加请求文本或分派模型调用。

#### KV Cache 影响

无。本包不构建或重排模型上下文，也不管理模型驻留。

## 已知限制与待完成工作

哈希链和 SQL trigger 检测保留记录损坏及普通修改，不能防御特权主机替换整个数据库。验证开销随有界记录数线性增长。配置服务不会自动打开或迁移活动。指针激活是由门控及主机 journal 拥有的独立持久副作用；原子 ledger 记录对不使文件系统指针变更或回滚全局事务化。主机 ACL、保留上限变化及导出元数据的安全处理仍由部署方负责。

回滚条目可携带 `transition`，包含源/目标配置摘要和目标已有的可选标记。`appendCandidate` 可在写事务内要求 ledger 末端与预期一致。门控先写入该转换，再恢复文件系统指针。现有记录保留原字节和哈希；旧回滚记录仍可读取，但不能授权目标恢复。旧的严格读取器会拒绝新增字段。这不会改变 SQLite 表布局，也不会将指针写入纳入 SQL 事务。参见[迁移说明](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.zh.md)。

可选 `sealedDecision` 记录已注册检查、策略和两个检查点回执摘要，以及观测到的晚期回归次数。它要求回滚转换及显式 sealed 回归/消耗原因码，不携带 sealed 任务正文或得分向量。验证不能独立证明调用方曾查询模型；[独立主机操作](../self-improving/README.zh.md) 授权该字段前会读取已完成的预算回执。参见 [sealed 决策迁移](../../../docs/upgrade-guide/v0.2.1-rc.3/sealed-regression-rollback/guide.zh.md)。
