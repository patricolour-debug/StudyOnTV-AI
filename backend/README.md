# StudyOnTV AI 后端

StudyOnTV AI 面向中国大陆家庭，提供「AI 出题 → 题库 → 学习任务 → 多终端答题 → 自动批改 → 学习报告」的闭环。本目录是其后端服务，采用 NestJS + TypeScript 的模块化单体架构，通过 REST + JSON 为微信小程序和 Android TV / 手机 / 平板提供 API。

> 当前阶段：AUTH-01/02、FAM-01、CHILD-01 与 DEV-01 Android 设备注册/配对/管理已实现。家庭成员邀请/角色管理、设备任务分发、题库、学习任务等仍未实现；未使用真实微信凭据或真实 Android 设备做联调。

## 技术栈

| 类别     | 选型                                  | 当前版本                                         |
| -------- | ------------------------------------- | ------------------------------------------------ |
| 运行时   | Node.js（LTS）                        | 24.21.0（推荐 24 LTS；`engines` 要求 ≥ 22.13.0） |
| 包管理   | npm                                   | 11.19.0（`engines` 要求 ≥ 10.9.0）               |
| 框架     | NestJS                                | 12.4.2                                           |
| 配置     | `@nestjs/config`                      | 12.1.1                                           |
| 数据库   | PostgreSQL                            | 17（本地 Docker `postgres:17-alpine`）           |
| ORM      | Prisma（`prisma-client` + pg 适配器） | 7.10.1                                           |
| 认证     | jose（HS256 JWT）                     | 6.2.17                                           |
| 校验     | class-validator / class-transformer   | 0.15.1 / 0.5.1                                   |
| 语言     | TypeScript                            | 6.0.3（严格模式）                                |
| 测试     | Vitest                                | 4.1.12                                           |
| 代码检查 | ESLint + typescript-eslint            | 10.14.0 / 8.72.2                                 |
| 格式化   | Prettier                              | 3.9.10                                           |
| API 风格 | REST + JSON，全局前缀 `/api/v1`       | —                                                |

计划接入但本阶段未安装：Redis、BullMQ、AI 模型适配层。版本以 `package.json` 和 `package-lock.json` 为准。

## 环境要求

- Node.js 24 LTS（本工程在 v24.21.0 上完成验证）。`package.json` 的 `engines` 要求 `node >= 22.13.0`。
- npm >= 10.9.0，随 Node.js 安装。
- 如使用 nvm，可执行 `nvm use`（`backend/.nvmrc` 已固定为 24）。

## 安装依赖

```bash
cd backend
npm install
```

## 环境变量与配置管理

1. 复制模板并按需填写本地值：

   ```bash
   cp .env.example .env
   ```

2. `.env` 已被 `.gitignore` 排除，**禁止提交真实密钥、数据库密码、微信凭据或 AI Key**。仓库中只保留变量名、说明和非敏感示例值 `.env.example`。

3. 启动时加载顺序（优先级从高到低）：

   | 优先级 | 来源                                             |
   | ------ | ------------------------------------------------ |
   | 1      | 进程环境变量（如 `PORT=4000 npm run start:dev`） |
   | 2      | `.env.local`                                     |
   | 3      | `.env`                                           |
   | 4      | 代码中的默认值                                   |

   因此进程环境变量始终覆盖 `.env` 中的同名值。

4. 启动时校验以下配置；缺失或非法会**直接启动失败**并输出明确错误：

   | 变量                   | 是否必需                            | 规则                                                      |
   | ---------------------- | ----------------------------------- | --------------------------------------------------------- |
   | `NODE_ENV`             | 是（无默认值）                      | `development` / `test` / `staging` / `production`         |
   | `PORT`                 | 否                                  | 1–65535 的整数，默认 `3000`                               |
   | `API_PREFIX`           | 否                                  | 路由前缀，默认 `api/v1`；不得有首尾 `/`、重复 `/`、空格等 |
   | `DATABASE_URL`         | staging / production 必需；本地可选 | `postgresql://` 或 `postgres://` 连接串                   |
   | `TEST_DATABASE_URL`    | 仅集成测试需要                      | 必须本地，数据库名以 `_test` 结尾                         |
   | `JWT_ACCESS_SECRET`    | staging / production 必需；本地可选 | ≥ 32 字符，认证章节详述                                   |
   | `REFRESH_TOKEN_PEPPER` | staging / production 必需；本地可选 | ≥ 32 字符，且必须不同于 `JWT_ACCESS_SECRET`               |

   示例错误（不包含任何密钥或配置值）：

   ```text
   EnvironmentValidationError: Invalid environment configuration:
     - NODE_ENV: NODE_ENV must be one of: development, test, staging, production
   ```

5. 以下变量为未启用模块预留，**允许为空，不会阻止当前服务启动**：`REDIS_HOST`、`REDIS_PORT`、`JWT_REFRESH_SECRET`（历史预留，当前 Refresh Token 方案不使用）、`AI_PROVIDER`、`AI_API_KEY`。认证与微信配置见下文「家长认证（AUTH-01 / AUTH-02）」。

6. `DATABASE_URL` 的缺失行为：

   - `staging` / `production`：启动校验失败，应用不会在缺少数据库配置时启动。
   - `development` / `test`：允许为空；应用仍可启动，但会明确记录警告，数据库功能禁用，`/health/ready` 返回 503。HTTP e2e 测试依赖这一行为，不需要本地数据库。

7. 业务代码不得直接读取 `process.env`。配置通过 `AppConfigService` 类型安全地注入：

   ```ts
   const port = this.config.port; // number
   const prefix = this.config.apiPrefix; // string
   const env = this.config.nodeEnv; // 'development' | 'test' | 'staging' | 'production'
   const databaseUrl = this.config.databaseUrl; // string | undefined
   ```

