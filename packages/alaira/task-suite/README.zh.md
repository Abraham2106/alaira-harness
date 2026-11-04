---
description: "加载带版本的任务清单，并对显式产物应用确定性的只读验证器。"
kind: "package-library"
---

# Alaira 任务套件

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-alaira-task-suite` 是 Alaira 任务目录的 A 阶段数据层。它加载带版本的 `*.task.json` 清单，规范化调用方提供的产物并应用确定性验证器。它绝不启动模型、shell、Git 进程、候选程序，也不写入工作区。每个结果都是合成证据；本包从不声称模型基线。

## 使用本包

从 `@deepseek-ai/dsh-alaira-task-suite` 导入 `loadTaskCatalog` 和 `evaluateTask`。加载调用方指定的目录，通过 `catalog.get(id, version)` 取得明确版本，再验证显式产物。这是模块 API，没有要挂载的服务或配置层；参见[入口](src/index.ts)。

定义、目录条目和结果详情均为独立不可变快照。哈希保留全部 JSON 键，包括 `__proto__`。仅支持套件版本 `1.0.0`；已知结构的未知字段及其他套件版本视为错误。未知验证器返回 `unsupported`，扩展字段不解释。两个目录入口均拒绝空输入。

## 任务格式

清单固定套件标识、任务 id、不可变版本、模态、显式夹具输入、验证器声明、硬上限内的产物限制、可选指标和所需能力。目录按标识排序，并拒绝重复的 `id@version` 对。未知验证器类型、未知模态或缺失能力会产生 `unsupported` 声明，而不是猜测性评估。

```json
{
  "suite": "alaira-task-suite",
  "suiteVersion": "1.0.0",
  "id": "text-greeting",
  "version": "1.0.0",
  "title": "Return the canonical greeting",
  "modality": "text",
  "input": { "fixtures": { "prompt.txt": "Say hello.\n" } },
  "verifier": { "kind": "exact-text", "expected": "Hello, Alaira!", "normalize": "trim+crlf" },
  "requires": ["text"]
}
```

## 验证器

### 文本

`exact-text` 在 `none`、`trim`、`crlf` 或 `trim+crlf` 规范化之后，将候选文本与字面量比较。`json-subset` 解析候选 JSON，只断言声明的字段；数组必须长度和顺序一致。`text-checks` 断言必需字面量、禁止字面量以及可选的行数上限。

### 文件

`file-set` 将以路径为键的候选映射与期望文件比较，期望文件可声明为精确文本或 SHA-256 摘要。除非 `allowExtra` 为 true，多余文件会导致失败。

### Git 快照

`git-snapshot` 检查调用方捕获的 `git status` 和 `git diff` 文本。它匹配完整的状态字符串，并断言 `diff --git` 路径头以及必需行。Git 从不被执行。

## 结果与证据

`evaluateTask` 返回 `pass`、`fail`、`error` 或 `unsupported`。格式错误的产物、超出的限制或验证器观察错误会产生 `error`；缺失能力会产生 `unsupported`。`metricValue` 在通过时为 `1`，失败时为 `0`，其他情况为 `null`。结果始终携带 `evidenceKind: "synthetic"` 和 `baseline: false`。

## 边界

路径规范化拒绝绝对路径、盘符、空段、`.`/`..` 穿越和 NUL 字节。这是针对夹具键的数据卫生，不是操作系统隔离。运行器只接受显式产物对象；它不读取工作区、不解析符号链接、不启动进程，也不强制执行文件系统权限。

## 已知限制与后续工作

- 本包不实现也不授权模型、候选进程、shell、Git 命令或工作区访问。
- 基线测量、运行隔离、沙箱和聚合属于依赖 WP2.3 的阶段。
- 路径检查只清理清单键，不能证明未来的宿主会安全执行候选。
- 验证器语义刻意保持最小：不支持正则、补丁应用、二进制文件或重命名检测。
- 本库已纳入宿主 TypeScript 引用、源码别名和工作区锁文件，但未挂载到运行时配置。示例任务只随仓库提供；调用方自行传入目录。
