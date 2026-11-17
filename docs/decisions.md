# 架构与产品决策记录（ADR）

本文件记录影响项目范围或技术方向的重要决策。新决策追加记录，不静默覆盖历史。

## ADR-001：独立重写

- 状态：已决定
- 决策：不申请 StudyOnTV 授权；独立设计、独立实现。
- 约束：不复制第三方受限源代码、UI、文档、图片、素材或题库；逐项审查第三方依赖许可证。

## ADR-002：首期市场与入口

- 状态：已决定
- 决策：首期面向中国大陆，以微信小程序作为家长管理入口。

## ADR-003：先交付完整 MVP

- 状态：已决定
- 决策：先完成核心家庭学习闭环，再按优先级迭代。

## ADR-004：客户端范围

- 状态：已决定
- 决策：首期支持 Android TV、Android 手机和平板；其他 TV/移动平台暂不纳入。

## ADR-005：模块化单体

- 状态：建议基线，待技术设计确认
- 决策：后端优先模块化单体，避免 MVP 阶段过早微服务化。

## ADR-006：模型供应商解耦

- 状态：已决定
- 决策：通过模型适配层接入模型；首期选择一个稳定供应商，预留多供应商扩展；密钥仅保存在后端。

## ADR-007：PostgreSQL ORM 与迁移工具

- 状态：已决定（BE-03）
- 决策：数据库使用 PostgreSQL 17；ORM 与迁移工具使用 Prisma 7.10.1（`prisma-client` 生成器 + `@prisma/adapter-pg` 驱动适配器 + `pg` 连接池）；schema 与 migrations 统一由 Prisma 管理，不引入第二个 ORM。

### 选择理由

1. **与现有技术栈兼容**：Prisma 7.10.1 要求 Node.js ^20.19 / ^22.12 / >=24.0（本工程使用 Node 24 LTS，`engines` 要求 ≥ 22.13.0）、TypeScript ≥ 5.4（本工程 6.0.3），已在本仓库实际安装、生成 Client、连接 PostgreSQL 17 并执行迁移验证。
2. **schema 与迁移同一套工具**：`schema.prisma` 是唯一模型来源，`prisma migrate` 负责创建、应用、查询状态和重置，避免 ORM 自动同步 schema 与手工 SQL 迁移并存。
3. **迁移工作流完整**：`migrate dev`、`migrate deploy`、`migrate status`、`migrate reset` 覆盖开发、预发布和生产要求。
4. **类型安全**：生成强类型 Client，配合 NestJS 的 `DatabaseService` 做统一连接与生命周期管理。
5. **事务能力**：支持交互式事务与嵌套事务，后续答题幂等、任务快照等场景可直接使用。
6. **驱动适配器模式**：Prisma 7 使用 `@prisma/adapter-pg` 和成熟 `pg` 连接池，连接池参数、超时和关闭行为可控，便于健康检查与优雅停机。
7. **测试友好**：可用独立 `TEST_DATABASE_URL` 运行真实 PostgreSQL 集成测试，不依赖 mock ORM。

### 放弃其他方案的原因

- **TypeORM**：与 NestJS 集成成熟，但装饰器实体模型与 Prisma 相比更依赖运行时元数据；迁移与 schema 同步的边界更易被误用（`synchronize`），且需要额外维护实体/DTO 映射。
- **Drizzle ORM**：类型推导与 SQL 可读性好，但缺少与 Prisma `migrate status` 对等的内置状态查询能力，迁移工作流需要更多自建脚本。
- **Sequelize**：TypeScript 类型体验与 NestJS 生态弱于 Prisma/TypeORM，迁移与事务 API 较旧。
- **MikroORM**：功能完整但团队熟悉度与生态规模较小，不利于后续招聘与维护。
- **原生 `pg` + 手写 SQL**：缺少 schema 版本化与类型安全，不满足本阶段“可重复迁移工作流”的目标。

### 连接方式

