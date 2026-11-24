---
kind: upgrade-guide
description: "sealed 回滚决策要求已注册的配对回执，并向 ledger 条目新增可选决策元数据。"
---

# sealed 回归回滚

[English](guide.md) | 中文

## 变更

独立主机支持 `applySealedRegression(id)`，读取已完成检查点回执，而非接受调用方声明的得分或消耗布尔值。`paired-mean-v1` 在候选平均值严格下降时回滚到前一有效标记。它在恢复指针前，通过可选 ledger `sealedDecision` 元数据记录策略、两个回执摘要和晚期回归次数。

检查点回执包含每次重复的数值结果及驱动标识。仅含聚合值的历史回执不能授权该操作。现有记录不重写。旧的严格 ledger 读取器会拒绝新增元数据；SQLite 表布局和 Session 历史不变。

## 迁移

1. 一同升级 ledger 和检查点读取器。保留现有 ledger、预算、journal、归档和指针文件；不要删除元数据来强迫旧读取器接受记录。
2. 查询前配置 `sealedEvaluation.regressionChecks`，包含 `id`、`baselineCheckpointId` 和 `candidateCheckpointId`。两个注册检查点须引用同一 sealed 任务及不同归档配置。该决策策略绑定到预算标识；查询后新增或更改会拒绝重新打开该预算。不得清除已消耗查询来绕过拒绝。
3. 从独立 sealed 进程查询两个检查点。要求完整 token 观测、执行计数及匹配的计划/模型/评估器标识。当前候选及前一目标须有有效标记，且匹配已接受的套件和驱动。
4. 在独立主机调用 `applySealedRegression(id)`。决策期间不调用模型。回滚先存储回执证据及消耗，再恢复准确的前一标记；重复同一检查会完成中断写入，不新增 ledger 行。更新的提升或变化的证据会拒绝重放。
5. 保留仅含聚合值的历史回执供人工审查。不要虚构结果或重跑已消耗 ID 来补齐数据。此运行规则不是科学预注册或统计保证。参见[主机参考](../../../../packages/alaira/self-improving/README.zh.md)。
