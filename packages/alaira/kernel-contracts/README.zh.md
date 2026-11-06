---
description: "通过已有 Harness 协议注册带版本的模型与 agent 驱动，管理清理所有权并执行一致性检查。"
kind: "package-reference"
---

# Alaira 内核驱动

[English](README.md) | 中文

## 概述

Cordis 服务 `alairaDrivers` 管理带版本的模型与 agent 驱动注册和发现。Web bundle 为本地引擎集成挂载它；其他 profile 可主动启用。注册不会加载模型、启动子进程、连接提供方或授予工具权限。

## 协议与所有权

`ModelDriver` 复用 `LlmAdapter.stream/listModels/resolveModel`，包括 `GenerateOptions`、`StreamChunk` 和 `ToolSchema`。`AgentDriver` 复用上游子 agent 请求、父 Agent、能力声明和执行句柄生命周期。结果可附带已有 `LlmFailure`，在不改变上游停止原因的情况下区分截止时间与调用方取消。元数据包含 API 版本1及实现标识；声明不代表后端兼容性已验证。

注册插件通过 `ctx.effect` 管理 `registerModel` 或 `registerAgent` 返回的清理函数。同类驱动的重复标识会失败。清理幂等，等待 `driver.dispose()` 成功释放资源后才删除注册。清理期间以及清理失败后，解析拒绝返回该驱动，标识保持保留。本注册表不实现 GPU 调度或原生模型驻留。

使用 `dsh-timeout.deadline` 和 `DriverError.deadlineCode` 组合调用方信号与截止时间，并在操作结束时释放 deadline。现有请求只接收其 `signal`。`DriverError.fromSignal` 将先发生的截止时间映射为 `TIMEOUT`，调用方取消映射为 `ABORTED`，不暴露调用方取消原因。适配器负责停止原生任务并等待资源释放。

`RoutedModelDriver` 将一个已有 `llm` 路由绑定到 `ModelDriver`。它保留 LLM 中间件、请求内容、工具声明、loop 请求来源和冻结状态，并添加自有取消信号。错误路由、已取消请求及释放后的调用在分派前失败。释放同步关闭准入，取消并等待自有迭代器，然后只执行一次提供方资源清理。清理失败时保持不可用。辅助类不拥有传输、模型文件或 GPU 策略；这些职责仍属于提供方。

成功一致性检查会拒绝错误及取消终态；终态取消不代表提供方成功运行。

## 工具、事件与审计

模型输出上游 tool-call 内容块，不执行主机工具。Agent 权限仍由主机负责。`DriverTool` 和 `DriverSessionEvent` 复用上游声明，不新增持久化事件。`DriverAuditRecord` 和 `DriverAuditSink` 定义不含内容的主机调用事实与已提交追加义务；本包不实现持久化审计后端。原生引擎、模型、版本和设备事实必须来自实际读取，不能从注册成功推断。

## 一致性检查

`src/conformance.ts` 检查发现、解析、完整流式结果、agent 句柄清理，以及通过调用方写入器与读取验证审计追加前缀保留。使用方还必须针对自身实现检查错误、取消、截止时间和释放行为。合成测试位于 `packages/test-support/driver-fake`；通过这些测试不代表真实提供方、持久化存储或硬件资源释放已验证。

## 模型体验

### 驱动注册

#### 模型看到什么

没有变化。`DriverMetadata` 留在主机侧，请求与流式输出保持 `GenerateOptions` 和 `StreamChunk`。

#### Token 影响

注册与发现不增加 token。

#### KV Cache 影响

无。注册不加载或卸载权重，也不改变提示词。

## 已知限制与延期工作

服务不提供权限执行、GPU 队列或持久化审计写入器。适配器桥接由各提供方拥有。清理失败会保留不可用注册；后端所有者必须先诊断并恢复资源，才能安全替换。llama.cpp、API 和 CLI 适配器的一致性由其所属包验证，不由这些声明证明。