- 运行时连接串仅从环境变量 `DATABASE_URL` 读取，经 `AppConfigService.databaseUrl` 注入 `DatabaseService`，业务代码不得直接读取 `process.env`。
- `DatabaseService` 创建唯一的 Prisma Client（`@prisma/adapter-pg` + `pg` Pool，默认 pool max=10、连接超时 5s），启动时执行 `$connect()` 和只读 `SELECT 1` 验证；关闭时 `$disconnect()`。
- `staging` / `production` 缺少 `DATABASE_URL` 时启动校验失败；`development` / `test` 允许缺失，但会明确记录警告且 readiness 返回 503（数据库功能视为未启用）。
- 测试使用独立 `TEST_DATABASE_URL`，仅限本地且数据库名以 `_test` 结尾。

### 迁移命令

| 场景 | 命令 |
| --- | --- |
| 生成 Client | `npm run db:generate` |
| 校验 schema | `npm run db:validate` |
| 创建/应用开发迁移 | `npm run db:migrate:dev -- --name <name>` |
| 应用迁移（staging/production） | `npm run db:migrate:deploy` |
| 查询迁移状态 | `npm run db:migrate:status` |
| 本地开发重置（破坏性） | `npm run db:reset -- --confirm-local-reset` |
| 应用测试库迁移 | `npm run db:test:setup` |
| 数据库集成测试 | `npm run test:db` |

### 测试策略

- 使用真实 PostgreSQL 17 与独立 `studyontv_test` 数据库，不使用 mock ORM。
- `db-test-setup` 在连接前校验 `TEST_DATABASE_URL` 必须为 localhost/loopback 且数据库名以 `_test` 结尾；`production/staging` 直接拒绝。
- 集成测试覆盖：真实连接、baseline migration 已应用、最小读写、liveness/readiness、连接失败健康检查、应用关闭释放连接、测试数据清理。
- HTTP e2e 测试不依赖数据库：`DATABASE_URL` 置空时应用仍可启动，readiness 返回 503。

### 已知限制

1. BE-03 不创建任何业务表；`schema.prisma` 当前为空模型，仅有一个空的 baseline migration 和 Prisma 自动维护的 `_prisma_migrations` 元数据表。
2. Prisma 7 的 `prisma-client` 生成器输出到 `src/generated/prisma`，该目录被 Git 忽略，需要在安装/构建/测试前执行 `prisma generate`（已通过 npm 脚本自动触发）。
3. `prisma migrate dev` 需要数据库账号具备创建 shadow database 的权限（`CREATEDB`）；仅用于本地/测试。
4. 当前仓库无 CI，数据库集成测试需在具备 PostgreSQL（Docker Compose 或本地实例）的环境执行。
5. 未采用 Prisma 8 RC；升级需单独评估并遵循迁移指南。

## ADR-008：用户、家庭与家庭成员数据模型

- 状态：已决定（DB-01）
- 决策：新增 `users`、`families`、`family_members` 三张表；内部用户使用 UUID 主键；微信 OpenID/UnionID 仅存加密值与 HMAC 查询摘要；用户、家庭、成员关系一律禁止级联物理删除，优先使用状态字段。

### 内部 UUID 主键策略

- 三张表主键均为 PostgreSQL 原生 `uuid` 类型。
- `id` 由 Prisma Client 通过 `@default(uuid(7))` 生成 UUIDv7；`schema.prisma` 中未设置数据库默认值。
- 原因：
  1. 架构基线建议使用 UUIDv7（`docs/architecture.md` 8.3）。
  2. 当前数据库基线为 PostgreSQL 17，尚无内置 `uuidv7()` 函数，无法在不引入自定义函数的情况下提供数据库默认值。
  3. UUIDv7 具备时间有序性，有利于 B-tree 索引局部性，并避免暴露微信身份标识。
- 影响与约束：
  - 应用写入统一经过 Prisma Client，因此正常业务路径均会获得 UUIDv7。
  - 使用原生 SQL 插入时必须显式提供 `id`；这一点在数据库集成测试中已按此方式执行。
  - 若后续升级 PostgreSQL 18，可评估将数据库默认值改为 `uuidv7()`；若继续使用 PostgreSQL 17，可评估业务层统一的 UUIDv7 生成器，不改变列类型。
  - 微信 OpenID/UnionID 永不作为主键或公开业务 ID。

### 微信身份标识的存储与查询策略

