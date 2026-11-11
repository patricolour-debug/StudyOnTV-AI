# 数据库设计

> 状态：BE-03 已建立 PostgreSQL 与迁移基础设施；业务表结构仍待后续 Issue 按领域逐步设计与落地。正式字段字典、外键、索引、ER 图会随对应业务模块补充。

## 技术选型

- 数据库：PostgreSQL 17（本地开发使用 `postgres:17-alpine`）。
- ORM / 迁移工具：Prisma 7.10.1（`prisma-client` 生成器 + `@prisma/adapter-pg` + `pg`）。
- schema 与 migrations 统一由 Prisma 管理，不引入第二个 ORM，不使用 schema 自动同步替代正式迁移。
- 决策记录见 `docs/decisions.md` ADR-007。

## 当前 schema 状态

- `backend/prisma/schema.prisma` 目前只有 datasource 与 generator，**没有任何业务模型**。
- 现有迁移：`20261111000000_init`（空 baseline，仅建立迁移链）。
- 数据库中除 Prisma 自动维护的 `_prisma_migrations` 元数据表外，不创建用户、家庭、孩子、设备、题库、任务、答题等业务表；这些表由各自的业务 Issue 负责。
- 迁移历史通过 `npm run db:migrate:status` 查询。

## 连接配置

- 运行时只读取环境变量 `DATABASE_URL`，经 `AppConfigService` 暴露给 `DatabaseService`。
- `DATABASE_URL` 必须是 `postgresql://` 或 `postgres://` 连接串。
- `staging` / `production` 必须配置 `DATABASE_URL`，否则启动校验失败。
- `development` / `test` 允许不配置：应用启动时明确记录警告，数据库功能禁用，readiness 返回 503。
- 连接由单一 `DatabaseService` 管理（Prisma Client + pg Pool），应用关闭时通过 Nest 生命周期钩子释放。
- 连接串、账号、密码不得写入日志或返回客户端；错误信息只保留通用描述。

## 环境隔离

| 环境 | 数据库 | 说明 |
| --- | --- | --- |
| local | `studyontv_dev` | 本地 Docker Compose 或本地 PostgreSQL |
| test | `studyontv_test` | 集成测试专用，必须本地且后缀 `_test` |
| staging | 独立实例 | 仅通过 `npm run db:migrate:deploy` 应用已审核迁移 |
| production | 独立实例 | 禁止 reset/dev 命令；仅允许 deploy |

- 集成测试只读取 `TEST_DATABASE_URL`，不会使用 `DATABASE_URL`。
- `db:reset` 在脚本内部校验 `NODE_ENV=development`、localhost/loopback、数据库名 `_dev` 后缀，并要求显式 `--confirm-local-reset`；检测到 production 或无法确认的环境直接拒绝。
- 本地开发数据不进入 Git；Docker 数据保存在命名卷中。

## 迁移工作流

1. 修改 `backend/prisma/schema.prisma`。
2. 本地数据库运行时创建迁移：`npm run db:migrate:dev -- --name <name>`。
3. 迁移文件提交到 `backend/prisma/migrations/`，禁止手工修改已应用的迁移。
4. 部署环境执行：`npm run db:migrate:deploy`。
5. 使用 `npm run db:migrate:status` 检查是否有未应用迁移。
6. 本地需要清空数据时使用：`npm run db:reset -- --confirm-local-reset`（仅 local development）。

要求：

- 迁移文件必须纳入 Git。
- 已发布任务的题目快照等历史数据不得被后续迁移原地改写。
- 生产环境不得执行 `db:reset` 或 `migrate dev`。
- 空数据库可通过 `migrate deploy` 应用全部迁移。

## 核心实体（规划，本阶段不创建）

- 身份与家庭：`users`、`families`、`family_members`、`children`
- 设备：`devices`、`device_pairings`
- 题库：`question_banks`、`questions`
- 学习：`learning_tasks`、`task_devices`、`task_questions`、`answer_records`、`wrong_questions`
- AI 与运营：`model_configs`、`ai_generation_jobs`、`audit_logs`

## 必须落实的约束

1. 家庭业务数据具备明确的 `family_id` 归属，并建立服务端授权校验。
2. 任务发布时保存题目快照，避免题库变更影响历史任务。
3. 答题提交、任务发布和设备命令具备幂等键或唯一约束。
4. 设备配对 token 仅存储必要的安全摘要，设置过期和一次性消费约束。
5. 为常用查询建立组合索引；敏感数据最小化收集并定义保留周期。

正式设计需补充字段字典、外键、唯一约束、索引、数据保留与删除策略。