## 本地 PostgreSQL 开发环境

推荐使用 `infrastructure/docker-compose.yml` 启动本地 PostgreSQL 17：

```bash
# 在仓库根目录执行
docker compose -f infrastructure/docker-compose.yml up -d

# 查看容器状态 / 日志
docker compose -f infrastructure/docker-compose.yml ps
docker compose -f infrastructure/docker-compose.yml logs -f postgres

# 停止容器（保留数据卷）
docker compose -f infrastructure/docker-compose.yml down

# 停止并删除本地数据卷（会清空本地数据，谨慎）
docker compose -f infrastructure/docker-compose.yml down -v
```

Compose 配置说明：

- 镜像固定为 `postgres:17-alpine`，数据保存在命名卷 `studyontv-postgres-data`。
- 端口默认仅绑定 `127.0.0.1:5432`，不暴露公网。
- 首次初始化时会创建 `studyontv_dev` 和 `studyontv_test` 两个数据库（`infrastructure/postgres/init/`）。
- 默认用户名/密码为本地开发值，可通过环境变量或 `infrastructure/.env` 覆盖（见 `infrastructure/.env.example`）。**不要在 Compose 文件中写入任何生产凭据。**

在 `backend/.env` 中配置：

```dotenv
NODE_ENV=development
DATABASE_URL=postgresql://studyontv:studyontv_dev_password@127.0.0.1:5432/studyontv_dev
TEST_DATABASE_URL=postgresql://studyontv:studyontv_dev_password@127.0.0.1:5432/studyontv_test
```

如不使用 Docker，可安装 PostgreSQL 17+，手动创建 `studyontv_dev` 与 `studyontv_test`，并设置相同格式的连接串。数据库账号需要具备创建 shadow database 的权限（`CREATEDB`）才能执行 `prisma migrate dev`。

## 数据库访问与 ORM

- ORM 使用 Prisma 7（决策见 `docs/decisions.md` ADR-007），schema 位于 `prisma/schema.prisma`，迁移位于 `prisma/migrations/`。
- 应用只通过 `DatabaseService`（`src/common/database/database.service.ts`）访问数据库：

  ```ts
  constructor(private readonly database: DatabaseService) {}

  await this.database.prisma.$queryRaw`SELECT 1`;
  ```

- `DatabaseService` 持有唯一的 Prisma Client（`@prisma/adapter-pg` + `pg` Pool），应用启动时连接并验证，关闭时释放；业务模块**不得**自行 `new PrismaClient()`。
- 当前 `schema.prisma` 已包含身份/家庭/孩子/设备/认证相关模型；题库、任务、答题等表由后续 Issue 添加。业务代码不得绕过 `DatabaseService` 直接创建 Prisma Client。
- Prisma Client 生成到 `src/generated/prisma/`，该目录被 Git 忽略；`npm install` 之外的 `build` / `start` / `test` 脚本会自动执行 `prisma generate`。手动生成可执行 `npm run db:generate`。

## 数据库迁移

| 操作                             | 命令                                                |
| -------------------------------- | --------------------------------------------------- |
| 校验 schema                      | `npm run db:validate`                               |
| 生成 Prisma Client               | `npm run db:generate`                               |
| 创建并应用开发迁移               | `npm run db:migrate:dev -- --name <migration_name>` |
| 应用迁移（staging / production） | `npm run db:migrate:deploy`                         |
| 查询迁移状态                     | `npm run db:migrate:status`                         |
| 应用测试库迁移                   | `npm run db:test:setup`                             |

工作流：

1. 修改 `prisma/schema.prisma`。
2. 本地数据库已启动时，执行 `npm run db:migrate:dev -- --name add_something` 生成并应用迁移。
3. 将 `prisma/migrations/` 下的迁移文件提交到 Git，不要修改已应用的迁移。
4. 部署环境执行 `npm run db:migrate:deploy`，并使用 `npm run db:migrate:status` 验证。
5. 空数据库可以直接执行 `migrate deploy` 应用全部迁移（已用 baseline migration 验证）；重复执行不会重复应用。

staging / production **只允许**执行 `db:migrate:deploy`；不得执行 `migrate dev` 或 `db:reset`。

## 本地数据库重置（破坏性操作）

```bash
NODE_ENV=development npm run db:reset -- --confirm-local-reset
```

脚本 `scripts/db-reset.mjs` 在执行前会再次校验：

- `NODE_ENV` 必须严格等于 `development`；
- `DATABASE_URL` 必须指向 `localhost` / `127.0.0.1` / `::1`；
- 目标数据库名必须以 `_dev` 结尾；
- 必须显式传入 `--confirm-local-reset`。

任一条件不满足即拒绝执行。检测到 production/staging、非本地地址或非开发库时不会连接数据库，也不会输出连接串或密码。该脚本仅用于本地开发，**不得**在共享或生产环境使用。

## 数据库健康检查

| 端点                       | 作用                           | 成功 | 失败 |
| -------------------------- | ------------------------------ | ---- | ---- |
| `GET /api/v1/health`       | 综合健康：应用 + PostgreSQL    | 200  | 503  |
| `GET /api/v1/health/live`  | liveness：进程是否存活         | 200  | —    |
| `GET /api/v1/health/ready` | readiness：PostgreSQL 是否可用 | 200  | 503  |

- `/api/v1/health` 和 `/api/v1/health/ready` 都复用 `DatabaseService.checkHealth()`，执行只读 `SELECT 1`，不创建额外连接，不执行写操作。
- 数据库可用时返回 200（`status: "ok"`、`checks.database.status: "up"`）；数据库未配置或不可用时返回 503（`status: "error"`、`checks.database.status: "down"`）。
- 响应不包含连接串、数据库用户名/密码、主机地址、SQL、原始驱动异常或环境变量，并返回 `X-Request-Id` 与 `request_id`。
- 健康检查响应不套用业务统一响应结构（`SkipResponseWrap`）。不存在未版本化的 `/health` 路由，所有端点均位于 `/api/v1` 下。
- 失败会以 `request_id` 记录结构化日志；数据库恢复后 `/health` 与 `/health/ready` 会自动恢复为 200。

