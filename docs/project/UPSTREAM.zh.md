# 维护上游关系

[English](UPSTREAM.md) | 中文

Alaira Harness 基于 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)，遵循 MIT 许可证。当前继承基线为 `0.2.3-alpha.4`（上游 `da0d9842537f`）；在发布证据中记录准确的已集成提交。保留原始 Git 祖先关系、`LICENSE`、第三方声明以及已发布的会话格式。

## 远程仓库

`upstream` 指向原始仓库，`origin` 指向 [Abraham2106/alaira-harness](https://github.com/Abraham2106/alaira-harness)。不要把 Alaira 改动推送到原始项目。

```sh
git remote -v
git fetch upstream --tags
```

如果克隆是浅克隆，在需要缺失祖先的集成前运行 `git fetch --unshallow upstream`。将本地新增内容与继承的上游历史分开审阅。本地 upstream 推送地址已禁用，以防误推原始仓库。

在没有 `origin` 的现有本地 checkout 中，使用 `git remote add origin https://github.com/Abraham2106/alaira-harness.git` 添加它。远程地址是本地 Git 配置，不会作为文件传给克隆仓库的贡献者。

新克隆的 Alaira 已将 `origin` 指向 Alaira。若缺少 `upstream`，配置一次：

```sh
git remote add upstream https://github.com/deepseek-ai/deepseek-harness.git
git remote set-url --push upstream DISABLED
git fetch upstream --tags
```

## 集成一个发布版本

1. 从已提交的 Alaira worktree 开始。集成前保留无关工作，不要用破坏性的 reset 清理工作区。
2. 获取上游并选定经过审阅的发布版本或提交。从 Alaira 默认分支建立临时集成分支。
3. 合并指定的上游版本。审阅下表文件中的冲突，不要整批选择任一方。
4. 检查依赖和 lockfile、Cordis 插件组合、已发布的会话迁移、启动、提供商凭据、遥测默认值和浏览器品牌。在修改持久数据前审阅新增迁移。
5. 按贡献政策构建产物并运行与行为变化相应的检查。没有文本冲突不代表兼容。记录实际命令和未执行项。
6. 审阅集成后合并到 Alaira 默认分支，在发布说明中记录新上游版本。安装资产作为独立发布步骤生成。

不承诺固定集成时长。即使 Git 合并无冲突，尚未稳定的内部 API 变化也可能要求修改适配器与 UI。

## Alaira 核心

自我改进逻辑位于 [alaira-core](../../alaira-core/)。该包独立运行，无需 Harness 或 npm 依赖。Harness 包通过 `@alaira/core/*` 引用它，`tsconfig.alaira-core.json` 将声明和 JavaScript 输出到 Git 忽略的 `.alaira-core/types`。发布的 bundle 内联核心代码。

从源码运行 Alaira 测试前，先构建 `tsconfig.alaira-core.json`。Alaira 包的 `tsc -b` 通过项目引用自动构建它。Cordis 插件和其他宿主适配器保留在 Harness 包中。

Alaira 包将核心声明为本地 pnpm 依赖，供 TypeScript 使用者解析核心子模块。构建产物后，运行 `pnpm run verify-alaira-core-types` 检查 NodeNext 下的声明导入。

## 控制差异范围

保留上游布局以及内部 `@deepseek-ai/dsh-*` 包名。产品外观使用已有品牌插槽、语言文件和 Alaira 主题。本地执行位于 `packages/host/local-models`，UI 控件位于 `packages/client/ui-settings-models`。部署选择放进明确的 patch 文件，不放进 agent loop。

| 范围 | 上游变化时应审阅的文件 |
| --- | --- |
| 模型生命周期、导入和配置 | `packages/host/local-models/` |
| 模型设置和聊天控件 | `packages/client/ui-settings-models/` |
| 会话生命周期事件 | `packages/api/session-controller/` |
| 品牌和主题 | `packages/client/ui-brand-official/`、`packages/client/ui-primitives/`、`packages/client/ui-theme/` |
| 组合与依赖 | `packages/bundle/web-app/`、workspace manifests 与 lockfile |
| Windows 启动器和默认配置 | `scripts/packaging/windows/` |

Alaira 将项目文档集中到 `docs/project/`，将其他 Vitest 配置集中到 `config/vitest/`；根目录的 `vitest.config.ts` 仍为默认入口。集成上游改动时应审阅这些重命名路径。

生命周期协调器仍依赖 llama.cpp 的具体实现。不要将其描述为完全依赖倒置，也不要保证任意 SDK 更新均兼容。升级引擎需要版本审阅及相应的原生生命周期检查。保留可选引擎与模型能力的显式契约，不要为单个引擎改变核心对话协议。

## 继承的发布自动化

Cloudflare 预览、Desktop 发布、GitHub Pages 部署、SSH helper 发布及原生 npm 发布均限制在原始仓库身份下，不能从 Alaira fork 发布。GitLab Python 发布流水线还要求 `ALAIRA_ENABLE_INHERITED_PYTHON_RELEASE=true`，默认关闭。明确配置 Alaira 的包命名空间、注册表、目标、runner 和凭据前，不要启用继承的发布自动化。Windows 托盘安装器通过文档中的打包脚本在本地构建；不预设 Alaira 发布目标。

继承的问题政策与生命周期任务同样仅限上游，因为其标签、字段和流程描述原始项目的组织方式。构建 CI 仍保留上游 runner 约定；在新 Alaira 仓库启用 GitHub Actions 前配置可用 runner。本地准备不包含托管 CI 运行或远程发布。
