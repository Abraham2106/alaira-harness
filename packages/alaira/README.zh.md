---
description: "面向开发者的 Alaira 包索引：基于上游 Harness 服务的驱动注册与编排。"
kind: "package-group"
---

# Alaira 扩展

[English](README.md) | 中文

## 概述

本组通过已有 Harness 服务实现可选的 Alaira 编排，不替代上游 agent 循环、LLM 类型、会话持久化或工具执行器。

| 包 | 职责 |
| --- | --- |
| [kernel-contracts](kernel-contracts/README.zh.md) | 带版本的驱动声明与 Cordis 管理的注册 |
| [api-drivers](api-drivers/README.zh.md) | 已有 API 路由与显式的每次请求估算费用准入 |
| [context-policy](context-policy/README.zh.md) | 主动启用的精确路由上下文预算，在模型 dispatch 前执行 |
| [audit](audit/README.zh.md) | 主机拥有的仅追加记录，不导出会话内容或遥测 |
| [tool-policy](tool-policy/README.zh.md) | 主动启用的主机准入与已审计单调工具 guard；非本地集成待完成 |
| [task-suite](task-suite/README.zh.md) | 不可变合成任务目录与确定性产物验证器 |
| [harness-profile](harness-profile/README.zh.md) | 主机声明的可编辑路径和候选 diff 准入 |
| [proposer](proposer/README.zh.md) | 根据 held-in 失败证据显式提出模型或 agent（智能体）提案 |
| [self-improving](self-improving/README.zh.md) | 主动启用的候选评估和配置转换，并记录 journal |
| [userland](userland/README.zh.md) | 每模型归档修订和临时运行时快照 |
| [gate](gate/README.zh.md) | 固定接受规则和主机拥有的验证标记 |
| [experiment-ledger](experiment-ledger/README.zh.md) | 有界实验记录及接受评估与标记的原子记录对 |
| [remote-control](remote-control/README.zh.md) | 主动启用的直连 Tailscale 载体；远程 prompt、工具集成待完成 |

[驱动子系统](../../docs/subsystems/alaira-drivers.zh.md) 定义这些声明与上游模型、子 agent 和主机审计的关系。合成提供方属于 test-support，不包含在已发布 profile 中。
