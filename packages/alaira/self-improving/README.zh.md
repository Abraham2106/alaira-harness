---
description: "主动启用的 harness 活动，由主机负责评估、准入和提升，并记录 journal。"
kind: "package"
---

# 自改进 harness 活动

[English](README.md) | 中文

## 主机配置

Loader schema 接受 `evaluationDocker`（绝对可执行文件路径和不可变镜像 ID）、`evaluationGitExecutable`（绝对可执行文件路径）及主机固定的 `gateAblation` 标志。服务将完整的已验证主机配置传入活动构建。随附的 Web bundle 从 `ALAIRA_EVAL_DOCKER` 和 `ALAIRA_EVAL_IMAGE` 读取 `evaluationDocker`；请同时设置两者来配置 runner。只设置其中一个会导致 schema 验证失败。这不会启用自改进服务：随附的行仍为禁用状态，且 `enabled: false`。省略可选的 `gitRoot`、`profilesDirectory` 和 `campaignId`，由所属实现解析默认值；空字符串不是默认值标记。参见 [Loader 迁移指南](../../../docs/upgrade-guide/v0.2.1-rc.3/self-improving-loader/guide.zh.md)。

在 Linux 上，设置 `strictLinuxGuards: true` 可为评估前的守卫启用严格决策协议，且必须配置 `evaluationDocker`。守卫只能返回 `{ kind: "allow" }` 或 `{ kind: "deny", reason: "…" }`；未返回决策、输出损坏或不完整、进程失败或无法确认清理时，评估均不会继续。不启用该选项时保留原有协议。

Cordis 服务默认禁用。`enabled` 为 false 时，`start()` 拒绝执行。本地 UI 在标志开启时可 GET `/api/alaira/self-improving/campaign/status` 并 POST `/api/alaira/self-improving/campaign/start`；关闭时两者 404。sealed 主机或重叠启动返回 409。该启动路径不是 G4 协议战役。启用的主机提供驱动注册、精确模型标识、任务目录、固定分区种子、重复次数、候选数量、限制以及由主机拥有的 journal 和 ledger 位置。直接评估器要求绝对任务目录路径、`identityDriverId` 与 `driverId` 相同，以及非占位模型 ID。启动会先检查直接评估器和 audit/driver 服务，或两项主机评估 hook 是否齐备，再打开活动存储。驱动可用不等于已通过能力符合性验证。

若要从 Web profile 启用，请在 `$DSH_HOME/cordis.patch.yml` 添加 overlay。patch 会替换该行的完整配置，因此要同时提供 journal 和 ledger 路径及评估器身份。将 `ALAIRA_MODEL_DRIVER_ID` 设为已注册的本地驱动，例如 `alaira-qvac` 或 `alaira-llamacpp`；将 `ALAIRA_MODEL_ID` 设为准确模型 ID；将 `ALAIRA_TASK_CATALOG` 设为绝对目录路径。包含进程任务的目录还需要绝对 Docker 可执行文件路径和不可变镜像 ID。

```yaml
- id: alaira-audit
  disabled: false
  config:
    path: !!js "(process.env.DSH_HOME || process.cwd()) + '/alaira/audit.sqlite'"
    maxRecords: 100000
- id: alaira-self-improving
  disabled: false
  config:
    enabled: true
    maxRounds: 32
    tauPar: 3
    candidateCount: 4
    rho: 0.1
    journalPath: !!js "(process.env.DSH_HOME || process.cwd()) + '/alaira/self-improving-journal.sqlite'"
    ledgerPath: !!js "(process.env.DSH_HOME || process.cwd()) + '/alaira/experiment.sqlite'"
    driverId: !!js process.env.ALAIRA_MODEL_DRIVER_ID
    identityDriverId: !!js process.env.ALAIRA_MODEL_DRIVER_ID
    identityModelId: !!js process.env.ALAIRA_MODEL_ID
    catalogDirectory: !!js process.env.ALAIRA_TASK_CATALOG
    evaluationDocker: !!js "(process.env.ALAIRA_EVAL_DOCKER || process.env.ALAIRA_EVAL_IMAGE) ? { executable: process.env.ALAIRA_EVAL_DOCKER, image: process.env.ALAIRA_EVAL_IMAGE } : undefined"
- id: alaira-self-improving-lineage
  disabled: false
```

