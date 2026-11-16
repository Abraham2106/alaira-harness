---
kind: upgrade-guide
description: "sealed 检查点运行器要求持久存储，并返回显式 token 和执行回执。"
---

# 持久 sealed 检查点存储

[English](guide.md) | 中文

## 变更

`SealedCheckpointRunnerOptions.statePath` 为必需项。检查点在主机拥有的 SQLite 数据库中作一次性预留；重启、失败和崩溃不再重置消耗。目录、注册项、分区、重复次数和查询上限与该数据库绑定。运行器返回结构化指标、token 总量、执行计数和比较标识，而非平面聚合值。缺失用量不再使用毫秒替代。

自改进主机支持独立 sealed 执行模式。普通 `start()` 不查询 sealed 数据，sealed 主机也不能运行普通活动。这不等于预注册或完成科学研究。

## 迁移

1. 查询前固定目录、sealed 分区、注册项、重复次数和 `nSl`。每个运行器设置受保护的绝对路径 `statePath`，重启后复用。旧内存运行器没有可可靠迁移的历史计数器；不得声称旧查询未消耗。
2. 读取 `result.metrics`、`result.cost`、`result.executions` 和 `result.comparison`。费用或执行不完整时，证据也不完整。所有者清理时调用 `close()`。失败评估在 `SealedCheckpointEvaluationError` 中保留测得费用。
3. Loader 集成须启动独立主机，配置 `executionMode: sealed` 及 `sealedEvaluation: { statePath, nSl, checkpoints }`。每个检查点包含 `id`、`taskRefDigest` 和准确归档 `profileDigest`。调用 `runSealedCheckpoint(id)` 而非 `start()`；不得将结果传给优化器。
4. 确认重启或竞争所有者在模型派发前拒绝已消耗 ID。保留中断预留，不重跑或虚构结果。将预算文件随研究证据归档；不支持通过删除或复制文件重置消耗。参见[运行器参考](../../../../packages/alaira/task-suite/README.zh.md)。
