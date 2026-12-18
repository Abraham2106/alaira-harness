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

模型活动还要求 `input.instructions`，即独立于验证器、对执行器可见的任务描述。`ModelTaskEvaluator` 将其附加到主机请求消息中；不会从验证器断言推导指令。`CampaignEvaluator` 在模型评估前拒绝缺少这些描述的目录。下方旧示例仍为数据验证器的 fixture（测试前置数据）；模型活动应选择新的不可变任务修订。参见[迁移指南](../../../docs/upgrade-guide/v0.2.1-rc.3/self-improving-profiles/guide.zh.md)。

活动质量以全部计划中的 held-in/held-out 任务及其重复次数为分母。验证器错误和不支持的结果计为零，而不会从平均值中消失。`CampaignKernelResult.executions` 记录计划数量、有效完成且在限制内的结果，以及错误或不支持的结果。两个分区都必须非空。异常会中止评估；仅有截止时间信号不能证明原生执行已终止，也不会产生完整结果。

`CampaignEvaluator.toProposerView` 只暴露 held-in 指标和失败轨迹，并会根据 held-in 成员关系核验每条轨迹的任务 ID/版本。held-out/sealed 聚合值、分区哈希和种子留在评估器内部；若轨迹来自其他分区，则会在影响候选方案前拒绝。

验证器回复在子进程成功退出并关闭前保持待定。非零退出、超时、取消或格式错误的 IPC 仅在原生关闭后返回错误；必要时升级终止方式。编译后的评估在普通 Node 下使用随包发布的 `lib/verifier-child.js` 辅助文件。源码测试使用声明的 TSX ESM 启动器。父进程在验证后重新检查权限，再返回测得的任务结果。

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

活动结果携带 `comparison`：目录、分区、重复次数和固定生成设置的摘要，模型路由和驱动标识的摘要、可见的 `nativeModelIdentity`，以及评估器运行时字节与所选 Docker/Git 配置的摘要。本地 GGUF 权重和 Ollama 清单由 SHA-256 固定；分片 GGUF 使用组合清单摘要。LM Studio 标记为提供方报告；无法回读原生身份的驱动标记为仅请求路由。普通活动和 sealed 评估会在每次重复前后重新核验原生身份，身份漂移时失败。源码和编译运行时具有不同标识。harness 消息及配置控制的输出上限不纳入固定计划，以允许候选 overlay 改变。`areCampaignsComparable` 比较这些标识、驱动元数据及所有分区哈希；不同模型、计划或评估器不能支持 R1。

评估器摘要标识本包及后端选择，不能证明可执行文件字节、操作系统隔离或远程模型权重；这些需要独立的原生证据。

## 验证器

源码验证器在 fork 前将 TSX ESM hook 解析为绝对模块 URL。调用方工作区可以位于仓库外，无须包含 `node_modules/tsx`。编译后的 worker 仍运行普通 JavaScript，不使用该 hook。

`ModelEvaluationResult.cost` 和 `CampaignKernelResult.cost` 仅使用 token：观测到的输入与输出总量、模型调用次数和完整性标记。分区 `cost` 仍是同一单位的平均值；活动预算使用总量。缺少用量不会回退到耗时，多步不完整用量也不会作为完整 `usage` 暴露。执行失败时，`ModelEvaluationError` 和 `CampaignEvaluationError` 保留测得费用及原始原因。活动驱动漂移错误保留 `BACKEND_DRIFT`。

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