- `users.wechat_openid_encrypted` / `wechat_unionid_encrypted` 保存应用层加密后的密文，禁止明文持久化。
- `users.wechat_openid_hash` / `wechat_unionid_hash` 保存 HMAC 摘要（十六进制，`varchar(128)`，兼容 SHA-256/SHA-512 输出），用于等值查找。
- `wechat_openid_hash` 建立唯一约束，保证同一微信身份不会重复创建内部用户。
- `wechat_unionid_hash` 仅建立普通索引，不设唯一约束：
  - UnionID 可能跨应用共享，唯一约束会限制未来多应用/多身份绑定场景；
  - 当前没有足够业务规则证明其全局唯一性；
  - 后续如需唯一性，应先明确多应用与账号合并规则，再通过新迁移评估。
- 密钥管理原则：
  - 加密密钥和 HMAC 密钥由密钥管理服务或环境变量注入，不存入数据库、不写日志、不返回客户端。
  - 密文应包含密钥版本信息，以支持轮换。
  - 轮换需要重加密密文并重新计算 HMAC 摘要；具体流程由后续身份安全 Issue 实现。
- DB-01 不实现加密服务、HMAC 服务、微信 API、登录或密钥管理；测试使用模拟密文和测试 HMAC 摘要，不写入任何真实微信标识。

### 删除策略

- 外键删除行为统一为 `ON DELETE RESTRICT`，更新行为为 `ON UPDATE CASCADE`。
- 不允许因为删除用户而级联删除家庭、成员关系或其他家庭业务数据：
  - 删除仍被 `families.created_by_user_id` 引用的用户会被拒绝；
  - 删除仍是 `family_members` 成员的用户会被拒绝；
  - 删除仍有成员的家庭会被拒绝。
- 业务优先使用状态字段：
  - 用户停用：`users.status = disabled`；
  - 家庭归档：`families.status = archived`；
  - 成员移除：`family_members.status = removed`。
- 成员被移除后再次加入时，必须复用 `(family_id, user_id)` 对应的原记录并更新状态/角色/加入时间，不能插入第二条记录；该行为由后续家庭成员服务实现。
- 物理删除必须走单独的数据保留/合规流程，先处理引用关系，默认不提供级联删除。
- 后续引用 `families.id` 的表必须沿用 `RESTRICT`/`NO ACTION`，不得对家庭业务数据做级联物理删除。

### 家庭创建与 owner 成员关系

- `families.created_by_user_id` 只表示创建者；家庭所有者由 `family_members.role = owner` 表示。
- 后续家庭服务必须在同一个数据库事务中创建家庭与 owner 成员关系，任一步失败整体回滚。
- 当前数据库未强制“每个家庭恰好一个 owner”；该约束依赖服务层与后续测试，避免在模型阶段引入过度限制。

### 未来需要补充的安全工作

1. 实现信封加密（如 AES-256-GCM）与 HMAC 服务，并接入密钥管理/KMS。
2. 设计密钥版本、轮换、重加密和历史数据迁移流程。
3. 实现微信登录与账号绑定（Issue #6/#7），确保不记录明文 OpenID/UnionID。
4. 增加家庭权限守卫、资源级授权和跨家庭越权测试（后续 Issue）。
5. 评估数据保留、删除、匿名化与未成年人个人信息合规要求。

## ADR-009：家长 Access Token 与不透明 Refresh Token 轮换

- 状态：已决定（AUTH-02）
- 决策：家长端采用「短期 HS256 JWT Access Token + 高熵不透明 Refresh Token」；Refresh Token 只存 HMAC-SHA256 摘要，使用原子轮换、重放检测、会话撤销和安全审计。微信登录接口本身不在本 ADR 范围内（Issue #6）。

### 为什么使用 JWT Access Token

- 受保护接口需要频繁鉴权；JWT 可避免每次请求都签发/查询 Access Token 记录。
- HS256 实现简单，使用 `jose` 维护签名与验签，不自行实现密码学。
- Access Token 只携带最小认证信息：内部 `users.id`、`auth_sessions.id`、`jti`、`typ`、`iss`、`aud`、`iat`、`exp`。
- 短有效期（默认 600 秒）降低泄露风险；Guard 仍查询 Session/User 状态，登出或撤销后立即失效。

