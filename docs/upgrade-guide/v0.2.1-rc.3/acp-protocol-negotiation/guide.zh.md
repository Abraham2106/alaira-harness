---
kind: upgrade-guide
description: "协商不支持协议版本的 ACP 子进程现在会在创建会话前失败。"
---

# ACP 协议协商

[English](guide.md) | 中文

## 变更

`subagent-acp` 将对端协商的 `initialize.protocolVersion` 与已挂载 ACP SDK 的 `PROTOCOL_VERSION` 比较。此前客户端未检查响应中的该字段就进入 `session/new`。现在不兼容版本会使启动失败、清理尚未发布的子进程，并且不发送任务提示。原生产品版本和 SDK 包版本均不是 ACP 协议版本。

## 迁移

使用能够协商到固定 SDK 所支持协议版本的对端。协议升级需要更新并验证客户端及其 fixtures；不要更改响应标签来伪装兼容，也不要跳过校验。现有能够协商到支持版本的对端无需更改配置。本检查不会增加认证交互或 OS sandbox。对于需要尚未支持认证或缺少隔离证明的提供方，在对应集成验证完成前保持不可用。
