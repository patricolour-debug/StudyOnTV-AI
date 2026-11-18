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
- DB-01 阶段不实现加密服务、HMAC 服务、微信 API、登录或密钥管理；后续 AUTH-01 已在现有字段上实现真实 AES-256-GCM 加密与 HMAC 摘要，详见 ADR-010。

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

## ADR-010：微信小程序登录与身份标识保护

- 状态：已决定（AUTH-01）
- 决策：服务端调用微信官方 `GET https://api.weixin.qq.com/sns/jscode2session` 验证小程序临时 code，以 OpenID 作为唯一主查找身份；OpenID/UnionID 使用 AES-256-GCM 加密、HMAC-SHA256 摘要查询；成功解析内部用户后调用 AUTH-02 的 `createParentSession()` 签发会话。

### 微信官方 code2Session

- 只允许服务端使用 `WECHAT_APP_ID` / `WECHAT_APP_SECRET` 调用微信接口；AppSecret 不进入小程序、不写日志、不参与本地身份加密/HMAC。
- 请求参数：`appid`、`secret`、`js_code`、`grant_type=authorization_code`；默认超时 5000ms（`WECHAT_API_TIMEOUT_MS`，1000–15000ms）。
- 不自动重试登录 code；code 一次性使用，重复使用按无效 code 处理。
- 只提取 OpenID 和可选 UnionID，`session_key` 不落库、不返回、不记录。
- 上游分类：无效/重复 code → 401；限流 → 429；超时、网络、HTTP 失败、系统繁忙、JSON/字段异常 → 受控 503；配置缺失 → 受控 503。上游 `errmsg`、响应全文和完整 URL 不返回客户端。

### 为什么以 OpenID 为主查找身份

- OpenID 在同一微信小程序 AppID 内稳定且唯一，直接对应“这个微信用户在该小程序中的身份”。
- `users.wechat_openid_hash` 已有唯一约束，适合做并发安全的查找/创建主键，不需要新增表或第二套用户体系。
- 内部业务仍统一使用 `users.id`；OpenID 不是主键、不对外暴露。
- OpenID HMAC 输入包含 AppID 作用域，避免未来多 AppID 时相同 OpenID 字符串被错误关联。

### UnionID 的地位

- UnionID 可以缺失，不要求微信一定返回；缺失时登录仍成功，字段保持 nullable。
- 已有用户此前没有 UnionID、后续登录取得时，可在 `wechat_unionid_hash IS NULL` 条件下安全补全。
- 已有不同 UnionID 时不覆盖、不自动合并两个内部用户；仅记录不含身份值的受控告警。
- 本版本不以 UnionID 作为主查找键，也不实现微信账号合并/多账号绑定。

### AES-256-GCM 身份加密

- 加密算法：AES-256-GCM，密钥 32 字节，随机 12 字节 nonce，16 字节认证标签。
- 序列化：`v1.<key_id>.<nonce_base64url>.<ciphertext_base64url>.<tag_base64url>`。
- 版本号和 `key_id` 作为 AAD 绑定；每次加密使用独立随机 nonce，禁止复用。
- 提供 `decryptIdentity()` 用于未来业务读取身份；篡改密文/标签或 key_id 不匹配时解密失败。
- 密钥来自 `WECHAT_ID_ENCRYPTION_KEY`（Base64URL 32 字节）和 `WECHAT_ID_ENCRYPTION_KEY_ID`；密钥版本化格式为未来重加密/轮换保留空间，完整轮换机制后续实现。

### HMAC-SHA256 查询摘要

- OpenID：`HMAC-SHA256(WECHAT_ID_HASH_PEPPER, "openid:" + WECHAT_APP_ID + ":" + openid)`。
- UnionID：`HMAC-SHA256(WECHAT_ID_HASH_PEPPER, "unionid:" + unionid)`。
- 摘要为十六进制，存 `wechat_openid_hash` / `wechat_unionid_hash`；OpenID 摘要唯一，UnionID 摘要普通索引。
- 禁止普通 SHA256、Base64、AppSecret、JWT Secret 或 Refresh Pepper 作为身份摘要密钥。

### 密钥分离

- `WECHAT_ID_ENCRYPTION_KEY` 与 `WECHAT_ID_HASH_PEPPER` 必须是 Base64URL 编码且解码后恰好 32 字节，二者不同。
- 两者均不得等于 `JWT_ACCESS_SECRET` 或 `REFRESH_TOKEN_PEPPER`；AppSecret 仅用于微信上游调用。
- staging/production 缺失或格式错误时启动失败；development/test 允许缺少真实凭据，但实际登录失败关闭（返回受控 503），不使用假身份或默认密钥。
- 所有密钥从 `AppConfigService` 读取，业务代码不直接读取 `process.env`。