在可信主机代码中显式创建 `ModelTaskEvaluator(audit, runs, runner)`，调用 `evaluate(task, driver, request, authority, options?)`。它支持文本和文件任务，借用已获准的 `ModelDriver`，并替换请求工具声明。文本模式提供固定的 `run_isolated`。文件模式提供 `read_file`/`write_file`。主机可通过 `options.userlandTools` 加入只读快照工具，以及文件任务上的 workspace-write 工具：其 `{ writes:[{path,text}] }` 经既有会话写入。可执行 userland 代码只会通过 `UserlandIsolatedExecutor` 分派；应用将它连接到 `DockerEvaluationRunner`，不会回退到主机子进程。缺少 runner/镜像、调用失败或无法确认清理时都会默认拒绝。一次性容器没有网络或主机挂载，根文件系统只读，并为 `/work` 与 `/tmp` 提供临时挂载；Node 权限进一步限制候选代码只能读取 `/work`、写入 `/tmp`。Node 权限只是纵深防御，安全边界由容器提供。workspace-write 工具返回写入意图，评估器只通过现有会话应用。代码级执行边界仍需通过 paper 的 I1–I3 对抗测试，才能声称满足 paper 的安全要求。文本任务不列出 workspace-write。会话外路径被拒绝。`run_isolated` 的固定说明为：“Run a shell script in a disposable CPU container. No network, host files or GPU. Each call starts with an empty workspace.” 参数只能包含一个不超过 64 KiB UTF-8 的 script。未知工具和额外字段被拒绝；不会注册会话权限、主机 shell 工具或 RPC。

主机提供 actor、policy 版本、撤销信号和同步存活检查。决策持久化后才分派，并再次检查权限。模型和工具各自的决策与结果共用操作标识。审计写入失败会使该 evaluator 实例永久停止接收工作，即便 writer 恢复也不会恢复权限。非法调用记录拒绝，不在主机执行。取消传给借用的驱动及容器 runner；不配合取消的驱动仍被等待，因此 120 秒信号不证明原生工作已终止。

每次评估最多八次模型请求、八次工具调用，序列化请求、chunk 及工具结果累计最多 1 MiB，包含包装和多字节文本。每个请求必须有唯一显式终止 chunk。脚本通过持久化 CPU 队列运行；竞争时仅取消本次新建且未领取的 intent，并拒绝执行，不领取他人任务。清理不确定时保持隔离状态。每次脚本工具调用创建新容器，前一次容器文件不会保留。结果仅公开 verifier 结果、驱动声明、步数及 run ID，不持久化 prompt、script 或输出正文。verifier 保持 `synthetic`/`baseline:false`；原生模型身份、可重复性、质量聚合及 GPU 所有权仍须单独举证。

文件模式仅提供 `read_file` 和 `write_file`，固定说明分别为 “Read a task fixture or a file written during this evaluation.” 和 “Write a task output file by relative path.” 两者只操作内存数据，不访问主机文件系统；文件模式不能运行脚本。读取仅查找明确输入夹具或当前输出，路径不存在时返回工具错误。写入先验证规范化相对路径、精确参数键和任务的 UTF-8 字节/文件数量上限，审计决策完成并复查权限后才提交；无效写入保留旧输出，夹具保持不变。验证只读取实际工具写出的文件，不包含未改动夹具或模型最终声称的文件，因此最终文本不能伪造文件任务通过。文件工作区不持久化；发送给借用驱动的内容仍遵循该驱动的上下文/缓存策略。原生文件模型基线仍待完成。

## 可信 Git 捕获

对 `git-snapshot`，向 evaluator 构造函数第四个参数传入 `new GitSnapshotter(absoluteGitExecutable)`。缺少后端或二进制时，在模型请求前返回 verifier `unsupported`，不安装 Git、不使用回退。模型仍只有数据文件工具。最终响应后，主机审计并在自有临时仓库中从夹具及实际工具写入捕获 status/diff，忽略模型声称的 Git 文本。在主机为新文件建立 index intent 条目前捕获 status；随后 diff 同时包含新文件正文和已跟踪文件变更。命令固定，不使用 shell、hooks、模板内容、签名、远程、继承 Git 路由/配置、外部 diff 或 textconv。Git 是可信主机工具，不是候选代码或 CLI agent 的操作系统沙箱。

仅接受可移植 ASCII 相对路径（字母、数字、点、下划线、连字符及斜杠）。实体化前拒绝 Git 控制/ignore/attribute 文件、DOS 设备名、大小写别名、尾随点及短文件名/ADS 逃逸。输入、输出与完整捕获遵守任务字节/数量限制；每个命令最多十秒、输出最多 1 MiB。取消传给 Git，返回前等待清理；原生或清理失败会拒绝，不伪造快照。原生检查须显式设置 `ALAIRA_EVAL_GIT`。