主机使用提供方和模型标识，将配置的模型连接到 `createDefaultModelProposerHook`。held-in 失败证据传递给提案器；模型调用提供补丁，不会隐式回退到脚本补丁。fixture 补丁仍是需要显式指定的提案器输入。[提案器参考](../proposer/README.zh.md) 负责说明其证据和准入规则。

主机活动审计头将适配器初始化记录为 `started`；未测得的 usage 保持缺失。它不声明原生运行已完成，也不虚构零 token 用量。执行结果和 token 观测来自评估器及 journal。

## 独立 sealed 主机

`executionMode` 默认为 `campaign`。配置为 `executionMode: sealed` 的独立 Loader 进程调用 `runSealedCheckpoint(id)`，而非 `start()`。每种模式在派发前拒绝另一操作。`sealedEvaluation` 提供绝对路径 `statePath`、查询上限 `nSl`，以及含 `id`、`taskRefDigest` 和准确归档 `profileDigest` 的注册项。主机验证配置所属的模型身份，物化隔离快照，并向 [sealed 运行器](../task-suite/README.zh.md) 提供实际提示词 overlay。它不激活该配置，也不追加普通活动或 ledger 记录。初始化失败会关闭已获取的存储句柄。

检查点结果仅返回独立调用方；普通循环不调用该操作，也不接收其指标。持久预留阻止成功、失败或原生崩溃后的重放。模式分离是应用检查；部署必须启动独立进程并保护存储。查看结果后配置检查点不构成科学预注册。参见[存储迁移](../../../docs/upgrade-guide/v0.2.1-rc.3/sealed-checkpoint-storage/guide.zh.md)。

查询前，可选 `sealedEvaluation.regressionChecks` 固定含 `id`、`baselineCheckpointId` 和 `candidateCheckpointId` 的配对；该策略成为预算标识的一部分。在独立主机中，`applySealedRegression(id)` 不增加模型调用，读取两个已完成回执。两者须覆盖同一任务、重复次数、计划/模型/评估器标识和固定驱动，具有完整 token 用量和受限执行，且硬违规为零。配置须对应活动候选及其前一有效验证标记；候选还须匹配已接受评估的套件和驱动。

固定 `paired-mean-v1` 规则在候选平均质量严格下降时回滚，并统计对齐观测中由通过变为失败的次数。平均质量相同或更高时保留候选。这是确定性的运行规则，不是统计泛化保证。回滚先记录回执/策略摘要和 sealed 消耗，再恢复前一标记。重复同一检查会完成中断转换，不重复 ledger 或重新查询。更新的提升或变化的证据会拒绝重放。无标记的初始配置和仅含聚合值的历史回执不能授权此路径。本地谱系面板保留 `dsl-checkpoint-regression` 和 `sealed-partition-consumed` 作为原因代码；净化会拒绝泄漏的载荷键和值，不会把这些已记录代码当作 sealed 泄漏。标志开启时，`GET /api/alaira/self-improving/lineage/export` 下载净化后的 JSONL（决策、摘要、标记），并省略分区指标、种子、审计信封、凭据和 sealed 比较载荷；关闭时返回 404。参见[决策迁移](../../../docs/upgrade-guide/v0.2.1-rc.3/sealed-regression-rollback/guide.zh.md)。

## 活动执行

提升前，主机将完整的预备接受条目和标记、预期 ledger tip、目标配置、门控策略及轮次摘要写入 journal。重启后，tip 未变化时提交该记录对，或完成已提交的 `gamma-3` 提升。两条路径都不重复模型工作或签发重复标记。已活动的标记指针保留回滚目标。恢复拒绝已变化的门控策略、套件或驱动、不完整意图以及无关 ledger 变化。信任意图或费用前，journal 读取会验证摘要和序号连续性。