### 用户创建与并发

- 主查找键为 `wechat_openid_hash`；找到即复用内部 `users.id`。
- 未找到时加密 OpenID/UnionID、计算摘要并创建用户。
- 并发首次登录可能同时查询不到并同时创建；依赖现有 `users_wechat_openid_hash_key` 唯一约束，捕获 Prisma `P2002` 后重新查询已有用户。禁止删除唯一约束、返回 500 或创建重复用户。
- 并发请求最终使用同一个内部 user，并各自调用 `createParentSession()` 建立独立合法 Session。
- 查找到 disabled 用户时不由 AUTH-01 创建替代用户；调用会话服务并由 AUTH-02 拒绝。

### 失败与日志

- 微信上游失败发生在用户创建之前，不产生用户或 Session。
- 登录日志只记录 request_id、Provider 成功/失败类别、用户新建/复用状态和内部 user_id。
- 禁止记录 code、OpenID、UnionID、session_key、AppSecret、完整微信请求 URL、上游响应全文、身份密文/摘要、Access/Refresh Token 和密钥。

### 单一 AppID 边界

- 本版本仅支持一个微信小程序 AppID；配置只有一个 `WECHAT_APP_ID`。
- 未来接入多个 AppID 时，必须重新设计身份作用域、账号绑定和合并规则，可能需要新增 `app_id` 维度字段/表及 migration；本次不提前实现多 AppID 账号体系。

### 放弃方案

- **客户端直接调用微信接口**：会暴露 AppSecret，且无法保证 code 服务端验证。
- **明文/Base64 存储 OpenID/UnionID**：不符合隐私与最小泄露原则。
- **普通 SHA256 作为查询摘要**：低熵身份可被字典攻击，必须使用带独立 Pepper 的 HMAC。
- **UnionID 自动合并账号**：UnionID 跨应用，直接合并会产生不可逆的错误账号关联。
- **用 AppSecret 兼任加密/HMAC 密钥**：违反密钥分离，AppSecret 轮换会导致历史身份不可读。
- **为微信登录新增第二套用户表/新 schema**：现有 `users` 字段与唯一约束已足够，新增表会破坏身份单一来源。

## ADR-011：家庭访问授权与当前家庭选择策略

- 状态：已决定（FAM-01）
- 决策：家庭创建与 owner 成员关系在同一事务完成；家庭访问统一经过 `FamilyAccessService` 与 `FamilyAccessGuard`；当前家庭不持久化，通过请求级 `family_id` 选择；权限矩阵集中定义，非成员/不存在家庭统一 404。

### 家庭创建事务

- `POST /api/v1/families` 只接受 `name`，创建者来自 `request.auth.userId`，不信任客户端用户/角色/状态字段。
- 在同一个 Prisma `$transaction` 中：校验用户 active → 插入 `families`（active）→ 插入 `family_members`（owner、active）。
- 任一步失败整体回滚；必须避免没有 owner 的孤立家庭，也必须避免事务外补 owner。
- 不新增 schema/migration；复用 `families`、`family_members`、唯一约束、索引和外键。

### 当前家庭不持久化

- 不新增 `current_family_id` 字段、家庭偏好表或全局默认家庭。
- `GET /api/v1/families/current` 不传 `family_id` 时返回当前用户全部 active 家庭关系：
  - 0 个：`families=[]`，`selected_family=null`。
  - 1 个：自动设置 `selected_family`。
  - 多个：`selected_family=null`，由客户端选择。
- 传 `family_id` 时只对本次请求生效；后端重新校验 userId + familyId + active membership + active family + `family:read`。
- 后续业务请求不得把上一次 `selected_family` 当成永久授权；每次请求重新校验成员关系。

### 权限矩阵

| 权限 | owner | parent | viewer |
| --- | --- | --- | --- |
| `family:read` | ✅ | ✅ | ✅ |
| `family:manage_content` | ✅ | ✅ | ❌ |
| `family:manage_members` | ✅ | ❌ | ❌ |
| `family:manage_settings` | ✅ | ❌ | ❌ |

- 权限集中在 `family-permissions.ts` 的 `hasFamilyPermission()`，Controller 不得散落 `if role === 'owner'`。
- 未知角色或未知权限一律拒绝。
- 本阶段只实际开放 family:read 对应接口；manage_content/manage_members/manage_settings 为后续 Issue 预留，不实现成员管理、邀请、移除、角色修改、家庭设置或归档 API。

### FamilyAccessService 与 Guard

