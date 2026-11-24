---
description: "不可变的每模型 harness 修订、隔离物化和可回滚的活动指针。"
kind: "package-library"
---

# 模型 harness 修订

[English](README.md) | 中文

## 产物所有权

`ModelHarnessProfileStore.register` 从编写工作区读取声明的产物，验证路径包含性和 SHA-256，并在发布修订和模型标识索引之前，将字节归档到 `artifacts/<digest>`。显式的第二个参数可以改为选择隔离的候选来源。后续的编写修改不会改变已注册修订。重复路径或仅大小写不同的路径会被拒绝。

`resolve` 和 `resolveByDigest` 验证归档字节。归档缺失或被修改时会默认拒绝，即使仍有匹配的编写文件。`get` 读取修订元数据但不解析产物；它会拒绝以其他摘要存储的元数据。仅保存引用的历史存储需要执行[迁移步骤](../../../docs/upgrade-guide/v0.2.1-rc.3/self-improving-profiles/guide.zh.md)。

## 运行时快照和回滚

`withSnapshot` 在主机拥有的绝对父目录下创建唯一目录，验证并物化一个精确修订，然后借给异步操作使用。成功或失败后都等待清理完成。候选写入仅影响该副本，不能改变其他快照或归档基线。

`ActiveHarnessPointer` 激活或恢复经过验证的归档修订。重新打开指针时会检查其产物是否仍然可用。回滚改变运行时修订，并保留用户单独的编写文件。隔离评估在快照上调用 `openIsolatedEvaluationOverlays`：提示词和 skill 成为系统文本，工具会做预检，只读和 workspace-write 快照 handler 可由模型调用（作为意图返回的写入绑定到评估文件会话，而非主机树）。工具预检和 handler、`agent/pre-step` 守卫及 verifier 只会通过主机提供的 `UserlandIsolatedExecutor` 执行；缺少 profile、runner、执行失败或无法确认清理时都会默认拒绝，并且不会回退到主机子进程。应用 executor 记录仅含哈希的运行回执，并使用固定不可变本地镜像 ID 的 `DockerEvaluationRunner`。每次调用都在一次性 Linux 容器中运行：禁用网络、根文件系统只读、使用非 root 用户、移除 capabilities、限制资源，并挂载全新的 `/work` 与 `/tmp` tmpfs；只有经过摘要验证的 profile 文件会写入 `/work`。Node Permission Model 会进一步限制文件访问至 `/work` 和 `/tmp`，但主要的操作系统隔离边界由 Docker 提供。运行时镜像必须支持 `--permission` 和 `--experimental-strip-types`（已使用 Node 24.22.1 验证）；未配置支持 Node 的镜像时，可执行 userland 会默认拒绝。`process`、`network` 和 `admin` 工具会在运行自检前被拒绝。`loadUserlandOverlays` 仍负责注册提示词和 skill 条目。注册配置不能证明模型有所改进。

`ActiveHarnessPointer` 切换修订时保留前一配置及其可选验证标记。重复激活同一配置会保留该撤销目标。`restore` 验证归档目标并写入准确的配置/标记对，不再设置撤销目标；重复恢复具有幂等性。由 ledger 授权的恢复属于[门控](../gate/README.zh.md)。指针读取兼容性参见[持久回滚迁移](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.zh.md)。
