---
kind: package-reference
description: "将已有 API 路由发布为驱动，并拒绝超过显式估算费用上限的请求。"
---

# Alaira API 驱动

[English](README.md) | 中文

## 概述

Cordis 服务 `alairaApiDrivers` 通过 `alairaDrivers` 发布已有 LLM 路由，并在生成前检查配置的估算费用上限。Web bundle 挂载该服务，其他 profile 可主动启用。它复用提供方适配器和凭据处理。注册及状态检查不发送网络请求。不创建账号、支付、预算余额或预留账本。

`policies` 可在已有插件配置表单中编辑，并保存在 profile 补丁内。volatile 更新替换实时费率快照而不重建驱动；每个新请求读取并验证该快照。无效费率由宿主配置边界拒绝。凭据继续使用已有提供方凭据流程，不进入此表单。

## 配置与准入

与 `llm` 和 `alairaDrivers` 一同挂载。`providers` 列出受保护的路由 id，默认为 `openrouter` 和 `deepseek-official`。`policies` 默认为空字典；受保护请求缺少精确 provider/model 策略时会在生成前失败。自定义提供方别名必须列入 `providers` 才会受到此检查。

每个模型策略必须包含 `inputMicroUsdPerMillion`、`outputMicroUsdPerMillion`、`maxEstimatedMicroUsd`、`maxOutputTokens`、`overheadTokens`、`validUntil` 和 `source`。金额字段为非负安全整数，单位为微美元；费率以每百万 token 计。没有默认费率或金额上限。`validUntil` 是规范的 UTC ISO 时间戳，`source` 是部署所有者声明的 HTTPS 参考地址，不会自动获取。输入应使用适用的输入/缓存费率中的最高值。

请求必须显式提供不超过策略上限的正整数 `maxTokens`。对于发往有策略的受保护路由的 agent 请求，服务会用策略的 `maxOutputTokens` 补齐缺失的 `maxTokens`，并将更大的值降到该上限；直接的 `llm.stream` 调用不作改动。输入估算为序列化 system/messages/tools/history 的字节数加配置的封装预留值，并非分词器。输入估算加输出上限必须适配声明的上下文。费用采用整数运算并向上取整。未知或过期费率、未知上下文、不支持的媒体及超限估算都会在生成前失败。Harness 冻结请求保持不变。

普通 `llm.stream` 调用和已发布驱动调用使用同一检查。驱动保留上游工具和 chunk。释放桥接时只取消并关闭自身迭代器；原提供方继续拥有适配器及凭据。

## 模型体验

### 请求准入

#### 模型看到的内容

获准的 `GenerateOptions` 不添加提示文本或工具定义，直接交给已有提供方。被拒绝的请求在生成前产生主机诊断。

#### Token 影响

不添加模型 token。估算描述本地准入决定，并非提供方实测用量或账单保证。

#### KV Cache 影响

获准消息、顺序和工具历史保持不变。检查不加载本地模型，也不修改提示缓存。

## 已知限制与延期工作

当前支持文本、推理历史及工具调用；媒体计费需要独立实现。费率和封装预留由部署所有者提供，可能与提供方账单不同。需要账单上限时应配置提供方的 key 限额。没有周期预算、预留或对账功能。其他客户端的账号用量不在插件范围内。回环 HTTP 测试使用真实适配器和合成响应，不能证明当前云提供方可用性或账单准确度。实时验证需要已有账号及授权，仍需独立完成。

## 实时验证工具

仓库专用 `scripts/alaira-api-live-smoke.mjs` 从 stdin 读取显式提供的 OpenRouter key，不在终端回显或命令行参数中传递凭据。它从官方目录选择当前免费的文本、工具模型，并使用合成输入。`text`、`tools`、`cancel`、`agent` 和 `web` 模式报告不同范围：`agent` 测试产品 AgentLoop 及本地审计；`web` 在临时 home 中启动受支持的 `dsh web` profile，并通过 HTTP 调用已认证的 Gateway、SessionController。Web 模式只允许无害 echo 工具，关闭遥测、会话上传并限制模型调用次数。它不操作浏览器点击，不验证 DeepSeek 官方或 OpenCode 凭据，也不证明客户端取消后提供方停止计算。报告不含 key、prompt 或会话内容。执行前构建产物必须与源代码一致；旧 SessionController bundle 可能缺少准入 hook，因而正确拒绝工具。工具不挂载 Remote Control，也不修改用户 home。
