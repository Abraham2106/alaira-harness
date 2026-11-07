# 开发 Alaira Harness

[English](development.md) | 中文

Alaira 衍生自 DeepSeek Harness。保留上游架构和包布局；修改包前，先阅读[架构](../architecture.zh.md)和仓库的 `AGENTS.md`。公共文档描述可复现的设置，而不是开发者的用户目录或硬件。

## 设置

安装符合根 `package.json` 引擎约束的 Node 版本，以及 `packageManager` 指定的 pnpm 版本。在仓库根目录执行：

```sh
pnpm install --frozen-lockfile
pnpm run build
```

构建脚本可能需要所选平台的原生编译工具；参见[上游开发指南](../development.zh.md)。不要使用 `npx @deepseek-ai/dsh` 启动此分支：该命令安装上游产品，而不是已检出的 Alaira 源码。

## 本地运行

完成构建后，在仓库根目录用以下 PowerShell 命令建立隔离的开发主目录：

```powershell
$env:DSH_HOME = Join-Path (Get-Location) '.runtime/public-home'
$env:DSH_WORKSPACE_ROOT = Join-Path (Get-Location) '.runtime/workspace'
$env:DSH_TELEMETRY_MODE = 'DISABLED'
$env:DSH_TELEMETRY_DISABLED = '1'
New-Item -ItemType Directory -Force $env:DSH_HOME, $env:DSH_WORKSPACE_ROOT | Out-Null
pnpm run start:web --patch scripts/packaging/windows/defaults/cordis.patch.yml --host 127.0.0.1 --port 3080
```

该补丁虽然位于 Windows 打包源码旁，但它是普通 Cordis 配置。在其他 shell 中，将相同环境变量导出为绝对路径，再运行相同 pnpm 命令。服务器打印本地认证 URL：请保密其中的令牌。用 Ctrl+C 停止。执行 `pnpm run dev:web -- --help` 查看监听选项，并向受支持的开发启动器传入相同的补丁、主机和端口；单独的 Vite 不包含 Harness 后端。

公共补丁使用工作区权限与审批，禁用遥测、会话导出和 API 密钥引导，并自动选择设备。不会覆盖已有主目录配置。本地模型不需要云账户；云服务商为可选项，并需要各自的凭据。下载目录元数据、运行时和模型需要网络；准备完成后的本地推理不需要网络。

## 模型与配置

打开 Settings > Local models 安装引擎、选择存储、下载权重或引用已有 GGUF 文件。文件引用不会移动或删除原文件。在聊天中选择模型并执行 Load；Unload 释放原生模型。自动加载为可选设置。模型元数据和可用内存用于生成配置；适配估算仅供参考。

公共默认值为 `llamaDevice: auto`，而不是指定 GPU。部署可用检测到的设备完整名称覆盖 `llamaDevice`。将此覆盖保留在忽略的主目录补丁中。QVAC 默认使用 CPU；GPU 固定和原生支持因引擎而异。不要仅凭目录条目推断支持情况。

个人改动使用所选主目录或配置文件中的 `cordis.patch.yml`。插件配置与验证位于 `packages/host/local-models/src/index.ts`；公共初始值位于 `scripts/packaging/windows/defaults/cordis.patch.yml`。补丁替换整行配置：覆盖时保留所有必需值。不要提交生成的配置、硬件清单、凭据、日志或模型权重。

## 构建与贡献

使用根 `package.json` 声明的脚本；定向检查参见[测试指南](../testing.zh.md)。记录实际执行的检查，不要把旧证据当作新代码的证明。生成的 `lib`、Web `dist`、Node 依赖和构建缓存保持未跟踪。[Windows 打包](../../scripts/packaging/windows/README.zh.md)介绍独立托盘安装器。

移动上游文件或修改共享契约前，先阅读 [docs/project/UPSTREAM.md](../project/UPSTREAM.zh.md)。模型执行应置于适配器之后，保留 MIT 署名，使用通用测试数据，并记录服务商及运行时限制。
