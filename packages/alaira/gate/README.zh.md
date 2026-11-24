---
description: "固定的 harness 接受规则、主机验证标记和可回滚的配置提升。"
kind: "package-library"
---

# Harness 接受门控

[English](README.md) | 中文

## 接受输入

`evaluateGate` 仅接受 held-in 和 held-out 质量均不回退、且至少一个分区严格提高的修改（R1），并要求零硬性违规（R2）、费用在配置上限内（R3）、编辑已准入且工具测试通过（R4），以及执行完整且有界（R5）。预注册消融可以省略 R2/R3，但不会禁用执行或编辑限制。

`areRequiredExecutionsComplete` 根据评估器的计划数量和观测结果检查 R5。普通任务失败属于有效的已完成执行。错误、不支持的任务或缺少观测均不能满足 R5。活动必须提供这些观测；声明数量不能证明工作已经执行。基线不完整时在提案前停止；候选不完整时被拒绝。

R3 比较全部要求的 held-in/held-out 执行的完整 token 总数，而不是相加分区平均值。用量缺失、负数、非有限数或不安全整数会被 R3 拒绝。提案开销计入活动累计预算，与候选执行器的 R3 比较分开。省略 R3 的消融不会取消活动预算执行。

新决策和标记使用 `gamma-3`。其标记 `artifactDigest` 标识完整归档配置；候选条目保留补丁的 `diffDigest`。历史 `gamma-1`/`gamma-2` 标记仍可读取，但其产物摘要代表 diff，不能授权自动恢复配置。

## 提升权限

提升要求主机标记凭据和经过验证的配置修订。主机将提升的修订绑定到实际评估的摘要。持久指针与 ledger 协调和回滚 API 操作这些修订。这些检查不能替代独立任务验证器、不可变评估数据、后端标识检查或操作系统隔离。

`promoteAcceptedCandidate` 要求提供配置存储，并在记录接受前验证归档目标。`latestVerifiedPromotion` 检查最新标记的门控版本、接受条目和指标摘要；后续回滚会阻止恢复旧提升。即使指针已活动，`reconcilePointerWithLedger` 仍验证归档，并仅将配置 hint 作为预期标识，不授权其选择其他配置。参见[迁移指南](../../../docs/upgrade-guide/v0.2.1-rc.3/profile-bound-promotion/guide.zh.md)。

`prepareAcceptedCandidate` 捕获接受条目、验证字段和精确 ledger tip。`commitPreparedPromotion` 验证归档，通过 [ledger 原子记录对](../experiment-ledger/README.zh.md) 提交接受及标记，再激活指针。持久意图通过 `parsePreparedPromotion` 解码。tip 变化时拒绝写入，不会静默重定基准。参见[原子提升指南](../../../docs/upgrade-guide/v0.2.1-rc.3/atomic-promotion/guide.zh.md)。

`rollbackAfterGateRegression` 要求传入配置存储。它验证前一归档及已保存的 `gamma-3` 标记，在预期 ledger 末端追加包含源配置和目标配置/标记的回滚记录，然后恢复指针。追加被拒绝时指针不变。`reconcileRollbackWithLedger` 幂等地完成中断恢复，忽略其他模型身份的转换，并尊重更新的提升。旧记录缺少转换数据或活动配置不符合预期时拒绝恢复。sealed 回归标签要求调用方报告已消耗 sealed 分区；主机请求的回滚不能证明独立 sealed 验证。参见[持久回滚迁移](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.zh.md)。

`expectedTransition` 将回滚请求绑定到观测到的源配置及已有标记的目标；其他激活状态会拒绝写入。归档准备后再次检查指针。`assertRollbackTargetMark` 对照紧邻的前一接受记录验证已保存标记。这些检查不能证明全局跨进程序列化。[独立 sealed 主机](../self-improving/README.zh.md) 使用存储观测并记录 `sealedDecision`；仅手动提供消耗布尔值不能建立该证据。
