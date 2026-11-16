# Alaira Harness

[English](README.md) | 中文

Alaira Harness 是基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 的本地模型编程智能体应用，沿用其 Cordis 插件架构。界面采用 Alaira 品牌，同时保留原始 MIT 署名和内部包名。

## 本地模型

- 浏览在线模型目录、下载权重，或引用磁盘上已有的 GGUF 文件。
- 通过 llama.cpp、Ollama 和 QVAC 适配器管理模型。支持情况取决于引擎、格式、原生 SDK 和硬件；目录条目不代表兼容性保证。
- 为每个聊天选择模型，并明确执行 Load 或 Unload。自动加载为可选设置。
- 根据模型元数据和可用内存生成执行配置。适配估算仅供参考。

准备完成后的本地推理无需云账户。首次访问目录以及下载运行时和模型需要网络。项目不包含模型权重或 API 密钥。各模型和引擎遵循各自的许可证。

<a id="develop"></a>

## 开发

使用 `package.json` 支持的 Node 版本，以及 `packageManager` 声明的 pnpm 版本。在工作副本根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm run build`。

按照[开发与本地启动](docs/alaira/development.zh.md)使用独立数据目录和公共产品补丁运行此工作副本。安装上游 npm CLI 并不会安装 Alaira。独立托盘安装器源码见 [Windows 打包](scripts/packaging/windows/README.zh.md)。

## 配置与隐私

公共产品补丁禁用遥测和会话上传，使用工作区权限及审批，并自动选择设备。GPU 选择、模型选择、凭据和存储偏好属于用户本地配置。更新时保留现有安装的设置。

授予工具文件或命令访问权限前，请阅读[安全说明](SAFETY.zh.md)。不要提交模型权重、会话日志、凭据或生成的配置；参见[发布边界](docs/alaira/publication.zh.md)。

## 贡献与维护

阅读 [CONTRIBUTING.md](CONTRIBUTING.zh.md)、[架构](docs/architecture.zh.md)和 [UPSTREAM.md](UPSTREAM.md)。保留原始目录结构以便集成后续上游更新。API 尚未稳定；上游变更和原生 SDK 升级需要审查。

## 许可证

本项目衍生自 DeepSeek Harness，原始版权归 DeepSeek 所有，遵循 [MIT 许可证](LICENSE)。再分发时须保留署名。依赖声明见[第三方声明](THIRD_PARTY_NOTICES.md)。
