---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-02-artifact-revisions

[English](2026-11-02-artifact-revisions.md) | 中文

## 概述

在 artifacts/revision 事件判别符下添加完整的会话级 SVG、Markdown 和 HTML 文档修订。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

```yaml persistence-change
schemaVersion: 1
id: 2026-11-02-artifact-revisions
baseline: false
changes:
  - root: "event:artifacts/revision"
    previous: null
    after: "e583859fa6788509faf68e60e9486cf54eea457d7ebbfae24b954bdeb363b46b"
    decision: same-version
```

<a id="compatibility"></a>
## 兼容性

不更改现有事件结构或会话版本。新读取器接受没有文档的旧会话。不识别该必需事件的旧读取器通过现有未知事件检查拒绝此类会话，避免静默丢失文档；不声明可安全省略或降级。文档修订仅写入日志，不改变模型消息重建。

<a id="verification"></a>
## 验证

静态审查了 Session.append、已知事件识别、重放及消息投影；tool-present 和 ui-deliverables 两个编译面的定向 TypeScript 编译通过。遵照用户指令，未运行测试套件或崩溃恢复矩阵。生成的目录和确认记录另行检查。

<a id="dev-note"></a>
## 开发备注

无。
