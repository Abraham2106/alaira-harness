---
kind: package-reference
description: "应用所有者选择的上下文预算，不改写已冻结的 agent 请求。"
---

# Alaira 上下文策略

[English](README.md) | 中文

## 概述

可选服务 `alairaContextPolicy` 通过现有 `agent/request` 和 `llm/stream` 事件，应用精确提供方/模型的上下文偏好。不改变原生内存分配、提示文本、工具、权限或历史会话数据。未安装插件或没有匹配 overlay 的配置保持原有行为。

## 配置

在 `llm` 旁挂载 `@deepseek-ai/dsh-alaira-context-policy`。必须提供不可变的 `deployment` 限制：`maxInputBytes`、`maxEstimatedInputTokens` 和 `maxOutputTokens`，均为正安全整数。这些值由所有者明确选择；包不提供通用硬件预算。`overlays` 默认为空数组，可通过现有 Plugins 设置表单编辑。Loader/config-editor 管理持久化、版本冲突和无效更新的原子拒绝。

每个 overlay 必须包含 `version: 1`、唯一 `id`、正整数 `revision`、不含内容的 `source`、精确 `provider`、精确 `model`，以及含上述三个字段的 `limits`。最多接受 128 个 overlay。未知字段、重复标识/路由和无效数值会拒绝整个更新。Compaction、spill、提示替换和权限设置均为不支持的字段。不要在标识中存储凭据或提示内容。

`inspect(provider, model, signal)` 返回规范化 overlay、其 SHA-256、有效限制及各限制的来源。适配器不报告容量时，后端容量保持 `unknown`。标识与限制决定哈希；键顺序不影响哈希。通过设置恢复先前有效的 overlay 会恢复相同策略与哈希；移除 overlay 仅禁用额外检查，不删除历史。

## 执行约束

Agent 请求 waterfall 在循环写入请求 header 前限制输出。直接 streaming 调用必须明确提供不超过有效上限的正整数 `maxTokens`。准入按 UTF-8 字节统计完整序列化 system/messages/tools/history envelope，并对其使用共享 token-meter 文本密度估算器。该 token 数是包含序列化开销的估算，不是 tokenizer，也不保证原生上下文一定容纳得下。已知后端容量进一步限制估算输入与输出之和。不支持的媒体在生成前失败。接受的请求保持不变，冻结的循环请求保留其标识。

Deployment 限制只能降低配置偏好。适配器窗口容量可进一步降低限制，绝不扩大 deployment 上限。在异步元数据解析期间更改 profile 会拒绝准备并要求重试。已准入的调用保留捕获的策略；编辑不追溯改写已完成的 run。取消信号传递到元数据解析和 streaming。销毁所属 fiber 会移除两个监听器。

## 模型体验

### 上下文准入

#### 模型看到的内容

接受的提示与工具不变，记录的输出上限可能更小。拒绝在生成前产生主机诊断，不会静默截断或注入策略提示。

#### Token 影响

不增加提示 token。输入准入使用明确标注的本地估算；提供方测量的 usage 仍由提供方负责。

#### KV Cache 影响

不调整原生上下文、不加载模型或替换 KV-cache，保留原有消息顺序与工具历史。

## 已知限制与后续工作

本包实现有限请求准入，并未完成整个 WP2.4。它不实现 compaction/spill 激活、每会话磁盘配额或秘密信息脱敏。启用这些可编辑设置前，必须先具备真实存储/后端保障。它不提供精确 tokenizer、媒体计价、profile UI、实验 ledger 或 sandbox 权限。适配器元数据查询可能执行提供方 I/O，不是被动 inventory 查询。原生溢出仍由后端处理。受支持的 web smoke 使用合成模型，实际运行 Gateway、AgentLoop、设置持久化和持久请求 header；不是原生推理证据。插件主动启用，不改变用户当前应用配置。