- `FamilyAccessService` 是唯一授权入口：所有查询显式包含 `userId + familyId`，并校验 user active、membership active、family active。
- `FamilyAccessGuard` 只消费 `request.auth.userId`，不解析/验签 JWT；必须与 `ParentAuthGuard` 组合使用。
- Guard 支持路径 `:familyId` 和查询 `family_id`；同一请求多个来源不一致返回 400，非法 UUID 返回 400。
- Guard 必须存在有效的 `@RequireFamilyPermission()` 声明；缺失或非法声明一律 403，不能默认放行。根据该 metadata 检查集中权限矩阵，并将验证后的家庭上下文放入 request。
- `@FamilyAccessOptional()` 只允许不指定目标家庭（当前家庭列表）；它不绕过权限声明，Guard 仍要求有效 `@RequireFamilyPermission('family:read')`，Service 仍只查询当前 userId 的 active 关系。

### 错误与信息隔离

- 401：未登录或 Token/Session/User 无效。
- 400：参数缺失/非法、family_id 冲突或非法 UUID、创建名称非法。
- 404：家庭不存在、非成员、成员 removed、家庭 archived；这些场景使用相同错误消息，不泄露家庭是否存在、名称或成员信息。
- 403：当前用户是 active 成员但角色没有所需权限。
- 禁止仅凭 familyId 查询后就认为已授权；禁止客户端传 userId/role 决定身份或权限；禁止对所有用户返回完整家庭列表。

### 为什么不做当前家庭持久化

- 多家庭场景下，服务端持久化“当前家庭”会引入陈旧状态和跨设备一致性问题，也容易让业务误把选择当成授权凭证。
- 请求级 `family_id` + 每次重新授权更简单、更安全，且不需要 migration。
- 未来若产品确需记住客户端选择，应作为客户端偏好或独立设计，并仍以服务端成员校验为准。

### 放弃方案

- **新增 `current_family_id` 字段**：引入跨设备/陈旧授权风险，本任务不需要。
- **全局默认家庭**：多家庭成员会被错误路由，且可能绕过显式选择。
- **只在 Controller 检查角色**：Service 被其他入口调用时会失去授权保障。
- **非成员返回 403 以区分存在性**：会泄露家庭是否存在，统一使用 404。
- **创建家庭后再异步补 owner**：会产生孤立家庭，必须同事务。

## ADR-012：儿童档案字段最小化、软停用与家庭请求级授权

- 状态：已决定（CHILD-01）
- 决策：`children` 仅保存昵称、年级、状态和系统时间；孩子档案采用 `active/inactive` 软停用；所有孩子接口通过查询参数 `family_id` 进入现有 FamilyAccessGuard/Service 授权，并在每条 Child 查询中同时限定 `child.id + family_id`。

### 字段最小化

- 只收集：`nickname`、`grade`、`status`、`created_at`、`updated_at`。
- 明确不收集：生日、性别、身份证号、学校名称/地址、家庭住址及其他非必要儿童敏感信息。
- 同家庭允许相同昵称，不建立昵称唯一约束。
- 年级使用稳定枚举值，避免自由文本导致的规范化与统计问题。

### 软停用

- `child_status` 仅 `active` / `inactive`；创建固定 active。
- 停用通过 `PATCH status=inactive`，记录保留；允许恢复 active。
- 不提供 DELETE 接口，不进行物理删除；历史任务、答题、报告可以继续关联该档案（后续表实现时使用 RESTRICT）。
- 列表默认只返回 active；`include_inactive=true` 才返回停用档案；详情允许读取 inactive。

### 家庭归属与 IDOR 防护

- 所有孩子路由必须使用 ParentAuthGuard + FamilyAccessGuard。
- `family_id` 必须来自查询参数，body 不接受 family_id/userId/role；授权只由 Guard 和服务层完成。
- 创建/更新需要 `family:manage_content`；读取需要 `family:read`；viewer 只读。
- Controller 不根据客户端 role 判断权限；`request.familyContext` 只由 Guard 写入。
- 列表/详情/更新的数据库查询都必须显式包含 `familyId`；详情/更新同时包含 `child.id` 与 `family_id`。
- 不存在、其他家庭孩子、家庭不匹配统一 404，不泄露孩子是否存在或字段。
- 同一用户属于家庭 A/B 时，传 A 的 family_id 和 B 的 child_id 仍必须 404，且不得修改 B 的数据。

### 数据库与迁移

- 新增 `children` 表、`child_grade` / `child_status` 枚举、`(family_id, status)` 索引。
- 外键 `family_id → families(id)` 使用 `ON DELETE RESTRICT ON UPDATE CASCADE`，禁止级联删除孩子。
- 主键使用项目既定 UUIDv7；历史 migration 不修改。
- 儿童档案不建立不必要的唯一约束。

