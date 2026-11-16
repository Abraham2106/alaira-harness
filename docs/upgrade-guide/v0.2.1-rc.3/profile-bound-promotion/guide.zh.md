---
kind: upgrade-guide
description: "Gamma-3 将验证标记绑定到归档配置，并恢复已提交的提升意图。"
---

# 绑定配置的提升恢复

[English](guide.md) | 中文

## 变更

`gamma-3` 验证标记的 `artifactDigest` 表示完整归档配置。候选条目保留补丁的 `diffDigest`。JSON/SQLite 布局及历史记录不变，由门控版本区分含义。旧的仅 diff 标记仍可读取，但不能用于自动恢复配置。

活动在 ledger 和指针副作用前记录提升意图。重启后完成匹配的已提交提升，不增加模型调用或新标记，并保留前一配置的回滚目标。journal 读取现在验证摘要和连续序号。仅有意图不能授权激活。

## 迁移

1. 保留现有 ledger、journal、配置归档和指针。不要覆盖旧标记，也不要将 `gamma-1`/`gamma-2` 的 diff 摘要重新解释为配置标识。用当前门控重新评估并提升，生成绑定配置的新标记。
2. 向 `promoteAcceptedCandidate` 传入 `ModelHarnessProfileStore`，现在该参数为必需。协调 hint 必须匹配最新标记密封的配置。后续回滚或归档损坏会拒绝恢复。
3. 使用相同活动 ID、套件、驱动和门控策略恢复。`start()` 会在下一次评估前完成恢复。当前写入方保存完整预备记录对，可在同一 ledger tip 上重试提交。策略变化、意图不匹配或不完整时明确失败；保留状态，不要通过删除记录绕过检查。
4. journal payload 的 `digest` 保留给写入方。payload 被改动或序号缺失时视为不可信。有效历史记录无须重写。新的 `promotion_intent` 步骤需要更新后的读取方，不支持降级写入方或读取方。
5. 接受和标记的事务恢复请遵循[原子提升迁移](../atomic-promotion/guide.zh.md)，包括第一次插入后的崩溃。回滚有独立的[持久转换迁移](../durable-rollback/guide.zh.md)。参见[门控参考](../../../../packages/alaira/gate/README.zh.md)。
