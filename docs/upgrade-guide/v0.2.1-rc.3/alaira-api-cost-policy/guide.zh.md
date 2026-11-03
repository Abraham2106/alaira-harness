---
kind: upgrade-guide
description: "Web profile 的受保护 API 路由现在必须配置显式的每次请求估算费用策略。"
---

# 显式 API 请求费用策略

[English](guide.md) | 中文

## 变更

Web bundle 挂载 `alaira-api-drivers`。受保护路由（初始为 `openrouter` 和 `deepseek-official`）的请求现在必须在生成前具备精确 provider/model 费率及显式输出上限。此前这些路由无需此检查。上限用于本地估算，不代表提供方最终账单；不创建预留或周期余额。

## 迁移

1. 在 Cordis patch 中配置 `alaira-api-drivers` 条目。将 `providers` 设为需要保护的路由 id，包括自定义别名，并在 `policies` 下添加精确模型 id。
2. 提供全部[请求策略字段](../../../../packages/alaira/api-drivers/README.zh.md)，使用部署所有者核实的当前费率、来源参考、到期时间及选定的每次请求上限。插件不提供金额默认值。
3. 请求显式 `maxTokens` 必须不超过 `maxOutputTokens`。未知上下文、缺失或过期费率及超限估算都会在生成前拒绝。`alairaApiDrivers.status()` 不联系提供方即可检查配置声明。实时验证仍需已有账号及授权。
