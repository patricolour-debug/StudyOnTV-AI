# StudyOnTV AI

面向中国大陆家庭的 AI 智能学习管理平台。家长通过微信小程序管理孩子、题库、学习任务和终端设备；孩子通过 Android TV、Android 手机或平板完成学习任务。

> 当前阶段：MVP 规划与项目初始化。本文档是项目入口，不代表系统已实现或已上线。

## 产品闭环

微信登录 → 创建家庭 → 添加孩子 → 绑定设备 → AI 生成题目 → 创建学习任务 → 多终端同步 → 学生答题 → 自动批改 → 学习报告。

## MVP 范围

- 微信小程序：登录、家庭/学生管理、设备配对、AI 出题、题库管理、任务发布、报告。
- Android 学习端：TV/手机/平板答题、设备配对、任务同步、离线缓存与恢复同步。
- 后端：身份与家庭权限、设备、AI 生成、题库、任务、答题、报告等模块。
- AI：结构化生成、Schema 校验、答案校验、去重、风险标记及人工复核。

暂不纳入首期：iOS/Apple TV、WebOS、Tizen、鸿蒙 NEXT、直播课程、社交、学校管理系统、复杂 Agent 和会员支付体系。

## 技术基线（MVP 建议）

| 层 | 建议技术 |
|---|---|
| 微信小程序 | 原生微信小程序 + TypeScript |
| 后端 | NestJS + TypeScript |
| 数据库 | PostgreSQL |
| 缓存/队列 | Redis + BullMQ |
| Android | Kotlin + Jetpack Compose |
| 本地存储 | Room / SQLite |
| API | REST + OpenAPI |
| 实时通信 | WebSocket（按需启用） |
| 部署 | Docker；模块化单体优先 |

具体版本、云服务商和模型供应商在技术架构阶段确认。

## 仓库结构

- `docs/`：产品、架构、数据模型、API、开发计划和决策记录。
- `miniprogram/`：微信小程序；已实现最小设备配对页。真实微信登录和设备配对全链路仍处于联调准备阶段，见 `docs/miniprogram/miniprogram-pairing-01-report.md` 和 `docs/miniprogram/miniprogram-pair-02-integration-readiness.md`。
- `backend/`：NestJS 后端。
- `android/`：Android TV/手机/平板客户端。
- `admin-web/`：预留，暂不属于 MVP。
- `infrastructure/`：部署、环境与运维配置。

## 协作方式

- ChatGPT：产品设计、架构、接口规范、开发任务拆分、代码审查。
- 腾讯 WorkBuddy：按任务书执行代码开发、测试和修复。
- GitHub：唯一项目档案与代码版本记录；通过 Issues 跟踪任务，通过 Pull Requests 审查变更。

## 开发原则

1. 独立设计与实现，不复制 StudyOnTV 等第三方项目的受限源代码、UI、文档、素材或题库。
2. 所有家庭数据必须在服务端做家庭归属与权限校验。
3. 任务发布时保存题目快照；答题和任务写入设计幂等机制。
4. 设备配对使用短期一次性 token；二维码不得包含永久设备凭证。
5. API Key 只保存在服务端；模型供应商通过适配层接入。
6. AI 程序校验通过不等于内容绝对正确；保留人工审核与纠错路径。
7. 未成年人个人信息、生成式 AI 服务和小程序上线要求需在上线前进行专项合规评估。

## 文档索引

- [产品需求文档 PRD v1.0](docs/PRD-v1.0.md)
- [技术架构设计文档 V1.0](docs/architecture.md)
- [数据库设计（待完善）](docs/database-design.md)
- [API 规范（待完善）](docs/api-specification.md)
- [开发计划](docs/development-plan.md)
- [决策记录](docs/decisions.md)