综合健康检查响应示例（数据库正常）：

```json
{
  "status": "ok",
  "check": "health",
  "checks": { "database": { "status": "up", "latency_ms": 0.84 } },
  "timestamp": "2026-11-11T07:14:37.251Z",
  "request_id": "51b57232-acd5-442a-83d7-580e5d399c8b"
}
```

数据库未配置或不可用：

```json
{
  "status": "error",
  "check": "health",
  "checks": { "database": { "status": "down" } },
  "timestamp": "2026-11-11T07:14:38.402Z",
  "request_id": "a811c289-199c-49dc-95b3-00aba3b71a4c"
}
```

`/api/v1/health/ready` 返回相同结构，仅 `check` 为 `"readiness"`；`/api/v1/health/live` 返回 `check: "liveness"` 与 `uptime_ms`，不依赖数据库。

## 家长认证（AUTH-01 / AUTH-02）

AUTH-01 已实现微信小程序登录服务端链路：服务端调用微信官方 `jscode2session` 验证临时 `code`，使用 AES-256-GCM 加密 OpenID/UnionID、HMAC-SHA256 生成查询摘要，按 OpenID 摘要查找或创建内部用户，最后调用 AUTH-02 的 `createParentSession()` 签发会话。微信登录本身不自行签发 JWT 或生成 Refresh Token。

AUTH-02 提供统一会话签发基础设施，禁止微信登录自行签发 Token。实现范围包括：

- 短期 JWT Access Token（HS256，默认 600 秒）。
- 高熵不透明 Refresh Token（32 字节随机值，Base64URL；数据库只存 HMAC-SHA256 摘要）。
- Refresh Token 原子轮换、并发控制、重放检测与会话撤销。
- `POST /api/v1/auth/refresh`、`POST /api/v1/auth/logout`。
- 家长 Access Token Guard：验证签名、算法、issuer、audience、过期时间、`typ`，并检查 Session/User 状态。
- 三张认证表：`auth_sessions`、`refresh_tokens`、`auth_security_events`。

### 认证配置

| 变量                            | 默认               | 说明                                                                           |
| ------------------------------- | ------------------ | ------------------------------------------------------------------------------ |
| `JWT_ACCESS_SECRET`             | 无                 | Access Token HS256 密钥；staging/production 必需，至少 32 字节，与 Pepper 不同 |
| `REFRESH_TOKEN_PEPPER`          | 无                 | Refresh Token HMAC 密钥；staging/production 必需，至少 32 字节                 |
| `AUTH_ACCESS_TOKEN_TTL_SECONDS` | `600`              | Access Token 有效期（60–86400 秒）                                             |
| `AUTH_REFRESH_TOKEN_TTL_DAYS`   | `30`               | Refresh Token 有效期（1–90 天）                                                |
| `AUTH_SESSION_TTL_DAYS`         | `30`               | Session 绝对有效期（1–365 天），刷新不会延长                                   |
| `AUTH_JWT_ISSUER`               | `studyontv-ai`     | JWT issuer                                                                     |
| `AUTH_JWT_AUDIENCE`             | `studyontv-parent` | 家长端 JWT audience                                                            |

- staging/production 缺少有效密钥时启动失败；development/test 允许缺失，但认证操作会失败关闭（不使用默认密钥）。本地可用以下命令生成 32 字节随机值：

  ```bash
  node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
  ```

- 测试使用 `test/setup-*.ts` 中的专用测试密钥；不要在生产配置或 `.env.example` 中填写真实密钥。
- `JWT_REFRESH_SECRET` 为历史预留变量，当前实现不使用。

### 微信登录（AUTH-01）

```text
小程序 wx.login() → code
  → POST /api/v1/auth/wechat-login
  → WeChatAuthProvider（服务端 GET api.weixin.qq.com/sns/jscode2session）
  → OpenID / 可选 UnionID
  → AES-256-GCM 加密 + HMAC-SHA256 摘要
  → 按 wechat_openid_hash 查找用户 / 创建用户（P2002 并发复用）
  → AuthSessionService.createParentSession()
  → 返回内部 user.id + Access/Refresh Token
```

### 微信配置

| 变量                          | 默认   | 说明                                                               |
| ----------------------------- | ------ | ------------------------------------------------------------------ |
| `WECHAT_APP_ID`               | 无     | 小程序 AppID；staging/production 必需                              |
| `WECHAT_APP_SECRET`           | 无     | 小程序 AppSecret；仅服务端使用，staging/production 必需            |
| `WECHAT_ID_ENCRYPTION_KEY`    | 无     | Base64URL 编码的 32 字节 AES-256-GCM 密钥；staging/production 必需 |
| `WECHAT_ID_ENCRYPTION_KEY_ID` | 无     | 密文格式中的密钥版本标识；staging/production 必需                  |
| `WECHAT_ID_HASH_PEPPER`       | 无     | Base64URL 编码的 32 字节 HMAC 密钥；staging/production 必需        |
| `WECHAT_API_TIMEOUT_MS`       | `5000` | `jscode2session` 超时（1000–15000 毫秒）                           |

- 加密密钥与 HMAC 密钥必须解码后恰好为 32 字节，且二者不同，也不得等于 `JWT_ACCESS_SECRET` / `REFRESH_TOKEN_PEPPER`。
- staging/production 缺少完整微信配置时启动失败；development/test 允许缺失，但实际登录失败关闭并返回受控 503。
- 本地生成密钥：

  ```bash
  node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"
  ```

