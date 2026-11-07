---
description: "加载带版本的任务清单，并对显式产物应用确定性的只读验证器。"
kind: "package-library"
---

# Alaira 任务套件

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-alaira-task-suite` 加载带版本的任务清单并应用确定性验证器。目录加载与 `evaluateTask` 只检查数据。可选的 `DockerEvaluationRunner` 和 `EvaluationRuns` 在隔离容器中执行脚本，并持久化 CPU 运行准入。`ModelTaskEvaluator` 将借用的模型驱动接入这些运行及主机审计日志；这些 API 均不会自动认证模型基线。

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

## 隔离执行与持久化运行

原生检查要求显式提供 `ALAIRA_EVAL_DOCKER` 与 `ALAIRA_EVAL_IMAGE`；缺少配置时会跳过，而不会报告操作系统隔离成功。

`DockerEvaluationRunner` 要求部署提供 Docker 可执行文件的绝对路径及完整本地 `sha256:` 镜像标识。它只连接本地 Linux daemon，不拉取镜像，通过 stdin 发送脚本。创建时不挂载主机文件、不传递凭据、不提供网络或 GPU；根文件系统只读，PID/IPC 命名空间独立，UID 为 65534，无 capabilities 或提权，限制为 256 MiB 内存、一个 CPU 和 64 个进程。可写 `/work` 与 `/tmp` 使用有界 tmpfs。发送候选前检查 daemon 实际配置；带 volume 的镜像会被拒绝。

脚本上限为 64 KiB，总输出上限为 1 MiB，运行最多 120 秒。取消或超时终止 CLI，并强制删除精确拥有的容器及其后代和匿名卷。清理有独立的有界宽限期；创建或删除结果不确定时返回 `quarantined`。缺少 daemon 或镜像时在创建前返回 `unsupported`。候选不能选择主机路径、Docker 参数、环境或 GPU 选项。

仓库夹具 `fixtures/isolation.Dockerfile` 从已缓存的公共来源构建最小 shell 镜像，不随包分发，也不会自动构建。分发派生二进制前，操作员须审查来源并保留上游许可义务。其他解释器或 CLI agent 需要单独准备并固定镜像。

`EvaluationRuns(path, maximum)` 默认保留 10,000 条记录，达到上限后拒绝新准入。它使用独立版本化 SQLite 数据库、即时事务与 epoch 条件更新。同时仅允许一个 CPU 容器运行处于 acquiring/running；隔离状态阻塞队列。待处理用户任务获得五秒的老化优势。`enqueue` 保存版本化任务引用与脚本哈希；`claim` 获取新 epoch；`execute` 核对持久化哈希、防止重复分派，并在创建前记录容器名。结果只保留输出哈希和原生结果，不保留脚本或输出内容。

打开存储不会接管其他所有者。`claim(expectedId)` 仅在指定任务排在下一位时领取；`cancelQueued(id)` 仅取消待领取任务，不能释放活动范围。`quarantine` 增加 epoch，但不声明原生资源已释放。不会自动重放中断副作用，也不会自动解除隔离。调用方须保留候选输入以供显式重试。这些 CPU 运行 epoch 不获取或释放 GPU 所有权。

原生进程完成与验证器成功相互独立。将有界输出产物交给 `evaluateTask`；退出码为零不会自动产生任务通过或模型基线。`IsolatedResult` 报告退出、清理及取消、超时、输出上限观察；`EvaluationRun` 保留持久化 epoch 和不含内容的结果。

## 主机中介模型评估

在可信主机代码中显式创建 `ModelTaskEvaluator(audit, runs, runner)`，调用 `evaluate(task, driver, request, authority)`。它支持文本和文件任务，借用已获准的 `ModelDriver`，并替换请求工具声明。文本模式仅提供 `run_isolated`。固定的模型可见说明为：“Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.” 参数只能包含一个不超过 64 KiB UTF-8 的 script。未知工具和额外字段被拒绝；不会注册会话权限、主机 shell 工具或 RPC。

主机提供 actor、policy 版本、撤销信号和同步存活检查。决策持久化后才分派，并再次检查权限。模型和工具各自的决策与结果共用操作标识。审计写入失败会使该 evaluator 实例永久停止接收工作，即便 writer 恢复也不会恢复权限。非法调用记录拒绝，不在主机执行。取消传给借用的驱动及容器 runner；不配合取消的驱动仍被等待，因此 120 秒信号不证明原生工作已终止。

每次评估最多八次模型请求、八次工具调用，序列化请求、chunk 及工具结果累计最多 1 MiB，包含包装和多字节文本。每个请求必须有唯一显式终止 chunk。脚本通过持久化 CPU 队列运行；竞争时仅取消本次新建且未领取的 intent，并拒绝执行，不领取他人任务。清理不确定时保持隔离状态。每次脚本工具调用创建新容器，前一次容器文件不会保留。结果仅公开 verifier 结果、驱动声明、步数及 run ID，不持久化 prompt、script 或输出正文。verifier 保持 `synthetic`/`baseline:false`；原生模型身份、可重复性、质量聚合及 GPU 所有权仍须单独举证。

文件模式仅提供 `read_file` 和 `write_file`，固定说明分别为 “Read a task fixture or a file written during this evaluation.” 和 “Write a task output file by relative path.” 两者只操作内存数据，不访问主机文件系统；文件模式不能运行脚本。读取仅查找明确输入夹具或当前输出，路径不存在时返回工具错误。写入先验证规范化相对路径、精确参数键和任务的 UTF-8 字节/文件数量上限，审计决策完成并复查权限后才提交；无效写入保留旧输出，夹具保持不变。验证只读取实际工具写出的文件，不包含未改动夹具或模型最终声称的文件，因此最终文本不能伪造文件任务通过。评估结束后丢弃文件数据。Git 捕获和原生文件模型基线仍待完成。

## 边界

路径规范化拒绝绝对路径、盘符、空段、`.`/`..` 穿越和 NUL 字节。这是针对夹具键的数据卫生，不是操作系统隔离。`evaluateTask` 只接受显式产物对象；它不读取工作区、不解析符号链接、不启动进程，也不强制执行文件系统权限。

## 已知限制与后续工作

- 目录验证不授权模型、shell、Git 或工作区访问；隔离执行须显式使用 runner API。
- 原生模型基线、GPU 调度、自动恢复、CLI 适配器和结果聚合仍是独立工作。Docker 隔离与显式模型中介不启用任意评估会话，也不限制已有主机工具。
- 路径检查只清理清单键，不能证明未来的宿主会安全执行候选。
- 验证器语义刻意保持最小：不支持正则、补丁应用、二进制文件或重命名检测。
- 本库已纳入宿主 TypeScript 引用、源码别名和工作区锁文件，但未挂载到运行时配置。示例任务只随仓库提供；调用方自行传入目录。
