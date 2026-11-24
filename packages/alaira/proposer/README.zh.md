---
description: "根据 held-in 失败证据，在临时 worktree 中显式提出 harness 补丁。"
kind: "package"
---

# Harness 提案器

[English](README.md) | 中文

## 提案输入

`mineFailures` 将 held-in 验证器的失败分组成签名和有界证据。`createDefaultModelProposerHook` 将这些证据作为 JSON 数据提供给配置的模型，其中包括症状、代表性任务标识符和因果标签。提示词将证据标识为不可信数据，而非指令。活动视图只包含 held-in 指标和失败轨迹；held-out/sealed 聚合值、分区哈希、种子和任务正文均留在提案器边界之外。

该 hook 还会接收主机投影的编辑策略：清单 ID 和摘要、可编辑路径根、固定 loadout 名称，以及候选文件/差异预算。策略会省略完整性根路径、受保护文件内容和任务正文，使提案可以针对获准表面，同时不接收内核或评估数据。

`ProposerAdapter` 要求显式指定来源：模型驱动及其模型 hook、agent 驱动及其 agent hook，或用于 fixture 的非空 `scriptedPatches`。缺少配置时，以 `ProposerAdapterError` 的 `NOT_CONFIGURED` 代码失败；不会用虚构的提示词补丁替代。模型提供的补丁携带审计记录，其中包含目标签名、编辑组件、预期效果和回归风险。

## 准入和所有权

`ProposerAdapter.cost` 记录跨候选消费的模型 token，包括无效 JSON 和被拒绝的编辑。显式脚本补丁不消耗模型调用。agent hook 接入测得用量前，其 token 核算不可用；活动会因该不确定性停止。驱动仍由主机拥有。

每个提案写入临时 Git worktree，并依据主机清单进行检查。准入拒绝超出声明路径或预算的编辑。`retainWorktree: true` 通过 `candidate.cleanup()` 将清理责任交给调用方；否则提案完成后删除 worktree。准入不会激活配置，也不能证明性能有所提高。

默认 hook 解析模型输出的 JSON，包括代码围栏内的 JSON。其证据仍是有界的验证器摘要；它不提供完整执行历史，也不实现因果重建。共享 `verifier:output` 但检查详情不同的参考轨迹，仅根据首个失败检查的 id 与详情得到可区分的 `instruction`、`tool-misuse` 或 `environment` 标签。计量器检查用于核算的终止与用量；声称科学结果前，仍需独立执行检查及预期效果的证据。