- AppID/AppSecret 由部署环境注入，不得写入仓库或 `.env.example` 真实值。
- 测试使用 `test/support/auth-test-config.ts` 中明确标记的 test-only 密钥，不调用真实微信接口（Provider 使用 Mock）；**尚未完成真实微信联调**。

### 接口

#### 微信登录

```http
POST /api/v1/auth/wechat-login
Content-Type: application/json

{ "code": "wechat-temporary-code" }
```

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "user": { "id": "internal-uuid" },
    "access_token": "access-token",
    "token_type": "Bearer",
    "expires_in": 600,
    "refresh_token": "opaque-refresh-token",
    "session_expires_at": "2026-12-17T08:00:00.000Z"
  },
  "request_id": "req_xxx"
}
```

响应不包含 OpenID、UnionID、session_key、AppSecret、微信原始响应、客户端 code、身份密文或 HMAC 摘要。错误映射：参数错误 `40000`、无效/重复 code `40100`、微信限流 `42900`、超时/上游不可用/配置缺失 `50000`（HTTP 503）、用户停用按 AUTH-02 返回 `40300`。

#### 刷新

```http
POST /api/v1/auth/refresh
Content-Type: application/json

{ "refresh_token": "opaque-refresh-token" }
```

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "access_token": "new-access-token",
    "token_type": "Bearer",
    "expires_in": 600,
    "refresh_token": "new-opaque-refresh-token",
    "session_expires_at": "2026-12-17T08:00:00.000Z"
  },
  "request_id": "req_xxx"
}
```

登出：

```http
POST /api/v1/auth/logout
Content-Type: application/json

{ "refresh_token": "opaque-refresh-token" }
```

```json
{
  "code": 0,
  "message": "success",
  "data": { "logged_out": true },
  "request_id": "req_xxx"
}
```

受保护接口使用 `Authorization: Bearer <access_token>`。Access Token 缺失、伪造、过期、issuer/audience/typ 错误、Session 已撤销、用户停用，以及 Refresh Token 无效/过期/重放，均返回统一的 `40100`；参数错误返回 `40000`；认证配置或安全审计写入失败返回通用 `50000`。

### 安全行为

- Refresh Token 只保存摘要；原文只在创建会话或刷新成功时返回一次，不写入数据库、日志、审计事件或 URL。
- 每次成功刷新轮换 Refresh Token；旧 Token 标记为 `rotated` 保留用于重放检测。
- 已轮换 Token 再次使用会撤销整个 Session 及剩余 active Refresh Token，并写入 `refresh_token_replay_detected` 审计事件。
- 登出撤销 Session 与全部 active Refresh Token；即使 Access Token 未过期，也会因 Session 检查被 Guard 拒绝。
- 并发刷新同一 Token 时最多一个请求成功；真实 PostgreSQL 集成测试覆盖该竞态。
- 安全审计写入失败不会回滚已提交的撤销，但会使请求以通用 500 失败关闭，并记录受控服务端错误。
- 日志不记录 Access Token、Refresh Token、摘要、Secret 或 Pepper；当前未接入 Redis 限流，后续应针对 refresh/logout 增加限流。
- 微信登录日志只记录 `request_id`、Provider 成功/失败类别、用户新建/复用状态和内部 `user_id`；不记录 code、OpenID、UnionID、session_key、完整微信 URL 或上游响应。
- OpenID/UnionID 使用 AES-256-GCM 加密，格式为 `v1.<key_id>.<nonce>.<ciphertext>.<tag>`；查询摘要使用 HMAC-SHA256，OpenID 摘要包含 AppID 作用域。数据库不保存明文身份或 session_key。
- 同一 OpenID 并发首次登录由 `users.wechat_openid_hash` 唯一约束保护；捕获 Prisma `P2002` 后重新查询已有用户，不返回 500、不创建重复用户。

## 家庭基础（FAM-01）

所有家庭接口要求家长 Access Token：`Authorization: Bearer <access_token>`。身份只来自认证上下文，客户端不得提交 user_id/role/status 等身份字段。

已实现：

- `POST /api/v1/families`：创建家庭；创建者自动成为 owner；Family 与 owner membership 在同一 Prisma 事务中完成。
- `GET /api/v1/families/current`：返回当前用户所有有效家庭；可选 `?family_id=<uuid>` 在本次请求选择家庭。
- `FamilyAccessService`：统一校验 user active + family member active + family active + 所需权限。
- `FamilyAccessGuard`：与 `ParentAuthGuard` 组合使用，支持路径 `:familyId` / 查询 `family_id`，冲突或非法 UUID 返回 400；路由必须声明有效的 `@RequireFamilyPermission()`，缺失/非法声明一律 403。`@FamilyAccessOptional()` 只允许省略 family_id，不绕过权限声明。
- 集中权限矩阵（`family-permissions.ts`）。

权限：

| 权限                     | owner | parent | viewer |
| ------------------------ | ----- | ------ | ------ |
| `family:read`            | ✅    | ✅     | ✅     |
| `family:manage_content`  | ✅    | ✅     | ❌     |
| `family:manage_members`  | ✅    | ❌     | ❌     |
| `family:manage_settings` | ✅    | ❌     | ❌     |

本阶段只开放创建和读取；成员邀请/移除/角色修改、家庭设置/归档恢复未实现。

### 本地调用示例

```bash
# 创建家庭
curl -X POST http://localhost:3000/api/v1/families \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"name":"我的家庭"}'

# 查询当前用户的有效家庭
curl http://localhost:3000/api/v1/families/current \
  -H "Authorization: Bearer $ACCESS_TOKEN"

# 本次请求选择某个家庭
curl "http://localhost:3000/api/v1/families/current?family_id=$FAMILY_ID" \
  -H "Authorization: Bearer $ACCESS_TOKEN"
```

