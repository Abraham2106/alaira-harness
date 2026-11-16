---
kind: upgrade-guide
description: "Git diff 验证器要求完整路径 header 行，不再接受嵌入子串。"
---

# Git 验证器要求真实 diff header

[English](guide.md) | 中文

## 变更

任务套件此前接受出现在其他 diff 行内部的所需路径 header。现在路径检查匹配完整行。新增内容 `+diff --git a/file b/file` 不再证明 `file` 被修改；禁止路径检查同样只检查完整 header。

## 迁移

用可信 Git 重新捕获，不要在候选内容中插入 header 文本。重新评估依赖子串匹配的历史结果，不把它们提升为已验证成功。真实模型工具捕获应使用提供初始已跟踪文件的示例 `git-snapshot@1.0.1`。修订 `1.0.0` 原样保留。不迁移或删除会话、运行或审计数据。
