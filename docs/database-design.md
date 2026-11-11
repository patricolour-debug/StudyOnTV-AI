# 数据库设计

> 状态：BE-03 已建立 PostgreSQL 与迁移基础设施；DB-01 已实现 `users`、`families`、`family_members` 三张核心表。其他业务表仍由后续 Issue 按领域逐步设计与落地。

## 技术选型

- 数据库：PostgreSQL 17（本地开发使用 `postgres:17-alpine`）。
- ORM / 迁移工具：Prisma 7.10.1（`prisma-client` 生成器 + `@prisma/adapter-pg` + `pg`）。
- schema 与 migrations 统一由 Prisma 管理，不引入第二个 ORM，不使用 schema 自动同步替代正式迁移。
- 决策记录见 `docs/decisions.md` ADR-007（ORM/迁移）与 ADR-008（身份与家庭模型）。

## 当前 schema 状态

- 已实现业务表：`users`、`families`、`family_members`。
- 迁移：
  - `20261111000000_init`：空 baseline，仅建立迁移链。
  - `20261111073927_add_user_family_membership_models`：创建上述三张表、4 个枚举、索引与外键。
- 尚未创建：`children`、`devices`、`device_pairings`、`device_credentials`、`question_banks`、`questions`、`ai_generation_jobs`、`learning_tasks`、`task_questions`、`task_devices`、`answer_records`、`wrong_questions`、`audit_logs`。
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
3. 迁移文件提交到 `backend/prisma/migrations/`，禁止修改已应用的迁移。
4. 部署环境执行：`npm run db:migrate:deploy`。
5. 使用 `npm run db:migrate:status` 检查是否有未应用迁移。
6. 本地需要清空数据时使用：`npm run db:reset -- --confirm-local-reset`（仅 local development）。

要求：

- 迁移文件必须纳入 Git。
- 已发布任务的题目快照等历史数据不得被后续迁移原地改写。
- 生产环境不得执行 `db:reset` 或 `migrate dev`。
- 空数据库可通过 `migrate deploy` 应用全部迁移（集成测试会创建临时空库验证）。

## 实体关系（已实现部分）

```mermaid
erDiagram
  USERS ||--o{ FAMILIES : creates
  USERS ||--o{ FAMILY_MEMBERS : joins
  FAMILIES ||--o{ FAMILY_MEMBERS : has

  USERS {
    uuid id PK
    text wechat_openid_encrypted
    varchar wechat_openid_hash UK
    text wechat_unionid_encrypted
    varchar wechat_unionid_hash
    user_status status
    timestamptz created_at
    timestamptz updated_at
  }
  FAMILIES {
    uuid id PK
    varchar name
    uuid created_by_user_id FK
    family_status status
    timestamptz created_at
    timestamptz updated_at
  }
  FAMILY_MEMBERS {
    uuid id PK
    uuid family_id FK
    uuid user_id FK
    family_member_role role
    family_member_status status
    timestamptz joined_at
    timestamptz created_at
    timestamptz updated_at
  }
```

说明：`created_by_user_id` 仅记录创建者；家庭所有者身份由 `family_members` 中 `role = owner` 的成员关系表示。

## 字段字典

### users

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 内部用户主键，绝不使用微信标识作为业务主键 |
| `wechat_openid_encrypted` | `text` | 否 | 无 | 应用层加密后的 OpenID 密文；禁止明文 |
| `wechat_openid_hash` | `varchar(128)` | 否 | 无 | OpenID 的 HMAC 摘要（十六进制），用于身份查找；唯一 |
| `wechat_unionid_encrypted` | `text` | 是 | 无 | 可空的加密 UnionID 密文 |
| `wechat_unionid_hash` | `varchar(128)` | 是 | 无 | 可空的 UnionID HMAC 摘要；仅普通索引，不设唯一 |
| `status` | `user_status` | 否 | `active` | 用户状态：`active` / `disabled` |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |
| `updated_at` | `timestamptz(3)` | 否 | 无（Prisma 更新） | 更新时间，由 Prisma Client 维护 |

