# Windows 打包

[English](README.md) | 中文

本目录包含 Alaira Windows 托盘启动器和 NSIS 安装器源码。它不使用已有 Harness 主目录、私有补丁、模型文件或开发者的运行时缓存。`apps/desktop` 中的 Electron 应用是独立的上游打包方式。

## 前提条件

- Windows x64、仓库支持的 Node 和 pnpm 版本、.NET Framework C# 编译器，以及 PATH 中的 NSIS 3。
- 完成仓库构建（`pnpm run build`），并保持锁文件最新。
- 解压到专用目录的官方 Windows x64 Node 发行包。
- 使用 `npm install --prefix <directory> --ignore-scripts @qvac/sdk@0.22.0` 安装到专用 QVAC 依赖目录。将下方环境变量指向其 `node_modules`。保留依赖提供的许可证。QVAC 兼容性仍取决于其原生 SDK。

从仓库根目录运行 PowerShell：

```powershell
$env:ALAIRA_NODE_DIRECTORY = 'D:/build-inputs/node-win-x64'
$env:ALAIRA_QVAC_NODE_MODULES = 'D:/build-inputs/qvac/node_modules'
./scripts/packaging/windows/build.ps1
```

这些路径仅为示例，并非必需位置。使用仅包含 QVAC 及其依赖的专用目录。如果 NSIS 不在 PATH 中，传入 `-MakeNsis <absolute-path-to-makensis.exe>`。

构建拒绝覆盖已有的 `payload-final`；再次构建前，保留或移动该目录。脚本生成工作区依赖闭包、部署生产依赖、复制公共默认值和许可证、编译启动器、实体化包链接，并将 EXE 输出到仓库忽略的 `dist/`。不包含模型权重；用户请求时，应用负责安装 llama.cpp 和 Ollama。首次下载运行时及模型需要网络。

已安装应用使用经过认证的回环 HTTP。新安装使用工作区权限及审批，自动选择设备，并禁用遥测和会话上传。更新保留现有设置。内部 `DeepSeekHarnessLocal` 数据及注册表标识用于兼容旧安装，不是产品品牌。卸载保留数据与模型资源。

打包不等于安装验证。发布前，在全新用户数据目录验证安装器，并记录编译器、Node、pnpm、QVAC、NSIS 版本以及 EXE SHA-256。不要仅凭脚本成功退出就分发生成的包。依赖升级政策参见[上游维护](../../../docs/project/UPSTREAM.zh.md)。
