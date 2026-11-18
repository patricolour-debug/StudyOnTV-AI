# 数据库设计

> 状态：BE-03 已建立 PostgreSQL 与迁移基础设施；DB-01 已实现 `users`、`families`、`family_members`；AUTH-01/02、FAM-01、CHILD-01 已实现；DEV-01 已实现 `devices`、`device_pairings`、`device_credentials`。学习任务、题库、答题、报告等业务表仍由后续 Issue 实现。

## 技术选型

- 数据库：PostgreSQL 17（本地开发使用 `postgres:17-alpine`）。
- ORM / 迁移工具：Prisma 7.10.1（`prisma-client` 生成器 + `@prisma/adapter-pg` + `pg`）。
- schema 与 migrations 统一由 Prisma 管理，不引入第二个 ORM，不使用 schema 自动同步替代正式迁移。
- 决策记录见 `docs/decisions.md` ADR-007（ORM/迁移）、ADR-008（身份与家庭模型）、ADR-009（认证 Token 与会话）、ADR-010（微信登录与身份保护）、ADR-011（家庭访问与当前家庭选择）、ADR-012（儿童档案最小化与软停用）与 ADR-013（设备身份与三阶段配对）。

## 当前 schema 状态

- 已实现表：`users`、`families`、`family_members`、`children`、`devices`、`device_pairings`、`device_credentials`、`auth_sessions`、`refresh_tokens`、`auth_security_events`。
- **AUTH-01 未新增 schema 或 migration**：直接使用 DB-01 已定义的 `users` 身份字段。
- **FAM-01 未新增 schema 或 migration**：直接使用已有 `families` / `family_members` 字段、唯一约束和索引；没有 `current_family_id` 字段。
- 迁移：
  - `20261111000000_init`：空 baseline，仅建立迁移链。
  - `20261111073927_add_user_family_membership_models`：创建身份/家庭三张表、4 个枚举、索引与外键。
  - `20261117083605_add_auth_sessions_refresh_tokens`：创建认证会话、Refresh Token 与安全事件三张表、2 个枚举、索引与外键。
  - `20261117134444_add_child_profiles`：创建 `children` 表、`child_grade` / `child_status` 枚举、索引与外键。
  - `20261117143850_add_device_management`：创建设备、配对、设备凭证三张表、4 个枚举、索引与外键。