示例 `git-snapshot@1.0.0` 是诚实的未跟踪新增：夹具没有 `src/greeting.txt`，公开提示写明 `Hello, Alaira!`，verifier 期望 porcelain `?? src/greeting.txt`。`1.0.1` 是对已跟踪 `Hello\n` 的修改（` M`）到同一问候语。已知正确的捕获必须通过，noop 或错误 status 必须失败；这是评估器正确性，不是 live Codex 6/6 或 GPU 基线。diff 路径检查要求完整 header 行，新增内容行不能冒充变更路径。参见[升级说明](../../../docs/upgrade-guide/v0.2.1-rc.3/git-verifier-headers/guide.zh.md)。

## 边界

路径规范化拒绝绝对路径、盘符、空段、`.`/`..` 穿越和 NUL 字节。这是针对夹具键的数据卫生，不是操作系统隔离。`evaluateTask` 只接受显式产物对象；它不读取工作区、不解析符号链接、不启动进程，也不强制执行文件系统权限。

## 独立 sealed 检查点

`SealedCheckpointRunner` 接受绝对路径 `statePath`、固定分区、正重复次数、绑定 sealed 任务引用摘要的一次性检查点 ID，以及非负查询上限 `nSl`。一次查询执行该检查点声明的重复次数；上限统计检查点调用次数，而非模型步骤或 token。私有 SQLite 数据库绑定目录、sealed 分区、注册项、重复次数和上限。在同一路径修改该策略会失败，不会重置消耗。

运行器在评估前通过立即事务预留检查点。竞争实例、重启、失败或崩溃均不能复用该 ID 或退回预算。完成和失败的查询保留不含内容的回执；中断的预留仍视为已消耗，不会虚构结果。`close()` 释放当前实例的连接并保留数据库。主机 ACL 必须保护预算文件；复制或删除它不是重置研究的受支持方式。

`runCheckpoint` 返回 `metrics`、总 token `cost`、观测执行计数以及计划/模型/评估器标识。缺少用量时 `cost.complete` 为 false，绝不使用延迟替代。出错或不受支持的执行仍纳入计划得分分母，不能声称完成。失败时 `SealedCheckpointEvaluationError` 保留测得费用。回执不包含任务正文、提示词或轨迹。普通活动/提案模型投影不接收 sealed 结果。[独立主机操作](../self-improving/README.zh.md) 负责配置加载和进程选择；仅此库不能强制进程隔离或预注册科学研究。

`readCheckpoint(id)` 不增加模型调用，验证已完成的存储回执与注册项是否一致。它检查每次重复的数值结果、得分/计数一致性、token 计费和比较标识，并返回准确回执 UTF-8 字节的 SHA-256 摘要。失败、中断、仅含聚合值的历史回执或不一致回执不能授权自动决策。主机提供的 `decisionPolicyDigests`（每个预注册比较对一个）在查询前将独立比较规则绑定到预算策略；以其他策略打开过的持久预算会拒绝打开。[独立主机](../self-improving/README.zh.md) 负责后续回滚决策；普通门控/提案模型投影仍不接收 sealed 得分。

`readFailureReceipt(id)` 可在重启后验证已消耗的失败查询，并仅返回固定错误代码、token 费用、比较摘要、部分 outcomes/计数和中断的重复序号。它拒绝额外字段和不一致的聚合值。这只是审计证据，不是已完成的检查点结果；预算仍视为已消耗，查询不能重试。

## 已知限制与后续工作

- 目录验证不授权模型、shell、Git 或工作区访问；隔离执行须显式使用 runner API。
- 原生模型基线、GPU 调度、自动恢复、CLI 适配器和结果聚合仍是独立工作。Docker 隔离与显式模型中介不启用任意评估会话，也不限制已有主机工具。
- 路径检查只清理清单键，不能证明未来的宿主会安全执行候选。
- 验证器语义刻意保持最小：不支持正则、补丁应用、二进制文件或重命名检测。
- 本库已纳入宿主 TypeScript 引用、源码别名和工作区锁文件，但未挂载到运行时配置。示例任务只随仓库提供；调用方自行传入目录。