`current` 选择规则：

- 不传 family_id：0 个家庭返回空数组/null；1 个自动 selected；多个 selected=null。
- 传 family_id：返回全部有效家庭，selected_family 为经过服务端授权的目标家庭。
- 当前家庭不持久化，不新增 `current_family_id`；后续每个请求都重新校验成员关系。
- 非成员、家庭不存在、成员 removed、家庭 archived 统一 404，不泄露家庭是否存在；成员无权限返回 403。

## 孩子档案（CHILD-01）

所有孩子接口要求家长 Access Token，并通过查询参数指定家庭：`?family_id=<uuid>`。`family_id` 仅是本次请求的家庭选择，真正授权由 `FamilyAccessGuard` 完成。

已实现：

- `POST /api/v1/children?family_id=<uuid>`：创建孩子，权限 `family:manage_content`。
- `GET /api/v1/children?family_id=<uuid>`：列表，权限 `family:read`；默认只返回 active，支持 `include_inactive=true`。
- `GET /api/v1/children/:id?family_id=<uuid>`：详情，权限 `family:read`；可读取 inactive。
- `PATCH /api/v1/children/:id?family_id=<uuid>`：更新昵称/年级/状态，权限 `family:manage_content`。
- 不提供 DELETE；停用使用 `status=inactive`，记录保留。

字段仅包含：`nickname`（去空白后 1–50 字符）、`grade`（稳定年级枚举）、`status`（active/inactive）；不收集生日、性别、身份证号、学校、地址等儿童敏感信息。

```bash
# 创建
curl -X POST "http://localhost:3000/api/v1/children?family_id=$FAMILY_ID" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"nickname":"小明","grade":"primary_3"}'

# 列表
curl "http://localhost:3000/api/v1/children?family_id=$FAMILY_ID" \
  -H "Authorization: Bearer $ACCESS_TOKEN"

# 查看停用档案
curl "http://localhost:3000/api/v1/children?family_id=$FAMILY_ID&include_inactive=true" \
  -H "Authorization: Bearer $ACCESS_TOKEN"

# 更新/停用
curl -X PATCH "http://localhost:3000/api/v1/children/$CHILD_ID?family_id=$FAMILY_ID" \
  -H "Authorization: Bearer $ACCESS_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"grade":"primary_4","status":"inactive"}'
```

安全边界：

- 所有 Child 查询同时限定 `child.id` + `child.familyId`；跨家庭统一 404。
- 请求体不接受 family_id/userId/role 等身份字段；创建者身份来自认证上下文，家庭来自 Guard 验证的 `request.familyContext`。
- viewer 只能读取，parent/owner 可创建/更新。
- 同一用户属于家庭 A/B 时，用 A 的 family_id 访问 B 的 child_id 返回 404，不能读取或修改 B 数据。

## Android 设备（DEV-01）

设备身份与家长身份完全分离。家长使用现有 Access Token；设备使用独立的 Device Access Token / Refresh Token。

### 配置

| 变量                                        | 默认                                | 说明                                                                                |
| ------------------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------- |
| `DEVICE_ACCESS_TOKEN_SECRET`                | 无                                  | Device JWT HS256 密钥；staging/production 必需，≥32 字符                            |
| `DEVICE_REFRESH_TOKEN_PEPPER`               | 无                                  | Device Refresh Token HMAC 密钥；staging/production 必需，≥32 字符，且独立于家长密钥 |
| `DEVICE_ACCESS_TOKEN_TTL_SECONDS`           | `600`                               | Device Access Token 有效期（60–3600 秒）                                            |
| `DEVICE_REFRESH_TOKEN_TTL_DAYS`             | `30`                                | Device Refresh Token 有效期（1–90 天）                                              |
| `DEVICE_PAIRING_TTL_MINUTES`                | `5`                                 | 配对码有效期（1–15 分钟）                                                           |
| `DEVICE_ONLINE_THRESHOLD_SECONDS`           | `180`                               | lastSeenAt 在线判定阈值                                                             |
| `DEVICE_PAIRING_MAX_ATTEMPTS`               | `10`                                | 配对签名失败上限（3–20）                                                            |
| `DEVICE_JWT_ISSUER` / `DEVICE_JWT_AUDIENCE` | `studyontv-ai` / `studyontv-device` | Device JWT issuer/audience                                                          |

- 设备密钥必须彼此不同，也不得复用家长 `JWT_ACCESS_SECRET` / `REFRESH_TOKEN_PEPPER`。
- development/test 缺失时设备操作失败关闭；staging/production 启动校验。

### API

| 方法 | 路径                                         | 鉴权                                       |
| ---- | -------------------------------------------- | ------------------------------------------ |
| POST | `/api/v1/devices/pairing/init`               | 无（设备初始化）                           |
| POST | `/api/v1/devices/pairing/confirm?family_id=` | 家长 Access Token，`family:manage_content` |
| POST | `/api/v1/devices/pairing/exchange`           | 无（设备 P-256 签名）                      |
| GET  | `/api/v1/devices?family_id=`                 | 家长，`family:read`                        |
| POST | `/api/v1/devices/me/heartbeat`               | Device Access Token                        |
| POST | `/api/v1/devices/me/refresh`                 | Device Refresh Token                       |
| POST | `/api/v1/devices/:id/revoke?family_id=`      | 家长，`family:manage_content`              |

配对码 256-bit CSPRNG，数据库只存 SHA-256；默认 5 分钟、一次性消费。设备交换必须用 P-256 私钥对 `device_id + pairing_id + challenge + expires_at` 的 canonical 文本签名。配对初始化和未认证的设备交换按 IP 限流，心跳按设备限流；限流桶有容量上限并定期清理过期项。设备列表不返回公钥/Token/摘要；解绑后旧 Access/Refresh 立即失效；不提供物理删除。