- 尚未创建：`question_banks`、`questions`、`ai_generation_jobs`、`learning_tasks`、`task_questions`、`task_devices`、`answer_records`、`wrong_questions`、`audit_logs`。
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
  FAMILIES ||--o{ CHILDREN : has
  FAMILIES ||--o{ DEVICES : owns
  DEVICES ||--o{ DEVICE_PAIRINGS : pairs
  DEVICES ||--o{ DEVICE_CREDENTIALS : authenticates
  FAMILIES ||--o{ DEVICE_PAIRINGS : confirms
  USERS ||--o{ DEVICE_PAIRINGS : confirms
  USERS ||--o{ AUTH_SESSIONS : owns
  AUTH_SESSIONS ||--o{ REFRESH_TOKENS : issues
  AUTH_SESSIONS ||--o{ AUTH_SECURITY_EVENTS : audits
  USERS ||--o{ AUTH_SECURITY_EVENTS : acts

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
  CHILDREN {
    uuid id PK
    uuid family_id FK
    varchar nickname
    child_grade grade
    child_status status
    timestamptz created_at
    timestamptz updated_at
  }
  DEVICES {
    uuid id PK
    uuid family_id FK
    varchar display_name
    device_type device_type
    varchar platform
    varchar app_version
    jsonb public_key
    device_status status
    timestamptz last_seen_at
    timestamptz paired_at
    timestamptz revoked_at
  }
  DEVICE_PAIRINGS {
    uuid id PK
    uuid device_id FK
    varchar pairing_code_hash UK
    varchar challenge
    device_pairing_status status
    timestamptz expires_at
    uuid confirmed_family_id FK
    uuid confirmed_by_user_id FK
    int attempt_count
  }
  DEVICE_CREDENTIALS {
    uuid id PK
    uuid device_id FK
    varchar token_hash UK
    device_credential_status status
    timestamptz expires_at
    uuid replaced_by_credential_id FK
  }
  AUTH_SESSIONS {
    uuid id PK
    uuid user_id FK
    auth_session_status status
    timestamptz expires_at
    timestamptz revoked_at
    timestamptz last_refreshed_at
    timestamptz created_at
  }
  REFRESH_TOKENS {
    uuid id PK
    uuid session_id FK
    varchar token_hash UK
    refresh_token_status status
    timestamptz expires_at
    timestamptz used_at
    uuid replaced_by_token_id FK
  }
  AUTH_SECURITY_EVENTS {
    uuid id PK
    uuid user_id FK
    uuid session_id FK
    varchar event_type
    varchar request_id
    jsonb metadata
    timestamptz created_at
  }
```

说明：`created_by_user_id` 仅记录创建者；家庭所有者身份由 `family_members` 中 `role = owner` 的成员关系表示。

## 字段字典

### users

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 内部用户主键，绝不使用微信标识作为业务主键 |
| `wechat_openid_encrypted` | `text` | 否 | 无 | AES-256-GCM OpenID 密文，格式 `v1.<key_id>.<nonce>.<ciphertext>.<tag>`；禁止明文 |
| `wechat_openid_hash` | `varchar(128)` | 否 | 无 | OpenID 的 HMAC-SHA256 摘要（含 AppID 作用域，十六进制），主查找键；唯一 |
| `wechat_unionid_encrypted` | `text` | 是 | 无 | 可空的 AES-256-GCM UnionID 密文 |
| `wechat_unionid_hash` | `varchar(128)` | 是 | 无 | 可空的 UnionID HMAC-SHA256 摘要；仅普通索引，不设唯一，不用于自动合并 |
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

### children

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 孩子档案主键 |
| `family_id` | `uuid` | 否 | 无 | 外键 → `families.id`，孩子严格归属一个家庭 |
| `nickname` | `varchar(50)` | 否 | 无 | 昵称/称呼；同家庭允许重名 |
| `grade` | `child_grade` | 否 | 无 | 年级枚举 |
| `status` | `child_status` | 否 | `active` | `active` / `inactive` |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |
| `updated_at` | `timestamptz(3)` | 否 | 无（Prisma 更新） | 更新时间 |

隐私边界：本表只保存昵称、年级、状态和系统时间；不保存生日、性别、身份证号、学校、地址等敏感儿童信息。

### devices

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma UUIDv7） | 设备主键 |
| `family_id` | `uuid` | 是 | 无 | 配对成功后写入的家庭；初始 pending 为空 |
| `display_name` | `varchar(100)` | 否 | 无 | 设备显示名称 |
| `device_type` | `device_type` | 否 | `unknown` | tv/mobile/tablet/unknown |
| `platform` | `varchar(20)` | 否 | `android` | 平台，当前仅 android |
| `model` | `varchar(100)` | 是 | 无 | 可选设备型号 |
| `app_version` | `varchar(50)` | 否 | 无 | Android 客户端版本 |
| `public_key` | `jsonb` | 否 | 无 | P-256 公钥 JWK（EC / P-256 / x / y） |
| `status` | `device_status` | 否 | `pending_pairing` | pending_pairing/active/revoked |
| `last_seen_at` | `timestamptz(3)` | 是 | 无 | 最近心跳；在线状态由此动态计算 |
| `paired_at` | `timestamptz(3)` | 是 | 无 | 凭证交换完成时间 |
| `revoked_at` | `timestamptz(3)` | 是 | 无 | 解绑时间 |
| `created_at` / `updated_at` | `timestamptz(3)` | 否 | 自动 | 系统时间 |

### device_pairings

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（UUIDv7） | 配对记录主键 |
| `device_id` | `uuid` | 否 | 无 | 外键 → devices |
| `pairing_code_hash` | `varchar(64)` | 否 | 无 | 配对码 SHA-256 摘要，唯一；不存原文 |
| `challenge` | `varchar(128)` | 否 | 无 | 服务端随机挑战，用于签名绑定 |
| `status` | `device_pairing_status` | 否 | `pending` | pending/confirmed/exchanged/expired/cancelled |
| `expires_at` | `timestamptz(3)` | 否 | 无 | 配对码过期时间 |
| `confirmed_family_id` | `uuid` | 是 | 无 | 家长确认的家庭 |
| `confirmed_by_user_id` | `uuid` | 是 | 无 | 确认家长 |
| `confirmed_at` | `timestamptz(3)` | 是 | 无 | 确认时间 |
| `exchanged_at` | `timestamptz(3)` | 是 | 无 | 设备凭证交换时间 |
| `attempt_count` | `int` | 否 | `0` | 失败尝试次数，原子递增 |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |

### device_credentials

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（UUIDv7） | 凭证主键 |
| `device_id` | `uuid` | 否 | 无 | 外键 → devices |
| `token_hash` | `varchar(128)` | 否 | 无 | Device Refresh Token HMAC-SHA256 摘要，唯一 |
| `status` | `device_credential_status` | 否 | `active` | active/rotated/revoked |
| `expires_at` | `timestamptz(3)` | 否 | 无 | Refresh Token 过期时间 |
| `used_at` | `timestamptz(3)` | 是 | 无 | 轮换消费时间 |
| `revoked_at` | `timestamptz(3)` | 是 | 无 | 撤销时间 |
| `replaced_by_credential_id` | `uuid` | 是 | 无 | 轮换后的新凭证 |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |

### auth_sessions

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 会话主键 |
| `user_id` | `uuid` | 否 | 无 | 外键 → `users.id` |
| `status` | `auth_session_status` | 否 | `active` | `active` / `revoked` |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |
| `expires_at` | `timestamptz(3)` | 否 | 无 | 会话绝对过期时间，刷新不会延长 |
| `revoked_at` | `timestamptz(3)` | 是 | 无 | 撤销时间 |
| `revoke_reason` | `varchar(50)` | 是 | 无 | 受控原因（如 `logout`、`refresh_token_replay`） |
| `last_refreshed_at` | `timestamptz(3)` | 是 | 无 | 最近成功刷新时间 |
| `created_request_id` | `varchar(128)` | 是 | 无 | 创建会话请求的追踪 ID |

### refresh_tokens

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | Refresh Token 记录主键 |
| `session_id` | `uuid` | 否 | 无 | 外键 → `auth_sessions.id` |
| `token_hash` | `varchar(128)` | 否 | 无 | HMAC-SHA256 十六进制摘要，全局唯一；不存原文 |
| `status` | `refresh_token_status` | 否 | `active` | `active` / `rotated` / `revoked` |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 创建时间 |
| `expires_at` | `timestamptz(3)` | 否 | 无 | Token 过期时间（不超过 Session 绝对过期时间） |
| `used_at` | `timestamptz(3)` | 是 | 无 | 首次成功消费时间 |
| `revoked_at` | `timestamptz(3)` | 是 | 无 | 撤销时间 |
| `replaced_by_token_id` | `uuid` | 是 | 无 | 自关联到轮换后的新 Token |
| `created_request_id` | `varchar(128)` | 是 | 无 | 创建请求的追踪 ID |

### auth_security_events

| 字段 | PostgreSQL 类型 | 可空 | 默认值 | 说明 |
| --- | --- | --- | --- | --- |
| `id` | `uuid` | 否 | 无（Prisma 生成 UUIDv7） | 安全事件主键 |
| `user_id` | `uuid` | 是 | 无 | 外键 → `users.id` |
| `session_id` | `uuid` | 是 | 无 | 外键 → `auth_sessions.id` |
| `event_type` | `varchar(64)` | 否 | 无 | 受控事件类型 |
| `request_id` | `varchar(128)` | 是 | 无 | 请求追踪 ID |
| `metadata` | `jsonb` | 是 | 无 | 仅允许非敏感元数据 |
| `created_at` | `timestamptz(3)` | 否 | `CURRENT_TIMESTAMP` | 事件时间 |

安全事件类型：`refresh_token_replay_detected`、`session_revoked`、`refresh_token_revoked`（预留）。

## 枚举与状态语义

| 枚举类型 | 值 | 含义 |
| --- | --- | --- |
| `user_status` | `active` / `disabled` | 用户可正常使用 / 被停用（禁止登录和业务操作，数据保留） |
| `family_status` | `active` / `archived` | 家庭正常 / 已归档（只读或不可用，数据保留） |
| `family_member_role` | `owner` / `parent` / `viewer` | 家庭所有者 / 家长成员 / 只读成员（viewer 为 MVP 预留） |
| `family_member_status` | `active` / `removed` | 成员关系有效 / 已移除（保留历史，不物理删除） |
| `auth_session_status` | `active` / `revoked` | 会话有效 / 已撤销（包含主动登出与重放检测） |
| `refresh_token_status` | `active` / `rotated` / `revoked` | 当前有效 / 已轮换消费 / 已撤销（轮换与撤销均保留记录） |
| `child_grade` | `preschool` / `primary_1`–`primary_6` / `junior_1`–`junior_3` / `senior_1`–`senior_3` / `other` | 学龄前至高中及“其他”稳定年级值 |
| `child_status` | `active` / `inactive` | 档案可用 / 已停用（保留历史关联，不物理删除） |
| `device_type` | `tv` / `mobile` / `tablet` / `unknown` | 设备形态 |
| `device_status` | `pending_pairing` / `active` / `revoked` | 设备生命周期；在线状态不写入此字段 |
| `device_pairing_status` | `pending` / `confirmed` / `exchanged` / `expired` / `cancelled` | 配对状态 |
| `device_credential_status` | `active` / `rotated` / `revoked` | 设备 Refresh Token 状态 |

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
| `children` | 主键 | `PRIMARY KEY (id)` |
| `children` | 外键 | `family_id → families(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `devices` | 主键 | `PRIMARY KEY (id)` |
| `devices` | 外键 | `family_id → families(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `device_pairings` | 主键 | `PRIMARY KEY (id)` |
| `device_pairings` | 外键 | `device_id → devices(id)`、`confirmed_family_id → families(id)`、`confirmed_by_user_id → users(id)`，均为 `RESTRICT/CASCADE` |
| `device_pairings` | 唯一 | `UNIQUE (pairing_code_hash)` |
| `device_credentials` | 主键 | `PRIMARY KEY (id)` |
| `device_credentials` | 外键 | `device_id → devices(id)`、`replaced_by_credential_id → device_credentials(id)`，均为 `RESTRICT/CASCADE` |
| `device_credentials` | 唯一 | `UNIQUE (token_hash)` |
| `auth_sessions` | 主键 | `PRIMARY KEY (id)` |
| `auth_sessions` | 外键 | `user_id → users(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `refresh_tokens` | 主键 | `PRIMARY KEY (id)` |
| `refresh_tokens` | 外键 | `session_id → auth_sessions(id)`，`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `refresh_tokens` | 外键 | `replaced_by_token_id → refresh_tokens(id)`（自关联），`ON DELETE RESTRICT ON UPDATE CASCADE` |
| `refresh_tokens` | 唯一 | `UNIQUE (token_hash)` → `refresh_tokens_token_hash_key` |
| `auth_security_events` | 主键 | `PRIMARY KEY (id)` |
| `auth_security_events` | 外键 | `user_id → users(id)`、`session_id → auth_sessions(id)`，均为 `RESTRICT` / `CASCADE` |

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
| `children_family_id_status_idx` | children | `(family_id, status)` | 查询某家庭 active/inactive 孩子 |
| `devices_family_id_status_idx` | devices | `(family_id, status)` | 查询家庭设备/状态 |
| `devices_status_last_seen_at_idx` | devices | `(status, last_seen_at)` | 在线状态/运维查询 |
| `device_pairings_device_id_idx` | device_pairings | `device_id` | 设备配对历史 |
| `device_pairings_status_expires_at_idx` | device_pairings | `(status, expires_at)` | 清理/过期查询 |
| `device_pairings_confirmed_family_id_idx` | device_pairings | `confirmed_family_id` | 家庭配对审计 |
| `device_credentials_device_id_idx` | device_credentials | `device_id` | 查询设备全部凭证 |
| `device_credentials_device_id_status_idx` | device_credentials | `(device_id, status)` | 撤销/轮换 |
| `device_credentials_expires_at_idx` | device_credentials | `expires_at` | 过期清理 |
| `auth_sessions_user_id_idx` | auth_sessions | `user_id` | 查询用户的会话并支撑外键 |
| `auth_sessions_status_expires_at_idx` | auth_sessions | `(status, expires_at)` | 扫描/清理有效或过期会话 |
| `refresh_tokens_token_hash_key` | refresh_tokens | `token_hash`（唯一） | 刷新时定位 Token；摘要全局唯一 |
| `refresh_tokens_session_id_idx` | refresh_tokens | `session_id` | 查询会话的全部 Token |
| `refresh_tokens_session_id_status_idx` | refresh_tokens | `(session_id, status)` | 撤销会话下所有 active Token |
| `refresh_tokens_expires_at_idx` | refresh_tokens | `expires_at` | 过期 Token 清理与运维查询 |
| `auth_security_events_session_id_idx` | auth_security_events | `session_id` | 按会话审计 |
| `auth_security_events_user_id_idx` | auth_security_events | `user_id` | 按用户审计 |
| `auth_security_events_event_type_created_at_idx` | auth_security_events | `(event_type, created_at)` | 按事件类型和时间审计 |
| `auth_security_events_created_at_idx` | auth_security_events | `created_at` | 时间范围审计 |

## 删除策略

1. **优先软状态**：用户停用使用 `users.status = disabled`；家庭归档使用 `families.status = archived`；成员离开使用 `family_members.status = removed`。
2. **外键删除全部为 `RESTRICT`**：数据库不会因删除用户而级联删除家庭、成员关系或其他家庭数据；删除仍被引用的用户/家庭会被拒绝。
3. **外键更新为 `CASCADE`**：主键 UUID 正常不会变化；若未来必须变更，引用列同步更新。
4. 删除仍有成员的家庭会被数据库拒绝；必须先按产品与合规策略处理成员关系。
5. 物理删除用户前必须处理其创建的家庭和成员关系；产品层默认不提供物理删除，改用停用与数据保留/匿名化流程。
6. 后续引用 `families.id` 的业务表（设备、题库、任务等）同样必须使用 `RESTRICT`/`NO ACTION`，禁止对家庭数据做级联物理删除。
7. **孩子档案采用软停用**：`children.status = inactive` 保留行，供历史任务/答题/报告关联；本任务不提供物理删除。删除仍被 `children` 引用的家庭会被数据库拒绝。
8. **设备采用撤销而非物理删除**：`devices.status=revoked`，凭证标记 revoked，配对未完成记录 cancelled；历史保留。删除仍被设备/配对/凭证引用的家庭或设备会被数据库拒绝。
7. **认证记录不物理删除**：`auth_sessions`、`refresh_tokens`、`auth_security_events` 通过状态和保留策略处理；外键全部 `RESTRICT`，避免误删用户或会话时丢失安全审计证据。
8. 会话撤销时更新 `status = revoked` 并将该会话下所有 `active` Refresh Token 标记为 `revoked`；登出和重放检测均不删除历史记录。

## 认证会话生命周期

1. 登录（后续 Issue #6 调用 `AuthSessionService.createParentSession`）在**同一事务**中创建 `auth_sessions` 与首个 `refresh_tokens`，Refresh Token 原文只返回给调用方一次。
2. 会话使用固定绝对过期时间 `auth_sessions.expires_at`；每次刷新只更新 `last_refreshed_at`，**不会延长** `expires_at`。
3. 每个新 Refresh Token 的 `expires_at` 取「当前时间 + Refresh TTL」与「Session 绝对过期时间」的较小值。
4. 刷新时通过条件 UPDATE 原子消费旧 Token（`active → rotated`），创建新 Token 并写入 `replaced_by_token_id`。
5. 已轮换 Token 再次使用视为重放：撤销关联 Session、撤销该 Session 下所有 active Refresh Token、写入 `refresh_token_replay_detected` 审计事件。
6. 登出：通过 Refresh Token 定位 Session，撤销 Session、撤销全部 active Refresh Token，并写入 `session_revoked` 审计事件。
7. Access Token 仅短期有效；Guard 每次请求都校验 JWT，并查询 Session 与 User 状态，因此 Session 撤销后未过期的 Access Token 仍会被拒绝。
8. 审计写入在安全撤销事务提交之后执行；审计失败不会回滚已完成的撤销，但会以受控 500 失败关闭并记录服务端错误，不谎报成功。
9. 未来应针对 `refresh` / `logout` 增加限流（如 IP + Token 维度），本阶段未接入 Redis。

## 微信身份标识存储与查询策略（AUTH-01 已实现）

- **不明文存储**：OpenID / UnionID 由 `WechatIdentityCryptoService` 使用 AES-256-GCM 加密后写入 `wechat_openid_encrypted` / `wechat_unionid_encrypted`。数据库、日志、审计事件和 API 响应中均不出现明文微信身份。
- **不可作为业务 ID**：微信标识不作为主键、公开业务 ID 或 API 路径参数；内部用户统一使用 `users.id`。
- **密文格式**：`v1.<key_id>.<nonce_base64url>.<ciphertext_base64url>.<tag_base64url>`。每次加密生成独立 12 字节 nonce，使用 16 字节 GCM 认证标签；版本和 `key_id` 作为 AAD 绑定，篡改密文/标签会解密失败。
- **HMAC 查询摘要**：`wechat_openid_hash` / `wechat_unionid_hash` 保存 HMAC-SHA256 十六进制摘要，用于等值查找，不保存可逆明文。
  - OpenID：`HMAC-SHA256(WECHAT_ID_HASH_PEPPER, "openid:" + WECHAT_APP_ID + ":" + openid)`
  - UnionID：`HMAC-SHA256(WECHAT_ID_HASH_PEPPER, "unionid:" + unionid)`
- **唯一性**：OpenID 摘要唯一，确保同一微信身份不能重复创建内部用户；并发首次登录发生唯一键冲突（Prisma `P2002`）时重新查询已有用户，不产生重复用户。UnionID 摘要只建普通索引，当前不设唯一约束，且不用于自动合并账号。
- **主查找键**：`wechat_openid_hash`；UnionID 仅作为可选身份补充，不要求微信一定返回。
- **UnionID 补全**：已有用户此前无 UnionID、后续登录取得 UnionID 时，在 `wechat_unionid_hash IS NULL` 条件下安全补充；已有不同 UnionID 时记录受控告警但不覆盖、不合并。
- **密钥管理**：`WECHAT_ID_ENCRYPTION_KEY` 和 `WECHAT_ID_HASH_PEPPER` 均为 Base64URL 编码的 32 字节密钥，从环境变量注入；两者必须不同，也不得与 JWT Secret、Refresh Token Pepper 相同。密钥不入库、不写日志。
- **密钥轮换**：密文格式带版本和密钥 ID，为未来重加密/轮换保留空间；完整轮换后台机制尚未实现。
- **session_key**：不落库、不返回客户端；Provider 只提取 OpenID/UnionID。
- **多 AppID 边界**：当前按单一微信小程序 AppID 实现，OpenID HMAC 已包含 AppID 作用域；未来多 AppID 需要重新设计身份作用域、绑定与合并规则，可能新增 migration，本次不实现。

## 家庭创建事务与当前家庭选择（FAM-01 已实现）

创建家庭时，`FamiliesService` 在**同一 Prisma `$transaction`** 中完成：

1. 查询 `users`，确认用户存在且 `status = active`；
2. 插入 `families`（`created_by_user_id` = 认证上下文用户、`status = active`）；
3. 插入 `family_members`（同一家庭、同一用户、`role = owner`、`status = active`）；
4. 返回家庭和 owner 成员关系。

任一步失败整体回滚，不产生没有 owner 的家庭或孤立成员关系。集成测试通过临时 trigger 强制 owner member 插入失败，验证家庭记录也会回滚。

### 家庭状态与成员状态

- `families.status`：`active` / `archived`；只有 active 家庭可用于当前家庭查询和访问授权。
- `family_members.status`：`active` / `removed`；removed 成员不能读取家庭。
- `(family_id, user_id)` 唯一约束继续生效；同一用户在同一家庭只有一条成员记录。
- 外键继续 `ON DELETE RESTRICT`，不改变删除策略。
- 家庭创建者通过 `families.created_by_user_id` 记录；访问授权以 `family_members` 的 active owner/parent/viewer 关系为准。

### 当前家庭选择

- 本版本**不保存**用户永久 `current_family_id`，没有家庭选择偏好表。
- `GET /api/v1/families/current` 不传 `family_id` 时返回当前用户所有 active 家庭关系；只有一个时自动选中，多个时为 null。
- 传 `family_id` 时，服务层重新校验 userId + familyId + active membership + active family + `family:read`，只对本次请求生效。
- 后续每个家庭业务请求都必须重新校验成员关系，不能把上一次 `selected_family` 当作永久授权。

## 孩子档案生命周期（CHILD-01）

- 创建时 `status = active`，`family_id` 来自经过 `FamilyAccessGuard` 验证的 `request.familyContext`，不接受客户端 body 指定。
- 列表默认只返回 `status = active`；`include_inactive=true` 可查看已停用档案。
- 详情允许读取 inactive 档案，以保留历史查询能力。
- 更新可修改昵称、年级、状态；`inactive` 可恢复为 `active`。
- 所有读取和更新查询必须同时包含 `id` 与 `family_id`，禁止只按 child id 查询。
- 本任务不提供 DELETE 接口；儿童档案不物理删除。

## 设备与配对生命周期（DEV-01）

- 设备初始化：创建设备（pending_pairing，family_id 为空）和配对记录（pending），配对码 256-bit 随机、数据库只存 SHA-256 摘要，默认 5 分钟有效。
- 家长确认：FamilyAccessGuard 校验家庭/成员/`family:manage_content`；条件 UPDATE 将 pending → confirmed，保存 confirmedFamilyId/confirmedByUserId/confirmedAt，防止同一配对绑定两个家庭。
- 设备交换：设备使用私钥对 `device_id + pairing_id + challenge + expires_at` 签名；后端用存储的 P-256 公钥验证。事务内条件消费 confirmed → exchanged、设备 pending_pairing → active 并写入 family_id/paired_at，创建设备凭证。
- 设备认证：独立 device JWT（typ=device_access，sub=device_id，cid=credential_id），Guard 同时校验设备 active、家庭 active、凭证 active/未过期。
- Refresh Token：独立 Pepper 的 HMAC 摘要；原子轮换；旧凭证重放撤销该设备的 active 凭证体系。
- 解绑：设备 id + family_id 同时匹配；设备 revoked、active 凭证 revoked、未完成配对 cancelled；旧 Access/Refresh Token 立即失效。
- 在线状态由 `last_seen_at` + `DEVICE_ONLINE_THRESHOLD_SECONDS` 动态计算，不写入设备生命周期状态。

## 已实现与未来规划边界

| 范围 | 表 | 状态 |
| --- | --- | --- |
| 身份与家庭核心 | `users`、`families`、`family_members` | ✅ DB-01 已实现 |
| 家庭基础 API | 现有 `families` / `family_members` | ✅ FAM-01 已实现（无新表） |
| 微信身份登录 | 现有 `users` 身份字段 | ✅ AUTH-01 已实现（无新表） |
| 家长认证会话 | `auth_sessions`、`refresh_tokens`、`auth_security_events` | ✅ AUTH-02 已实现 |
| 孩子档案 | `children` | ✅ CHILD-01 已实现 |
| 设备与配对 | `devices`、`device_pairings`、`device_credentials` | ✅ DEV-01 已实现 |
| 题库与 AI | `question_banks`、`questions`、`ai_generation_jobs` | 后续 Issue |
| 学习任务与答题 | `learning_tasks`、`task_questions`、`task_devices`、`answer_records`、`wrong_questions` | 后续 Issue |
| 审计与模型配置 | `audit_logs`、`model_configs` | 后续 Issue |

## 必须落实的约束（后续表）

1. 家庭业务数据具备明确的 `family_id` 归属，并建立服务端授权校验。
2. 任务发布时保存题目快照，避免题库变更影响历史任务。
3. 答题提交、任务发布和设备命令具备幂等键或唯一约束。
4. 设备配对 token 仅存储必要的安全摘要，设置过期和一次性消费约束。
5. 为常用查询建立组合索引；敏感数据最小化收集并定义保留周期。