### 为什么 Refresh Token 不使用 JWT

- Refresh Token 生命周期长、权限高，不透明随机值更容易做到高熵、不可预测，且不携带可解码业务信息。
- 不透明 Token 便于服务端完全控制轮换、撤销和重放检测。
- 数据库只保存 HMAC-SHA256 摘要，即使数据库泄露也无法直接恢复可用的 Refresh Token。
- Refresh Token 使用独立的 `REFRESH_TOKEN_PEPPER`，与 `JWT_ACCESS_SECRET` 完全分离；不满足独立性时启动校验拒绝（staging/production 强制，且两者不得相同）。

### 轮换、并发与重放

- `POST /api/v1/auth/refresh` 在数据库事务中执行条件 UPDATE：`WHERE status='active' AND expires_at > now`，只有一行能被更新为 `rotated`。
- 并发刷新同一 Token 时，只有一个事务更新成功并获得新凭证；失败事务回读为已轮换并触发重放响应。
- 重放处理在独立事务中撤销 Session、撤销该 Session 下所有 active Refresh Token，并在安全审计表记录 `refresh_token_replay_detected`。
- 由于重放会撤销整个会话，并发双刷新后即使其中一个请求返回了成功凭证，该凭证所属 Session 也已被撤销，不能再通过 Guard 或刷新。
- 旧 Refresh Token 记录永不删除，保留摘要、状态、`used_at` 和 `replaced_by_token_id`，用于检测重放和审计。

### 会话生命周期

- `auth_sessions.expires_at` 是固定绝对过期时间；刷新只更新 `last_refreshed_at`，不延长会话。
- 新 Refresh Token 的 `expires_at` 取「当前时间 + Refresh TTL」与 Session 绝对过期时间的较小值。
- 默认：Access Token 600 秒、Refresh Token 30 天、Session 30 天；均由 `AUTH_ACCESS_TOKEN_TTL_SECONDS`、`AUTH_REFRESH_TOKEN_TTL_DAYS`、`AUTH_SESSION_TTL_DAYS` 配置。
- 登出撤销 Session 及全部 active Refresh Token；Access Token 即使未过期也因 Guard 的 Session 检查被拒绝。

### 审计失败边界

- 撤销操作先提交，再写安全事件。审计写入失败不会回滚撤销，也不会让安全事件被静默忽略：服务返回受控 500，并记录不含敏感数据的服务端错误。
- 该策略保证「安全状态已撤销」优先于「审计成功」，同时不谎报审计成功。
- 安全事件 metadata 只允许非敏感信息；不记录 Token、摘要、Secret、OpenID/UnionID。

### 配置与密钥

- `JWT_ACCESS_SECRET`、`REFRESH_TOKEN_PEPPER` 从环境变量读取，至少 32 字节；不得写死、提交或写日志。
- staging/production 缺失或过短时启动失败；development/test 缺失时认证操作失败关闭（不提供固定默认密钥）。
- `JWT_REFRESH_SECRET` 为历史预留项，当前不使用；不为其引入第二套 Refresh Token 机制。
- `issuer`、`audience` 由 `AUTH_JWT_ISSUER`、`AUTH_JWT_AUDIENCE` 配置，验证时固定校验。
- 未来需要补充密钥轮换、限流（refresh/logout）、异常设备/账号行为检测和安全事件告警。

### 放弃方案

- **Refresh Token 也用 JWT**：难以在不查库的情况下实现一次性轮换与重放检测，且长生命周期 JWT 泄露后风险更高。
- **只使用不透明会话 Token（无 JWT）**：每次请求都需查库，虽然更易撤销，但不符合当前 REST API 的短期凭证设计。
- **Passport 全家桶**：只需 JWT 验签与自定义会话校验，引入 Passport 会增加依赖与抽象，收益有限。
- **将 Refresh Token 明文/可逆加密存储**：不符合最小泄露原则；HMAC 摘要足以做等值查找且不可恢复原文。
- **刷新时延长 Session**：会导致会话无限续期；采用固定绝对过期时间。