### 测试

- `test/device-auth.e2e-spec.ts`：无数据库 DeviceAuth 边界。
- `test/db/devices.db-spec.ts`：真实 PostgreSQL + HTTP 配对、签名、并发、凭证轮换/重放、心跳、解绑、跨家庭。
- 设备/配对 HTTP 测试需要真实数据库，由 `npm run test:db` 执行。

## 开发环境启动

```bash
cp .env.example .env   # 首次运行
npm run start:dev
```

配置 `DATABASE_URL` 后，启动时会建立连接并执行只读探测；连接失败会终止启动并返回通用错误（不包含连接串）。未配置 `DATABASE_URL` 时会记录警告，应用仍可启动但 readiness 返回 503。

启动日志为结构化 JSON（一行一条），例如：

```json
{"timestamp":"2026-11-11T06:42:10.723Z","level":"info","context":"Bootstrap","message":"StudyOnTV AI backend is running at http://localhost:3000/api/v1"}
{"timestamp":"2026-11-11T06:42:10.723Z","level":"info","context":"Bootstrap","message":"NODE_ENV=development"}
```

当前注册健康检查、家长认证、家庭/孩子/设备 Controller；成员管理、设备任务分发等未实现路径仍返回统一格式的 404。

其他启动方式：

```bash
npm run start        # 非 watch 模式启动
npm run start:debug  # 调试模式（--debug --watch）
```

## 全局请求校验

应用注册了全局 `ValidationPipe`（`src/common/validation/app-validation.pipe.ts`）：

- `whitelist: true`：剥离 DTO 未声明的字段。
- `forbidNonWhitelisted: true`：请求包含未声明字段时直接返回 400，不允许静默进入业务逻辑。
- `transform: true`，但 `enableImplicitConversion: false`：只有显式 `@Type()` / `@Transform()` 才做类型转换。
- 校验失败统一返回 `40000`，`details` 为字段级错误：

  ```json
  {
    "code": 40000,
    "message": "请求参数错误",
    "details": [{ "field": "age", "message": "age must not be less than 3" }],
    "request_id": "6f1c2f1e-3f7a-4c0b-9d0e-2b4a5c6d7e8f"
  }
  ```

## 统一成功响应

所有成功响应由全局 Interceptor 包装为：

```json
{
  "code": 0,
  "message": "success",
  "data": { "status": "ok" },
  "request_id": "6f1c2f1e-3f7a-4c0b-9d0e-2b4a5c6d7e8f"
}
```

约定：

- 已是统一结构的响应不会重复包装，但 `request_id` 会绑定到当前请求。
- 使用 `@SkipResponseWrap()` 可跳过包装，预留给未来的文件下载 / 流式响应；本阶段未实现此类接口。
- 响应 Header `X-Request-Id` 与 `request_id` 一致。

## 统一错误响应与错误码

错误由全局异常过滤器统一处理：

```json
{
  "code": 40300,
  "message": "无权限",
  "details": [],
  "request_id": "6f1c2f1e-3f7a-4c0b-9d0e-2b4a5c6d7e8f"
}
```

| code  | 含义           | 典型 HTTP 状态 |
| ----- | -------------- | -------------- |
| 0     | 成功           | 2xx            |
| 40000 | 请求参数错误   | 400            |
| 40100 | 未认证         | 401            |
| 40300 | 无权限         | 403            |
| 40400 | 资源不存在     | 404            |
| 40900 | 资源冲突       | 409            |
| 42200 | 业务校验失败   | 422            |
| 42900 | 请求过于频繁   | 429            |
| 50000 | 服务器内部错误 | 5xx            |

- 4xx 保留异常提供的安全消息；5xx 与未处理异常统一返回 `50000 / 服务器内部错误`。
- 响应中不会包含堆栈、SQL、数据库连接信息、内部文件路径、API Key 或环境变量中的密钥。
- 业务异常可继承 `AppException` 并携带可公开展示的 `details`。

## request_id

- 客户端可传入 `X-Request-Id`；仅接受 8–128 位、由 `A-Z a-z 0-9 . _ : -` 组成的值。
- 不合法、过长或包含空白/控制字符的值会被忽略，由服务端生成 UUID。
- 服务端在响应 Header `X-Request-Id` 中返回最终值，并写入成功/错误响应体。
- 同一请求的访问日志、异常日志通过 `AsyncLocalStorage` 自动关联同一个 `request_id`。

## 日志与脱敏

日志采用 JSON Lines（一行一个 JSON 对象），由 `JsonLogger` 输出。基础字段：

| 字段                                                            | 说明                                                  |
| --------------------------------------------------------------- | ----------------------------------------------------- |
| `timestamp`                                                     | ISO 8601 时间                                         |
| `level`                                                         | `debug` / `info` / `warn` / `error` / `verbose`       |
| `context`                                                       | 日志来源（如 `HTTP`、`ExceptionFilter`、`Bootstrap`） |
| `request_id`                                                    | 当前请求标识（请求上下文内自动注入）                  |
| `message`                                                       | 日志内容                                              |
| `method` / `path` / `status_code` / `duration_ms` / `client_ip` | 请求完成日志字段                                      |

脱敏约定：

- 不记录完整请求体、响应体、请求头或查询字符串；访问日志的 `path` 不含 `?query`。
- 敏感键名（`Authorization`、`Cookie`、`password`、`*token*`、`*secret*`、`apiKey`、`code`、`wx_code`、`DATABASE_URL`、设备凭证等）统一替换为 `***`。
- 字符串中的 `Bearer` Token、JWT、`sk-*` API Key、数据库连接串凭据、`password=...` 等模式会被掩码。
- 换行等控制字符会被移除，防止日志注入。
- 内部错误堆栈仅在服务端 5xx 日志中保留，且经过同一套脱敏；不会返回给客户端。

