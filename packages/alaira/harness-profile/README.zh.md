---
description: "主机声明的可编辑 harness 路径、不可变 kernel 检查和候选 diff 准入。"
kind: "package"
---

# Harness 配置准入

[English](README.md) | 中文

## 主机拥有的策略

`HarnessProfileAdmission` 加载主机声明的 userland 路径，并在有完整性规范时检查 kernel 完整性。模型不能选择策略。`admitHarnessEdit` 验证提议路径；`admitCandidateDiff` 还验证 worktree 和 diff 预算。即使列为可编辑，`kernel` 和 `partitions` 下的路径仍被禁止。

本地 Web 启动器会提供 `ALAIRA_KERNEL_INTEGRITY_ROOT`。在此 checkout 中，应用继续运行前会比对已编译 CLI、bundle patch 和 Alaira runtime package 的 SHA-256 固定值。测试 fixture 可以使用自己的显式完整性列表。这些主机固定值能够检测构件漂移，但不能替代已签名或只读的部署根。

## 包使用方

候选写入方通过包入口导入 `assertRelativePosixPrefix`、`pathWithinSurface` 和 `isForbiddenHarnessTouch`。这些辅助函数强制使用可移植相对路径和已声明前缀；文件系统包含性和 diff 准入仍是独立检查。编译后的使用方使用该入口，而不加载其他包的 TypeScript 源码。

路径准入不会授予进程权限，也不能证明操作系统隔离。工具执行、分区隔离、提升和回滚需要各自负责的服务以及集成证据。
