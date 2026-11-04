---
kind: package-reference
description: "配置可选的直连 Tailscale HTTP 载体，使用独立的到期令牌和精确的节点、会话授权。"
---

# Alaira Remote Control

[English](README.md) | 中文

## 概述

在单独且经过验证的 Tailscale IPv4 地址上提供现有 Connection 共享 API。准入需要独立令牌，以及本地 daemon 报告的稳定节点身份。此可选插件不包含在已发布 profile 中，默认关闭。远程 prompt、工具准入与真实双设备 tailnet 验证尚待完成；仅此组件不代表完整的 Remote Control 功能。

## 目录

- [使用本包](#use-this-package)
- [了解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与暂缓事项](#known-limitations-and-deferred-work)

<a id="use-this-package"></a>

## 使用本包

通过显式 Cordis 插件条目挂载默认服务导出。省略配置时保持 `enabled: false`，不打开监听端口。启用需要受信任的 Tailscale 可执行文件绝对路径、准确分配的 IPv4 地址，以及现有 Connection、RemoteAccess、凭据、本地 subprocess、审计和 tool-policy 服务。共享 API 必须保留 Gateway 授权。不创建账户，也不执行 Tailscale 安装、Serve 或 Funnel 命令。

每个 `grants` 条目声明 `node`（daemon 稳定节点 ID）、`sessions`（精确的已有会话 ID）及 `actions`（精确的 namespace/method 端点）。授权不包含 global 资源访问。`port: 0` 选择可用端口；仅在绑定并核对 socket 地址之后，`origin` 才可用。当前不支持 IPv6。携带浏览器 Origin 的请求会被拒绝：此载体目前服务于已认证的原生 HTTP 调用者，不提供浏览器 UI 或 WebSocket 流。

独立凭据引用默认是 `ALAIRA_REMOTE_CONTROL_TOKEN`，必须位于 `ALAIRA_REMOTE_CONTROL_` 命名空间中。启用时生成新的随机令牌并存入主机凭据存储。不通过 RPC、状态或审计返回密钥。仅供主机调用的 `rotateToken()` 替换令牌并断开旧调用者；`revoke()` 使其失效、关闭监听器并取消所属 Peer。TTL 默认是 900000 ms。撤销后存储中保留的值不可用，新实例会在监听前轮换令牌。存储保密性仍由凭据提供方负责。

<a id="understand-the-implementation"></a>

## 了解实现

请求使用 `Authorization: Bearer <token>` 和精确的绑定 Host header。每次请求重新解析凭据；替换或移除存储值后会拒绝旧令牌。身份仅来自直连 socket 来源及 `tailscale whois --json`；忽略转发身份 header。运行中的原生 daemon 必须通过 `tailscale status --json` 确认监听地址。查询使用本地受管理 subprocess 提供方，具有输出和时间限制；查询失败或进程范围未终止时拒绝准入。全局尝试次数、并发连接和请求体均受配置限制。分派前必须提交审计准入记录；不记录请求体、凭据、原始节点 ID 或路径。

<a id="model-experience"></a>

## 模型体验

### 远程载体

#### 模型看到的内容

不增加模型可见内容、工具或设置来源的参数。现有工具策略仍拒绝非 owner 的 prompt 准入；安装此载体不启用远程生成。

#### Token 影响

不增加 prompt 或工具 schema。

#### KV Cache 影响

不加载模型，不改写 prompt，也不改变 KV cache。

<a id="known-limitations-and-deferred-work"></a>

## 已知限制与暂缓事项

本地测试使用合成 daemon、凭据提供方和 loopback socket，不证明 tailnet 可达性。远程 prompt 准入、危险工具审批、后代进程约束、UI 交接、WebSocket 流，以及完整的拒绝和生命周期审计覆盖尚待完成。此处仅记录已认证节点的准入决策。不得以 owner 权限代替不可用的策略或 ledger。主机配置、可执行文件和凭据存储是受信任边界。直连 HTTP 依赖 Tailscale 传输加密，不绑定 LAN 或通配地址；不宣称适用于公网。