## 构建与生产运行

```bash
npm run build        # 编译到 dist/
npm run start:prod   # node dist/main.js
```

构建产物为 ESM（`package.json` 中 `"type": "module"`），入口文件为 `dist/main.js`。生产环境必须显式设置 `NODE_ENV=production`。

## 测试

```bash
npm test             # 单元测试（不需要数据库）
npm run test:watch   # watch 模式
npm run test:cov     # 覆盖率（coverage/）
npm run test:e2e     # HTTP e2e 测试（不需要数据库）
npm run test:db      # PostgreSQL 集成测试（需要本地真实数据库）
```

数据库集成测试：

- 需要本机运行 PostgreSQL 17（Docker Compose 或本地实例），并设置 `TEST_DATABASE_URL`。
- `npm run test:db` 会先通过 `scripts/db-test-setup.mjs` 校验目标并执行 `prisma migrate deploy`，再运行 `test/db/**/*.db-spec.ts`。数据库账号还需要 `CREATEDB` 权限，用于 `migrate dev` 的 shadow database 以及全新库迁移测试。
- 目标必须为 localhost/loopback 且数据库名以 `_test` 结尾；`production` / `staging` 直接拒绝。测试只使用 `TEST_DATABASE_URL`，不会使用 `DATABASE_URL`。
- 覆盖：真实连接、全部 migration、全新空库迁移、三张核心表、UUID/枚举/索引/外键、唯一约束、外键与删除策略、最小读写、liveness/readiness、连接失败健康检查、应用关闭释放连接、测试数据清理。

覆盖范围：

- 配置：默认值、合法 PORT、非法 PORT / API_PREFIX / NODE_ENV、缺失必需配置、预留凭据为空不阻塞启动、`.env` 加载与优先级、`DATABASE_URL` 格式与 production/staging 条件必填。
- 校验：合法 DTO、缺少字段、类型错误、长度/范围、枚举、数组、嵌套对象、未声明字段。
- 响应：统一成功结构、空数据、已封装响应不重复包装、`@SkipResponseWrap`、`X-Request-Id`。
- 异常：400/401/403/404/409/422/429/500 映射、未知路由、未处理异常、无堆栈/密钥泄漏。
- request_id：透传、非法值替换、响应 Header 与日志关联。
- 日志：结构化字段、查询串/请求头/请求体不落盘、异常脱敏、日志注入防护。
- 数据库：`DatabaseService` 生命周期、连接失败、健康检查、重置/测试脚本安全校验；真实 PostgreSQL 集成测试见 `test:db`。
- 认证：JWT 签发/验签、签名/过期/issuer/audience/typ 失败、Refresh Token 随机与 HMAC/Pepper、并发轮换、重放撤销、登出、过期/停用拒绝、审计失败边界、Guard 与凭证不落日志。
- 微信登录：Provider 成功/超时/网络/限流/无效 code/异常 JSON、AES-256-GCM 加解密与篡改检测、HMAC 作用域、用户复用/创建/UnionID 补全/停用拒绝/并发 P2002、HTTP 登录接口与真实 PostgreSQL 集成。
- 家庭：创建事务与 owner membership、家庭/成员权限矩阵、当前家庭 0/1/多家庭选择、FamilyAccessGuard 路径/查询与冲突、跨用户 404、非法 UUID、removed/archived/disabled 拒绝、唯一约束、事务失败回滚、HTTP 响应和 Request ID。
- 孩子：创建/列表/详情/更新、active 默认过滤与 include_inactive、inactive 恢复、跨家庭 IDOR（含同一用户 A/B 家庭）、viewer 只读、昵称/年级校验、child.id + familyId 查询条件、事务外数据保留。
- 设备：配对码哈希/过期/一次性、P-256 签名、并发交换、交换 IP 限流、限流器容量/过期清理、凭证轮换/重放、心跳、在线状态、解绑、跨家庭设备隔离、家长/设备 Token 隔离。

家庭、孩子和设备接口的 HTTP E2E 需要真实家长/设备 Session 或 PostgreSQL，因此与数据库集成测试一起在 `test/db/{families,children,devices}.db-spec.ts` 中执行（`npm run test:db`）；无数据库的 `test:e2e` 保持认证/设备认证边界覆盖。测试专用 Controller / DTO 仅位于 `test/support/`，不会注册到生产应用。测试不依赖 Redis、微信真实凭据或 AI Key。

## 代码检查与格式化

```bash
npm run lint         # ESLint 检查 src/ 与 test/
npm run lint:fix     # 自动修复可修复问题
npm run format       # Prettier 格式化
npm run format:check # 只检查格式
```

## GitHub Actions CI

工作流文件：[`.github/workflows/backend-ci.yml`](../.github/workflows/backend-ci.yml)

触发方式：

- Pull Request 目标分支为 `main`；
- Push 到 `main`；
- 手动 `workflow_dispatch`。

CI 使用 `ubuntu-latest`、Node.js 24、npm 依赖缓存（`backend/package-lock.json`），并启动一次性 PostgreSQL 17 service container：

- 数据库名：`studyontv_ci_test`（以 `_test` 结尾）；
- 通过 `127.0.0.1:5432` 连接，满足现有测试数据库的 localhost/loopback 安全检查；
- `DATABASE_URL` / `TEST_DATABASE_URL` 仅为本次 job 的临时地址；
- 不使用任何生产数据库、生产密钥、微信或 AI 凭据；不打印连接串。

CI 依次执行：

