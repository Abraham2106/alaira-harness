---
kind: upgrade-guide
description: "提升将接受与验证共同提交，并以完整持久预备数据支持重试。"
---

# 原子提升记录

[English](guide.md) | 中文

## 变更

门控提升在同一个 SQLite 事务中提交候选接受和其 `gamma-3` 验证标记。任一次插入失败都不会只发布接受记录。记录布局及历史哈希链保持不变。

journal 现在保存完整 `PreparedPromotion`：接受元数据、验证字段及预期 ledger tip，不含凭据或任务正文。恢复时，在未变化的 tip 上提交精确记录对，或协调已提交的记录对，不重复推理。

## 迁移

1. 直接主机提升继续使用 `promoteAcceptedCandidate`。持久编排器使用 `prepareAcceptedCandidate`，在已验证 journal 中保留预备数据，再调用 `commitPreparedPromotion`。标准自改进主机会自动执行这些操作。
2. 主机授权的原子 ledger 记录对使用 `issueAcceptedCandidateMark`。分开的 `appendCandidate` 和 `issueVerificationMark` 仍可用于既有用途，但不得用来实现提升事务。
3. 使用相同活动、套件、驱动和门控策略恢复。ledger tip 变化时拒绝新提交，不得静默替换保存的预期 tip。重试已提交记录对时不得再次追加。
4. 保留历史部分记录和旧的不完整意图。它们缺少自动重试所需的完整预备数据，会明确失败。不得虚构缺失指标、截断 ledger 或从配置 hint 签发标记。先通过可信主机协调，再启动新注册的活动。
5. 指针激活在 ledger 事务之后执行，仍可恢复。回滚使用独立的[持久转换](../durable-rollback/guide.zh.md)。参见 [ledger 参考](../../../../packages/alaira/experiment-ledger/README.zh.md)。
