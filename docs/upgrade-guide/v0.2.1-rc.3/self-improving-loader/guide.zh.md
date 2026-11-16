---
kind: upgrade-guide
description: "Self-improving Loader 行保留执行后端和门控设置，可选路径缺失时不再变为空字符串。"
---

# Self-improving Loader 配置

[English](guide.md) | 中文

## 变更

服务现在转发完整的已验证主机配置。Loader schema 声明 `evaluationDocker`、`evaluationGitExecutable` 和 `gateAblation`；这些设置此前未能传入活动构建。可执行文件路径必须为绝对路径，Docker 镜像必须使用不可变 SHA-256 ID。

可选路径和活动标识缺失时保持缺失，不再变为空字符串。所属主机因此可以选择工作区、配置目录和活动 ID。源码验证器独立于调用方工作目录解析 TSX ESM hook；编译后的 worker 继续使用普通 Node。

## 迁移

1. 使用默认值时省略可选的 `gitRoot`、`profilesDirectory` 和 `campaignId`。移除空字符串标记。可重现活动应配置显式工作区和持久路径。
2. 在 Loader 行中以绝对路径指定 Docker/Git 可执行文件，并提供不可变 `sha256:…` Docker 镜像 ID。这些设置不会安装运行时，也不能证明操作系统隔离。
3. 随实验预注册 `gateAblation` 标志。C1/C4 会有意省略门控条件；消融条件下的提升不等于完整 R1–R5 接受。agent 不得编辑这些主机设置。
4. 保留历史收据。后端或门控设置变化时，在新配置下重新运行相应基线，不要将旧结果归因于新生效的配置。参见[服务参考](../../../../packages/alaira/self-improving/README.zh.md)。