### families

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 家庭主键 |
| `name` | `varchar(100)` | 否 | 无 | 家庭名称 |
| `created_by_user_id` | `uuid` | 否 | 无 | 创建家庭的内部用户；外键 → `users.id` |
| `status` | `family_status` | 否 | `active` | 家庭状态：`active` / `archived` |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |
| `updated_at` | `timestamptz(3)` | 否 | 无（Prisma 更新） | 更新时间 |

### family_members

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 成员关系主键 |
| `family_id` | `uuid` | 否 | 无 | 外键 → `families.id` |
| `user_id` | `uuid` | 否 | 无 | 外键 → `users.id` |
| `role` | `family_member_role` | 否 | 无 | `owner` / `parent` / `viewer` |
| `status` | `family_member_status` | 否 | `active` | `active` / `removed` |
| `joined_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 加入家庭时间 |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |
| `updated_at` | `timestamptz(3)` | 否 | 无（Prisma 更新） | 更新时间 |

## 枚举与状态语义

| 枚举类型 | 值 | 含义 |
| --- | --- | --- |
| `user_status` | `active` / `disabled` | 用户可正常使用 / 被停用（禁止登录和业务操作，数据保留） |
| `family_status` | `active` / `archived` | 家庭正常 / 已归档（只读或不可用，数据保留） |
| `family_member_role` | `owner` / `parent` / `viewer` | 家庭所有者 / 家长成员 / 只读成员（viewer 为 MVP 预留） |
| `family_member_status` | `active` / `removed` | 成员关系有效 / 已移除（保留历史，不物理删除） |

角色语义：

- `owner`：家庭所有者，可管理家庭成员、孩子、设备和家庭全部业务。创建家庭时由家庭服务创建 owner 成员关系；一个家庭应只有一个 owner（该约束由后续服务层保证，当前数据库不强制）。
- `parent`：经授权的家长成员，可根据权限管理孩子、题库和任务。
- `viewer`：只读成员，MVP 暂不开放使用。

> 由于 `(family_id, user_id)` 唯一约束与 `removed` 软移除并存，成员被移除后再次加入时必须复用原成员记录（更新 `status` / `role` / `joined_at`），不能重复插入新行。该规则由后续家庭成员服务实现。

## 主键、外键与唯一约束

| 表 | 约束 | 定义 |
| --- | --- | --- |
| `users` | 主键 | `PRIMARY KEY (id)` |
| `users` | 唯一 | `UNIQUE (wechat_openid_hash)` → `users_wechat_openid_hash_key` |
| `families` | 主键 | `PRIMARY KEY (id)` |
| `families` | 外键 | `created_by_user_id → users(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `family_members` | 主键 | `PRIMARY KEY (id)` |
| `family_members` | 外键 | `family_id → families(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `family_members` | 外键 | `user_id → users(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `family_members` | 唯一 | `UNIQUE (family_id, user_id)` → `family_members_family_id_user_id_key` |

所有外键均在 PostgreSQL 层建立并真实生效，不只依赖 Prisma Client 校验。

## 索引

| 索引 | 表 | 字段 | 用途 |
| --- | --- | --- | --- |
| `users_wechat_openid_hash_key` | users | `wechat_openid_hash`（唯一） | 微信 OpenID 身份查找并防止重复用户 |
| `users_wechat_unionid_hash_idx` | users | `wechat_unionid_hash` | UnionID 查询；非唯一，避免破坏多应用/多身份场景 |
| `families_created_by_user_id_idx` | families | `created_by_user_id` | 按创建者查询家庭，并支撑外键检查 |
| `families_status_idx` | families | `status` | 按家庭状态筛选 |
| `family_members_family_id_user_id_key` | family_members | `(family_id, user_id)`（唯一） | 防止同一用户重复加入同一家庭 |
| `family_members_family_id_status_idx` | family_members | `(family_id, status)` | 查询某家庭的有效成员 |
| `family_members_user_id_status_idx` | family_members | `(user_id, status)` | 查询某用户的有效家庭 |

## 删除策略

1. **优先软状态**：用户停用使用 `users.status = disabled`；家庭归档使用 `families.status = archived`；成员离开使用 `family_members.status = removed`。
2. **外键删除全部为 `RESTRICT`**：数据库不会因删除用户而级联删除家庭、成员关系或其他家庭数据；删除仍被引用的用户/家庭会被拒绝。
3. **外键更新为 `CASCADE`**：主键 UUID 正常不会变化；若未来必须变更，引用列同步更新。
4. 删除仍有成员的家庭会被数据库拒绝；必须先按产品与合规策略处理成员关系。
5. 物理删除用户前必须处理其创建的家庭和成员关系；产品层默认不提供物理删除，改用停用与数据保留/匿名化流程。
6. 后续引用 `families.id` 的业务表（孩子、设备、题库、任务等）同样必须使用 `RESTRICT`/`NO ACTION`，禁止对家庭数据做级联物理删除。

## 微信身份标识存储与查询策略

- **不明文存储**：OpenID / UnionID 仅以应用层加密后的密文写入 `*_encrypted` 字段。
- **不可作为业务 ID**：微信标识不作为主键、公开业务 ID 或 API 路径参数；内部用户统一使用 `users.id`。
- **HMAC 查询摘要**：`wechat_openid_hash` / `wechat_unionid_hash` 存放 HMAC 摘要（十六进制，字段长度兼容 SHA-256/SHA-512），用于等值查找，不保存可逆明文。
- **唯一性**：OpenID 摘要唯一，确保同一微信身份不能重复创建内部用户；UnionID 摘要只建普通索引，当前不设唯一约束，避免在多应用/多身份场景下产生不可逆的业务限制。
- **密钥管理**：加密密钥与 HMAC 密钥由密钥管理服务/环境变量注入，绝不入库、不写日志；密文建议带密钥版本前缀以支持轮换。
- **轮换**：轮换密钥需要重加密 `*_encrypted` 并重新计算对应 HMAC 摘要；轮换方案由后续身份安全 Issue 实现。
- **实现边界**：DB-01 只定义字段与约束，不实现加密服务、HMAC 服务、微信 API 或密钥管理；测试使用模拟密文与测试 HMAC 摘要。

## 家庭创建事务要求（后续服务实现）

创建家庭时，家庭服务必须在**同一数据库事务**中完成：

1. 插入 `families`（`created_by_user_id` = 当前用户）；
2. 插入 `family_members`（同一家庭、同一用户、`role = owner`、`status = active`）。

任一步失败必须整体回滚，避免出现没有 owner 的家庭或孤立成员关系。DB-01 只定义表结构与约束，不实现该服务。

## 已实现与未来规划边界

| 范围 | 表 | 状态 |
| --- | --- | --- |
| 身份与家庭核心 | `users`、`families`、`family_members` | ✅ DB-01 已实现 |
| 孩子档案 | `children` | 后续 Issue #9 |
| 设备与配对 | `devices`、`device_pairings`、`device_credentials` | 后续 Issue |
| 题库与 AI | `question_banks`、`questions`、`ai_generation_jobs` | 后续 Issue |
| 学习任务与答题 | `learning_tasks`、`task_questions`、`task_devices`、`answer_records`、`wrong_questions` | 后续 Issue |
| 审计与模型配置 | `audit_logs`、`model_configs` | 后续 Issue |

## 必须落实的约束（后续表）

1. 家庭业务数据具备明确的 `family_id` 归属，并建立服务端授权校验。
2. 任务发布时保存题目快照，避免题库变更影响历史任务。
3. 答题提交、任务发布和设备命令具备幂等键或唯一约束。
4. 设备配对 token 仅存储必要的安全摘要，设置过期和一次性消费约束。
5. 为常用查询建立组合索引；敏感数据最小化收集并定义保留周期。
