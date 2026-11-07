---
kind: upgrade-guide
description: "当 subprocess 提供者无法提供由操作系统持有的进程范围时，llama.cpp 会拒绝启动。"
---

# llama.cpp 要求原生进程所有权

[English](guide.md) | 中文

## 变更

llama.cpp 之前允许 subprocess 提供者使用进程树回退。现在其服务器请求 `requireOwnedRange: true`；没有原生范围支持的提供者必须在创建目标前拒绝。省略此选项的普通 subprocess 请求保留原有行为。此要求控制进程所有权，不提供文件系统或网络隔离。

## 迁移

1. 在启用本地模型的 profile 中保留 `@deepseek-ai/dsh-subprocess-local`，并确保其原生 Windows Job runner 或 Linux scope 可用。SSH 和进程树回退不满足此要求。
2. 重启 profile 并加载一个本地 llama.cpp 模型。如果原生支持不可用，应解决提供者的启动诊断，而不是删除此要求。
3. 卸载模型并确认操作成功。范围关闭失败或结果不确定时，会保留所有权以便重试；这不代表 GPU 内存已经释放。
