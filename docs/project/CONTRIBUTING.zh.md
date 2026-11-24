# 贡献

[English](CONTRIBUTING.md) | 中文

Alaira Harness 保留 DeepSeek Harness 的架构和 MIT 署名。修改前请阅读[开发设置](../alaira/development.zh.md)、[架构](../architecture.zh.md)以及适用的 `AGENTS.md` 指令。

保持改动集中。使用现有 Cordis 扩展点、品牌插槽和适配器，不要为了产品特定行为修改智能体循环。保留上游目录结构和内部包标识；集成原项目更新时遵循 [docs/project/UPSTREAM.md](UPSTREAM.zh.md)。

使用通用测试数据。不要提交账户凭据、设备标识、个人文件路径、模型权重、会话记录或安装负载。个人权限、GPU 选择和存储设置不应进入 Git。参见[发布边界](../alaira/publication.zh.md)。

按照[测试政策](../testing.zh.md)构建受影响的包，并执行与改动对应的定向检查。在变更说明中记录实际执行的命令及限制。原生引擎变更需要对应硬件和格式的证据；目录元数据不能证明推理支持。同步更新公共设置和配置文档。

不要更改遥测或会话上传的默认禁用设置，也不要让本地推理必须使用云账户。保留许可证声明，记录第三方运行时和模型要求。向 [Abraham2106/alaira-harness](https://github.com/Abraham2106/alaira-harness) 提交 Alaira 改动，不要自动向上游提交。
