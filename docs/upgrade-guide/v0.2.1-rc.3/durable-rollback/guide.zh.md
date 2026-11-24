---
kind: upgrade-guide
description: "持久回滚新增配置转换记录，并保留前一验证标记。"
---

# 持久配置回滚

[English](guide.md) | 中文

## 变更

回滚先记录源和目标摘要，再修改活动指针。指针文件可携带 `revertMarkDigest`；回滚条目可携带 `transition` 及可选 [sealed 决策元数据](../sealed-regression-rollback/guide.zh.md)。读取器接受旧记录且不重写其哈希，但旧的严格读取器会拒绝新字段。SQLite 表布局和 Session 历史不变。

`rollbackAfterGateRegression` 现在要求传入配置存储。恢复验证目标归档及已保存的标记，尊重更新的提升，并拒绝没有目标的旧回滚条目。主机请求的回滚不证明 sealed 检查点。

## 迁移

1. 一同保留现有 ledger、journal、配置归档和指针文件。创建新转换前升级全部读取器；不要删除字段以强迫旧读取器接受记录。
2. 将 `ModelHarnessProfileStore` 作为第四个参数传给 `rollbackAfterGateRegression`。依赖恢复的推理前先调用 `reconcileRollbackWithLedger`；自改进主机在启动时执行此操作。
3. 不要为历史回滚条目虚构目标或标记。恢复数据缺失或不一致时须由主机审查，并阻止自动继续。
4. 确认恢复得到记录中的配置及其已有标记，不增加模型调用或重复 ledger 行。已回滚的活动返回 `rolled_back`。参见[门控参考](../../../../packages/alaira/gate/README.zh.md)。
