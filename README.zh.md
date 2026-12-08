# Alaira Harness

[English](README.md) | 中文

面向本地 AI 模型运行、使用和评估的工作区。**基于 [DeepSeek Harness（DSH）](https://github.com/deepseek-ai/deepseek-harness) 构建**，保留其 Cordis 插件架构和原始 MIT 署名。Alaira 在此基础上增加本地模型管理、执行配置和评估组件。

## 当前可用

- 浏览模型市场、下载权重，或引用电脑中已有的 GGUF 文件。
- 每个聊天选择模型并显式 Load/Unload；自动加载可选。
- 根据模型元数据与可用内存配置执行参数；能否装入内存的估算仅供参考。
- 在受限渲染环境中预览聊天 HTML/SVG 产物。
- 查看运行指标，并显式使用驱动、审计和确定性评估 API。

不同引擎的覆盖和验证程度不同。依赖可选后端或实验评估前，先阅读[实现状态](docs/alaira/status.zh.md)。不包含权重、凭据或原生引擎二进制。准备完成的本地推理不需要云账号；首次下载需要联网，可选云提供商需要其凭据。

<a id="develop"></a>
<a id="run"></a>
<a id="run-from-source"></a>

## 开发和运行

使用 Node `>=24.9.0` 与 pnpm `11.28.5`。原生编译要求因平台而异，参见[开发设置](docs/alaira/development.zh.md)。

```sh
git clone https://github.com/Abraham2106/alaira-harness.git
cd alaira-harness
pnpm install --frozen-lockfile
pnpm run build
```

构建后按[隔离本地启动步骤](docs/alaira/development.zh.md)操作，使用 Alaira 公共 patch、私有 home 和回环监听地址。打开服务器输出的认证 URL；它保护本地访问，不是云注册。安装上游 npm CLI 不会安装此分支。独立安装器源码参见 [Windows 打包](scripts/packaging/windows/README.zh.md)。

## 配置与隐私

公共默认配置关闭遥测和会话上传，采用工作区权限和审批。个人 GPU/模型选择、凭据和存储偏好保留在本地配置中，已有安装保持原设置。[`.env.example`](.env.example) 列出进程变量，仅供参考，不会被自动加载。

授权工具访问文件或命令前阅读 [docs/project/SAFETY.md](docs/project/SAFETY.zh.md)，并遵守[发布边界](docs/alaira/publication.zh.md)。本地模型仍通过 harness 获得的权限行动。

## 自改进 harness

Alaira 用一个经过审计的改进循环包裹 DSH（`alaira-core/` 与 `alaira/`）。一次 campaign 先在开发任务上评估当前 harness 配置；随后由 proposer 模型起草一项有界修改，作用于 prompts、skills 或 harness 组件，例如去掉继承的工作区上下文、收窄工具面或缩短系统提示词。独立评估器用 R1–R5 门决定提升该修改或保留当前配置，并连同证据记录每项决策。

模型流量经过一个 loopback 出口网关。DSH 只拿到占位密钥；网关持有提供方密钥（Vercel AI Gateway 或 OpenRouter），只转发与同一次评估的本地捕获所固定范围相符的请求，其余一律拒绝，包括本地路径和凭据。proposer 也走自己的网关，遵循同一规则。

**状态：**该循环已用真实模型端到端运行，并给出了正式决策。目前均为拒绝，尚无配置被提升。效率轮次在开发任务上测到了 token 节省，但尚未测到更快的运行，也尚未在保留集上确认。运行结果只留在本地，不纳入仓库。剩余工作见[路线图](docs/alaira/roadmap.zh.md)。

离线检查，无需密钥，网络仅限 loopback：

```sh
node --experimental-transform-types alaira-core/scripts/verify.mjs
ALAIRA_CAMPAIGN_REHEARSAL=1 sh alaira/campanas/dsh-api-v1/run.sh alaira/campanas/dsh-api-v1/mix-guarded-r1.json
```

真实 campaign 从未纳入版本控制的 `.env.local` 读取提供方密钥（`AI_GATEWAY_API_KEY`，或在 `ALAIRA_PROVIDER=openrouter` 时使用 `OPENROUTER_API_KEY`）。

## 仓库与贡献

`packages/` 放插件和库，`apps/` 放应用载体；`alaira-core/` 与 `alaira/` 放改进循环、评估工具和任务目录；`native/`、`python/` 与 `vendor/` 保留上游职责。从[文档索引](docs/README.zh.md)开始。贡献或合入 DSH 更新前阅读 [docs/project/CONTRIBUTING.md](docs/project/CONTRIBUTING.zh.md)、[测试](docs/testing.zh.md)与 [docs/project/UPSTREAM.md](docs/project/UPSTREAM.zh.md)。Alaira 源码变化见 [CHANGELOG.md](CHANGELOG.md)。

## 许可证

衍生自 DeepSeek Harness，原版权归 DeepSeek，采用 [MIT 许可证](LICENSE)。再分发须保留原版权和许可声明。[第三方声明](THIRD_PARTY_NOTICES.md)覆盖依赖；引擎和模型保留各自许可证。