### 放弃方案

- **物理删除孩子**：会破坏历史任务/答题/报告关联，采用软停用。
- **把 family_id 放进 body 或使用 current_family_id**：违反 FAM-01 请求级选择策略，且扩大信任边界。
- **只按 childId 查询**：无法防止跨家庭 IDOR。
- **允许 viewer 创建/更新**：违反 owner/parent/manage_content 角色基线。
- **收集更多儿童资料**：违反最小化原则。

## ADR-013：Android 设备身份、三阶段配对与凭证生命周期

- 状态：已决定（DEV-01）
- 决策：设备使用独立身份体系；采用「初始化配对 → 家长确认 → 设备 P-256 签名交换」三阶段；设备 Access Token 与家长 Token 完全分离；配对码只存 SHA-256 摘要；设备 Refresh Token 只存独立 Pepper 的 HMAC 摘要；解绑采用撤销而非物理删除。

### 数据模型

- `devices`：family_id 可空（pending_pairing 时为空），交换成功后写入；display_name/device_type/platform/model/app_version/public_key/status/last_seen_at/paired_at/revoked_at。
- `device_pairings`：pairing_code_hash 唯一、challenge、status、expires_at、confirmed_family_id/confirmed_by_user_id/confirmed_at、exchanged_at、attempt_count。
- `device_credentials`：token_hash 唯一、status、expires_at、used_at/revoked_at、replaced_by_credential_id 自关联。
- 不收集 IMEI、MAC、Android ID、序列号；只保存 P-256 公钥 JWK。
- 所有外键 `RESTRICT/CASCADE`；不物理删除设备历史。

### 三阶段配对

1. 初始化：创建设备 pending_pairing + 配对 pending；配对码 256-bit CSPRNG，返回原文一次，数据库只存 SHA-256；challenge 256-bit；默认 5 分钟。
2. 家长确认：ParentAuthGuard + FamilyAccessGuard + `family:manage_content`；条件 UPDATE pending → confirmed，保存家庭/家长/时间；同一配对只能确认一次，不能绑定两个家庭。
3. 交换：设备用私钥对 `studyontv-device-pairing:v1` + device_id + pairing_id + challenge + expires_at 做 P-256 ECDSA/SHA-256（DER）签名；后端验证公钥签名；事务内 confirmed→exchanged、设备→active+family_id、创建凭证；并发最多一个成功。

### 设备凭证

- Device Access Token：独立 `DEVICE_ACCESS_TOKEN_SECRET`、issuer、audience；HS256；typ=device_access；sub=device_id；cid=credential_id；默认 10 分钟。
- Device Refresh Token：32 字节 CSPRNG Base64URL；独立 `DEVICE_REFRESH_TOKEN_PEPPER` 的 HMAC-SHA256；默认 30 天。
- DeviceAuthGuard 每次请求验证 JWT 后查询设备 active、家庭 active、凭证 active/未过期；解绑或轮换后旧 Access Token 立即失效。
- Refresh 原子轮换；旧 token 重放撤销该设备全部 active 凭证。
- 设备凭证与家长 JWT/Refresh 完全分离，互不通用。

### 状态机与解绑

- 设备：pending_pairing → active → revoked；revoked 不允许恢复 active。
- 配对：pending → confirmed → exchanged；过期/取消不可交换；已 exchanged 不因解绑回退。
- 解绑：设备 id + family_id 同时匹配；事务内设备 revoked、active 凭证 revoked、pending/confirmed 配对 cancelled；重复解绑幂等。
- 在线状态由 last_seen_at 动态计算（默认 180 秒），不是生命周期状态。

### 安全与限制

- 配对码、challenge、签名、Token 原文不写日志。
- 初始化按 IP、心跳按设备做进程内频率限制；单实例实现，未来多实例应迁移到共享限流。
- 交换失败签名原子递增 attempt_count（默认上限 10）。
- 设备列表只返回家庭设备，不返回公钥/Token/摘要；跨家庭统一 404。
- 本阶段不实现设备任务分发、题目同步、远程命令、WebSocket/MQTT、Redis/BullMQ。

### 放弃方案

- 复用家长 JWT/Refresh 密钥：无法独立撤销设备、违反最小权限。
- 二维码携带永久凭证：泄露即长期风险。
- 明文/普通摘要保存配对码或 Refresh Token：违反最小泄露。
- 应用层先查后改消费配对码：并发下可签发多套凭证，必须条件更新。
- 用设备 ID 作为客户端输入身份：可伪造，设备身份必须来自验证后的 Token。
- 物理删除设备：破坏历史与审计，采用 revoked。