接受和标记共享一个 SQLite 事务。第一次插入后崩溃时，两条记录均不会保留；重启会提交已验证的预备数据。指针写入仍是独立且可恢复的副作用。启动先协调持久回滚，再恢复提升或执行推理。当前活动已回滚时返回 `rolled_back`；重复启动不增加模型调用或重复停止记录。这些恢复路径不能建立全局跨进程序列化或断电保证。参见[持久回滚](../../../docs/upgrade-guide/v0.2.1-rc.3/durable-rollback/guide.zh.md)及[原子提升指南](../../../docs/upgrade-guide/v0.2.1-rc.3/atomic-promotion/guide.zh.md)。

费用仅使用输入与输出 token 之和。预算累计全部基线、候选、合并和提案模型调用，也包括被拒绝的提案。省略 `costBudget` 表示未配置 token 上限；显式零值会在评估前停止。R3 单独比较候选执行器与基线的总量。

journal 在每项操作前记录费用开始，在之后记录测得结果。用量缺失时以 `cost_unavailable` 停止；观测到的工作仅是下界，不是免费调用。恢复会还原已结算开销，遇到未结算操作或未知费用时拒绝继续模型工作。评估错误保留原始原因和测得费用。已结算调用可能超过剩余预算，主机会在后续评估或提升前停止。这不是预付或提供方逐 token 截断。

R1 比较基线和候选观测到的计划、模型与评估器摘要，以及驱动元数据和分区哈希。评估 journal 条目保留这些标识，也包括合并后的重新验证。在不同标识下提高得分的候选会被拒绝。

循环评估基线、提出候选、预检其工具、评估修改并应用 R1–R5 门控。它在 ledger 中记录决策，在 journal 中记录活动步骤。接受的候选可在配置转换前进行合并和重新验证。验证标记和活动指针标识已提升的修订。

主机从隔离的归档修订加载每个基线或候选。提示词和 skill overlay 成为系统文本，与任务指令一起提供。已声明工具会运行自测，但不会加入模型工具列表。评估前运行 `agent/pre-step` 守卫；其他守卫钩子会被拒绝。userland 验证器只能根据配置摘要和表面名称表示支持或异议，不得使用 held-out 或 sealed 载荷。每个候选从已评估基线开始；活动指针变化会使该比较无效。评估记录携带实际配置摘要；若物化摘要不同，提升会被拒绝。初始化保留已有编写文件，重启后复用活动归档配置。参见[配置存储](../userland/README.zh.md)。

R5 使用各评估结果的观测执行计数，也包括合并候选。基线执行缺失、出错或不受支持时，返回 `baseline_incomplete`，不提出修改或签发标记。候选不完整时拒绝提升。journal 将这些计数与配置摘要一起保留；fixture 接口必须提供显式观测结果，不能依赖默认完成计数。

通过预检且带有快照 `handler` 的 **read-only** 和 **workspace-write** userland 工具会加入隔离评估。主机在候选快照上以子进程调用 handler（JSON 入、JSON 出）。workspace-write 的 `{ writes:[{path,text}] }` 只经既有隔离文件会话写入；文本任务不列出它们。不另开 Docker，也不触碰编写树。`process`、`network` 和 `admin` 仍不进入模型列表。内核的 `run_isolated` / `read_file` / `write_file` 名称保留。记录到 journal 的一轮活动或通过的 fixture（测试前置数据）测试不能证明真实模型改进、操作系统隔离或科学验证。完整结论需要观测到的门控输入、基线与候选证据、sealed 检查点以及已展示的崩溃恢复和回滚。

[真实 Loader 回归](../../../apps/cli/tests/alaira-self-improving.spec.ts) 在独立进程中启动仅供测试的应用配置，仅替换模型边界。父进程从子进程外部检查请求、SQLite 决策、费用及归档候选字节。普通门控拒绝更昂贵的候选，配置的 C4 则允许它。另有 host-start fixture 在观测成本满足 R3 时接受质量 overlay，并在**不**设置 `gateAblation.C4` 的情况下拒绝成本与质量回归。源码模式使用 TSX ESM；`DSH_EXAMPLE_MODE=lib` 在普通 Node 下测试公开编译包。这证明服务与 Loader 路径，不代表完整已发布 Web UI 或科学活动。
