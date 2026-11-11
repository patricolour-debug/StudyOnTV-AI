# 技术架构设计

> 状态：待设计。此文件先作为文档入口，后续补充架构图、模块边界、部署拓扑、配对协议、同步协议和安全设计。

## 当前技术基线（建议）

- 微信小程序：原生 + TypeScript
- 后端：NestJS + TypeScript，模块化单体
- 数据库：PostgreSQL
- 缓存/任务队列：Redis + BullMQ
- Android：Kotlin + Jetpack Compose
- 本地数据库：Room / SQLite
- API：REST + OpenAPI；必要时 WebSocket
- 文件：对象存储
- 部署：Docker

## 后端模块边界（初稿）

`auth`、`users`、`families`、`children`、`devices`、`device-pairing`、`ai`、`question-banks`、`questions`、`learning-tasks`、`answers`、`reports`、`notifications`、`admin`、`common`。

## 关键架构约束

- 模块化单体优先，不因预期扩展过早拆微服务。
- 家庭数据隔离在服务端强制执行。
- 模型调用经统一适配层，密钥仅服务端持有。
- 任务发布保存题目快照；写操作设计幂等。
- 设备凭证与用户凭证分离；配对 token 短期且一次性。

## 待补充

ER 图、部署拓扑、API 鉴权、设备配对时序、任务同步与离线冲突策略、队列重试、可观测性、备份恢复、容量与成本估算。
