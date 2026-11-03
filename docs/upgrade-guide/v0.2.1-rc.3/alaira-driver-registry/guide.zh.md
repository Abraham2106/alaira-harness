---
kind: upgrade-guide
description: "自定义本地模型组合现在需要 Alaira 驱动注册表及原生已应用上下文读取。"
---

# 本地模型需要驱动注册表

[English](guide.md) | 中文

## 变更

`@deepseek-ai/dsh-host-local-models` 现在注入 `alairaDrivers`。此前，自定义 Cordis 组合可不挂载该服务而使用本地模型插件。已发布 Web bundle 已包含新增的注册表条目与依赖。

llama.cpp 驻留确认还要求认证 `/props` 提供 `default_generation_settings.n_ctx`。缺失或无效的已应用上下文现在会阻止 ready 状态；请求参数不再代替原生读取。

## 迁移

1. 自定义组合需在解析插件的 manifest 中包含 `@deepseek-ai/dsh-alaira-kernel-contracts`。在本地模型插件所在的 Cordis 条目数组中挂载 id 为 `alaira-drivers`、name 为 `@deepseek-ai/dsh-alaira-kernel-contracts` 的条目。已发布 Web bundle 已完成此配置。
2. 使用自定义 llama.cpp runtime 时，确保其 `/props` 响应包含 `is_sleeping` 和 `default_generation_settings.n_ctx`。端点继续使用认证回环地址。原生 smoke 使用的托管 runtime 提供这些字段。
3. 打开本地模型聊天，执行 Load 后再执行 Unload。清单的 `drivers` 包含已注册桥接；已加载引擎状态报告 `contextWindowSource: native`。无需迁移模型文件或 Session 日志。
