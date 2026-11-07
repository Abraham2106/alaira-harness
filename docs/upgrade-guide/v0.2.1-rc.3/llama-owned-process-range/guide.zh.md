---
kind: upgrade-guide
description: "当 subprocess 提供者无法提供由操作系统持有的进程范围时，llama.cpp 会拒绝启动。"
---

# llama.cpp 要求原生进程所有权

[English](guide.md) | 中文

## 变更

llama.cpp 之前允许 subprocess 提供者使用进程树回退。现在其服务器请求 `requireOwnedRange: true`；没有原生范围支持的提供者必须在创建目标前拒绝。省略此选项的普通 subprocess 请求保留原有行为。此要求控制进程所有权，不提供文件系统或网络隔离。

GPU 服务器还会在 `dataDirectory/gpu-ownership.v1.sqlite` 中预留内存所有权。使用同一目录的参与实例不能同时加载。未确认的清理在重启后仍保留预留；尚不提供自动接管或崩溃协调恢复。此预留目前仅覆盖 llama.cpp。

## 迁移

1. 在启用本地模型的 profile 中保留 `@deepseek-ai/dsh-subprocess-local`，并确保其原生 Windows Job runner 或 Linux scope 可用。SSH 和进程树回退不满足此要求。
2. 先卸载模型并关闭旧实例，再重启 profile 并加载本地 llama.cpp 模型。旧版本不参与预留。如果原生支持不可用，应解决提供者的启动诊断，而不是删除此要求。
3. 卸载模型并确认操作成功。范围关闭失败或结果不确定时，会保留所有权以便重试；这不代表 GPU 内存已经释放。
4. 如果所有权处于隔离状态，应在拥有该资源的实例中重试 Unload。无法访问拥有者时，遗留记录需要原生状态协调确认；删除数据库不是受支持的接管方式。