1. `npm ci`
2. `npm run db:validate`
3. `npm run lint`
4. `npm test`
5. `npm run test:e2e`
6. `npm run test:db`
7. `npm run format:check`
8. `npm run build`

任一步失败都会使 job 失败；工作流仅申请 `contents: read` 权限，不执行部署、发布或镜像推送。

本地等效检查（数据库集成测试需要本地 PostgreSQL，见“本地 PostgreSQL 开发环境”）：

```bash
cd backend
npm ci
npm run db:validate
npm run lint
npm test
npm run test:e2e
TEST_DATABASE_URL=postgresql://studyontv:studyontv_dev_password@127.0.0.1:5432/studyontv_test npm run test:db
npm run format:check
npm run build
```

## 目录结构

```text
backend/
├── src/
│   ├── main.ts                     # 入口：创建应用、加载配置、监听端口
│   ├── app.module.ts               # 根模块：注册全局管道/拦截器/过滤器
│   ├── app.setup.ts                # 共享 HTTP 配置（前缀、日志、请求中间件）
│   ├── common/
│   │   ├── config/                 # 配置模块、校验、类型安全访问
│   │   ├── database/               # DatabaseService、DatabaseModule、健康检查
│   │   ├── errors/                 # 错误码、AppException、全局异常过滤器
│   │   ├── http/                   # 统一响应结构、响应拦截器
│   │   ├── logging/                # JSON Logger、request_id、访问日志、脱敏
│   │   ├── validation/             # 全局 ValidationPipe
│   │   ├── auth/ database/ idempotency/ pagination/   # 后续阶段占位
│   ├── generated/prisma/           # Prisma Client（生成物，Git 忽略）
│   ├── modules/                    # 业务模块
│   │   ├── auth/                   # AUTH-01/02：微信登录、会话、Token、Guard
│   │   ├── families/              # FAM-01：家庭创建、当前家庭、访问授权
│   │   ├── children/              # CHILD-01：孩子档案 CRUD
│   │   ├── devices/               # DEV-01：设备、凭证、心跳、解绑
│   │   ├── device-pairing/        # DEV-01：配对初始化/确认/交换
│   │   ├── users/ devices/ device-pairing/
│   │   ├── question-banks/ questions/ ai/ learning-tasks/ answers/
│   │   └── reports/ notifications/ audit/
│   └── workers/                    # 异步任务占位
│       ├── ai-generation/
│       └── report-generation/
├── prisma/
│   ├── schema.prisma               # 身份/家庭 + 认证会话 + 孩子档案
│   └── migrations/                 # 版本化迁移（baseline + DB-01 + AUTH-02 + CHILD-01 + DEV-01；AUTH-01 无新迁移）
├── scripts/
│   ├── db-reset.mjs                # 本地开发重置（内部安全校验）
│   ├── db-test-setup.mjs           # 测试库迁移（内部安全校验）
│   └── lib/database-safety.mjs
├── test/                           # e2e / 数据库集成测试与测试专用 Controller/DTO
│   └── db/                         # 真实 PostgreSQL 集成测试
├── .env.example
├── .gitignore / .prettierignore / .nvmrc / .gitattributes
├── eslint.config.mjs
├── nest-cli.json
├── package.json / package-lock.json
├── tsconfig.json / tsconfig.build.json
├── vitest.config.ts / vitest.config.e2e.ts
└── README.md
```

`modules/auth`、`modules/families`、`modules/children`、`modules/devices`、`modules/device-pairing` 已包含对应实现；其他业务模块目录中的 `.gitkeep` 仅用于保留空目录，不代表模块已实现。

## 当前阶段与未实现功能

AUTH-01/02、FAM-01、CHILD-01 与 DEV-01（设备注册/配对/凭证/心跳/解绑）已完成。**尚未使用真实微信 AppID/AppSecret 或真实 Android 设备进行联调**，测试使用 Mock/临时密钥。以下功能**明确未实现**：

- 家庭成员邀请/加入/移除/角色修改、家庭转让、家庭归档/恢复 API。
- 设备任务分发、题目同步、远程命令、WebSocket/MQTT、设备管理后台。
- 孩子档案的物理删除、生日/性别/学校/地址等扩展资料。
- 其他业务数据模型与业务表（题库、任务、答题、报告等）。
- Redis、BullMQ、refresh/logout/wechat-login 应用层限流。
- AI 出题、结构化校验、题库与题目管理。
- 学习任务、答题、自动批改、报告与通知。
- 微信小程序、Android 客户端、管理后台与会员支付。
- 统一响应的 OpenAPI 文档、限流、幂等、分页等后续能力。

产品与技术约束请阅读仓库根目录文档：

- [产品需求文档 PRD v1.0](../docs/PRD-v1.0.md)
- [技术架构设计文档](../docs/architecture.md)
- [数据库设计](../docs/database-design.md)
- [API 规范](../docs/api-specification.md)
- [开发计划](../docs/development-plan.md)
- [决策记录](../docs/decisions.md)
- [安全测试矩阵](../docs/security-test-matrix.md)

## 安全约定

- 仓库只提交 `.env.example`，不提交 `.env`、真实密钥、数据库账号密码或用户隐私数据。
- `DATABASE_URL` 只从环境变量读取；日志和错误响应不回显连接串或密码。
- 迁移与重置脚本在连接前校验环境、主机和数据库名；生产环境禁止 reset/dev 命令。
- 日志中不得输出 access token、refresh token、微信登录 code、OpenID、UnionID、session_key、AppSecret、身份密文/HMAC 摘要、JWT Secret、Pepper、配对码、模型 API Key 等敏感内容；统一通过脱敏函数处理，并在业务层主动控制日志字段。
- 家庭业务数据必须由服务端做归属与权限校验，不能依赖客户端隐藏。
- 5xx 响应和未知异常只返回通用错误，不暴露内部实现细节。
