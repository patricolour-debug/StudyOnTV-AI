# StudyOnTV AI 技术架构设计文档 V1.0

- 文档状态：V1.0 技术基线（可用于 MVP 开发拆分）
- 对应产品：StudyOnTV AI
- 对应需求：PRD v1.0
- 首期市场：中国大陆
- 客户端：微信小程序、Android TV、Android 手机/平板
- 后端：NestJS + TypeScript 模块化单体
- 数据库：PostgreSQL；Redis + BullMQ
- 文档原则：本文件定义建议架构与必须遵守的约束。云厂商、模型供应商、具体部署规格和合规结论仍需在实施前确认。

---

## 1. 架构目标与边界

### 1.1 目标

1. 建立“家长管理—AI 出题—题库—任务发布—多终端答题—批改—报告”的端到端闭环。
2. 支持一个家庭管理多个孩子、绑定多台 Android 设备。
3. 在网络不稳定时，学习端仍可完成已下载任务，并在恢复网络后可靠补传答题记录。
4. 对家庭、学生、设备和任务实施服务端资源级授权。
5. AI 模型供应商可替换，密钥不进入小程序或 Android 客户端。
6. MVP 保持架构简单、易部署、易调试，避免过早微服务化。

### 1.2 MVP 范围

- 微信小程序：微信登录、家庭/孩子管理、设备配对、AI 出题、题库管理、学习任务、报告。
- Android：设备配对、任务拉取、答题、离线缓存、答题同步。
- 后端：身份、家庭、孩子、设备、AI 生成、题库、任务、答题、报告、通知和审计。
- 管理后台：仅预留目录；MVP 通过受限运维方式管理必要配置，不开发完整 admin-web。

### 1.3 非目标

首期不建设微服务集群、复杂事件总线、独立数据仓库、实时音视频、社交系统、学校组织体系、跨平台 TV 客户端或会员支付系统。

---

## 2. 总体架构

### 2.1 逻辑架构图

```mermaid
flowchart TB
  subgraph Clients[客户端]
    MP[微信小程序]
    TV[Android TV]
    MOB[Android 手机/平板]
  end

  subgraph Backend[服务端：NestJS 模块化单体]
    API[REST API / Auth / RBAC]
    FAM[家庭与学生模块]
    DEV[设备与配对模块]
    Q[题库与题目模块]
    TASK[学习任务模块]
    ANS[答题与批改模块]
    AI[AI 生成编排模块]
    REP[报告模块]
    NOTI[通知与设备消息模块]
  end

  subgraph Infra[基础设施]
    PG[(PostgreSQL)]
    REDIS[(Redis)]
    QUEUE[BullMQ Workers]
    OBJ[(对象存储)]
    MODEL[模型供应商 API]
    OBS[日志/指标/告警]
  end

  MP -->|HTTPS| API
  TV -->|HTTPS| API
  MOB -->|HTTPS| API
  API --> FAM
  API --> DEV
  API --> Q
  API --> TASK
  API --> ANS
  API --> AI
  API --> REP
  DEV --> NOTI
  AI --> QUEUE
  QUEUE --> MODEL
  FAM --> PG
  DEV --> PG
  Q --> PG
  TASK --> PG
  ANS --> PG
  AI --> PG
  REP --> PG
  API --> REDIS
  NOTI --> REDIS
  API --> OBJ
  API --> OBS
  QUEUE --> OBS
```

### 2.2 关键架构决定

| 领域 | V1.0 决策 | 原因 |
|---|---|---|
| 服务形态 | 模块化单体 | 降低 MVP 部署、联调和事务复杂度 |
| API | REST/JSON，前缀 `/api/v1` | 小程序与 Android 均易接入 |
| 数据库 | PostgreSQL | 事务、关系约束、JSONB 快照均适用 |
| 缓存/队列 | Redis + BullMQ | 处理 AI 生成、报告等异步工作 |
| 实时通知 | MVP 先采用短轮询/前台刷新；必要时 WebSocket | 避免先引入长连接运维复杂度 |
| 文件 | 对象存储 | 存放题目附件等非结构化资源 |
| Android 本地数据 | Room/SQLite | 可靠离线任务与答题队列 |
| AI | 服务端模型适配层 | 避免绑定供应商及泄露密钥 |

### 2.3 模块依赖原则

- Controller 只负责协议适配、参数校验和调用应用服务，不直接拼复杂 SQL。
- 模块之间通过应用服务接口或领域事件协作，不跨模块直接修改对方数据表。
- 数据库事务由应用服务边界管理。
- 公共模块只放通用能力（认证上下文、异常、日志、分页、幂等、配置），不堆放业务逻辑。
- MVP 不引入 Kafka 等独立消息中间件；当吞吐和多服务需求真实出现时再评估。

---

## 3. 客户端与服务端职责

### 3.1 微信小程序

负责：
- 微信登录授权流程发起，向后端提交临时登录凭证。
- 家庭、孩子、设备、题库和任务的管理界面。
- 提交 AI 出题条件、展示生成进度和题目审核界面。
- 任务发布、取消及报告查看。
- 展示设备配对二维码和配对状态。

不负责：
- 保存模型 API Key、数据库凭证或设备长期密钥。
- 自行判断用户是否有权访问某家庭资源。
- 直接连接模型供应商 API。
- 以客户端隐藏按钮代替服务端权限控制。

### 3.2 Android 学习端

建议使用 Kotlin + Jetpack Compose；TV 与移动端共享领域层、网络层、Room 数据层和答题组件，针对遥控器/触屏分别实现交互适配。

负责：
- 首次启动注册设备并展示短期配对二维码。
- 安全保存设备访问凭证。
- 拉取设备授权范围内的任务和题目快照。
- 本地缓存任务、作答进度和待同步答案。
- 提交答题事件、处理服务端确认和冲突结果。
- 定期发送心跳；前台恢复时主动同步。

本地必须保存：
- device_id、设备凭证（由 Android Keystore 保护）。
- 已下载任务版本、任务题目快照。
- 每道题当前作答状态。
- 待同步答题事件队列及幂等 event_id。
- 最近一次成功同步游标/时间。

### 3.3 NestJS 后端模块

建议目录：

```text
backend/src/
  modules/
    auth/
    users/
    families/
    children/
    devices/
    device-pairing/
    question-banks/
    questions/
    ai/
    learning-tasks/
    answers/
    reports/
    notifications/
    audit/
  common/
    auth/
    database/
    errors/
    idempotency/
    logging/
    pagination/
    config/
  workers/
    ai-generation/
    report-generation/
```

模块职责：

| 模块 | 职责 |
|---|---|
| auth | 微信登录、会话签发、刷新、登出 |
| users | 用户基本资料与账号状态 |
| families | 家庭创建、成员关系、家庭上下文（FAM-01 已实现创建/查询/授权基础，成员管理未实现） |
| children | 家庭内孩子档案 CRUD、年级与软停用（CHILD-01 已实现；监护关系由家庭成员授权） |
| devices | 设备注册、状态、心跳、解绑、设备凭证与设备认证（DEV-01 已实现） |
| device-pairing | 一次性配对码创建、家长确认、P-256 签名交换（DEV-01 已实现） |
| questions/question-banks | 题目与题库的生命周期 |
| ai | 生成任务、模型适配、校验、审核状态 |
| learning-tasks | 任务创建、发布、快照、分发与状态 |
| answers | 答题事件接收、幂等、批改、错题 |
| reports | 统计聚合与报告查询 |
| notifications | 设备待处理通知/消息游标 |
| audit | 安全敏感操作审计 |

---

## 4. 身份认证、家庭隔离与授权

### 4.1 家长登录

1. 小程序调用微信登录能力获取临时 code。
2. 小程序将 code 发送至 `POST /api/v1/auth/wechat-login`。
3. 后端使用服务端配置的微信凭据向微信服务端换取身份标识。
4. 后端按微信身份标识查找或创建内部 user。
5. 后端签发短期 access token 和可轮换 refresh token。
6. 后续请求通过 `Authorization: Bearer <access_token>` 认证。

约束：
- 微信 AppSecret 只存服务端密钥管理系统/环境变量，不进入小程序包；客户端不得直接调用微信 `jscode2session`。
- 微信登录 code 只由服务端验证；无效/重复使用 code 返回统一未认证错误，微信超时/故障/限流分别返回受控 503/429。
- access token 默认 600 秒；refresh token 默认 30 天并采用原子轮换与重放检测。
- refresh token 只存 HMAC 摘要；登出、封禁或检测到重放时撤销对应会话。
- OpenID/UnionID 使用 AES-256-GCM 加密存储、HMAC-SHA256 摘要查询；不把微信身份当作业务主键直接暴露给客户端。

### 4.2 家庭授权模型

角色建议：
- `owner`：家庭所有者，可管理家庭成员、孩子、设备和家庭全部业务。
- `parent`：经授权的家长成员，可按权限管理孩子、题库和任务。
- `viewer`：只读家庭成员（如后续需要）；MVP 可暂不开放。

授权检查必须同时验证：
1. 当前 user 是否有效；
2. 是否属于目标 family；
3. 在该 family 的角色是否允许当前操作；
4. 目标 child/device/task/question 是否属于同一 family；
5. 如请求由设备发起，还需验证 device 状态和任务分配关系。

所有家庭业务查询都必须显式限定 `family_id`。不得仅依赖前端传入的 family_id；应从认证上下文和服务端成员关系解析。对跨家庭资源 ID 的访问统一返回不泄露资源存在性的 404/403 策略，并记录安全事件。

### 4.3 学生身份

MVP 不要求学生独立注册账号。学生由家长创建档案，设备启动任务时选择或由任务绑定 child_id。客户端只获得完成当前任务所需的最小资料。

### 4.4 家长会话与 Token 轮换（AUTH-02 已实现）

AUTH-02 提供登录后统一使用的会话签发基础设施。微信登录（4.5）只能调用 `AuthSessionService.createParentSession(userId, requestContext)`，不得自行签发 JWT 或生成 Refresh Token。

**Access Token**

- 短期 JWT，HS256，默认 600 秒（`AUTH_ACCESS_TOKEN_TTL_SECONDS`）。
- Claims：`sub`（`users.id`）、`sid`（`auth_sessions.id`）、`typ=parent_access`、`iss`、`aud`、`iat`、`exp`、`jti`。
- 验证必须固定算法、issuer、audience、过期时间和 `typ`；不得接受算法降级。
- Guard 每次请求除验证 JWT 外，还查询 Session 与 User：Session 必须 active 且未过期、属于该用户，用户必须 active。因此登出或重放撤销后，未过期的 Access Token 也会被拒绝。
- 认证上下文 `{ userId, sessionId, tokenId, tokenType }` 只从验证后的 Claim 与数据库状态构建，不直接信任客户端输入。

**Refresh Token**

- 使用 CSPRNG 生成至少 32 字节随机值，Base64URL 编码；它不是 JWT。
- 数据库仅保存 HMAC-SHA256 摘要（`refresh_tokens.token_hash`），HMAC 使用独立的 `REFRESH_TOKEN_PEPPER`，与 JWT Secret 分离。
- 刷新使用数据库事务与条件 UPDATE 原子消费旧 Token（`active → rotated`）；并发刷新同一 Token 只允许一个成功。
- 已轮换 Token 再次使用触发重放检测：撤销会话、撤销该会话剩余 active Refresh Token，写入 `refresh_token_replay_detected` 安全事件，并返回统一 401。
- 登出通过 Refresh Token 定位会话，撤销 Session 与全部 active Refresh Token，写入 `session_revoked` 安全事件；Access Token 因 Session 检查立即失效。
- 会话有固定绝对过期时间（`auth_sessions.expires_at`），刷新只更新 `last_refreshed_at`，不延长会话；新 Refresh Token 的过期时间不超过会话过期时间。

**审计与失败关闭**

- 安全事件写入 `auth_security_events`；审计写失败不会回滚已提交的会话/Token 撤销，但会以受控 500 失败关闭并记录服务端错误，不谎报审计成功。
- 日志只记录 request_id、session_id、受控原因/事件类型，不记录 Access Token、Refresh Token、摘要、Secret 或 Pepper。

**存储与配置**

- 新增 `auth_sessions`、`refresh_tokens`、`auth_security_events`，外键全部 `RESTRICT`，历史安全记录不物理删除。
- `JWT_ACCESS_SECRET`、`REFRESH_TOKEN_PEPPER` 必须独立且至少 32 字节；staging/production 缺失时启动失败，development/test 缺失时认证操作失败关闭。
- 家长 Access Token 与未来设备凭证完全分离，设备不得复用 `parent_access` 类型或家长 JWT Secret。
- 本阶段未接入 Redis 限流；后续应针对 `refresh` / `logout` / `wechat-login` 增加限流与异常检测。

### 4.5 微信登录服务链路（AUTH-01 已实现）

```mermaid
sequenceDiagram
  participant M as 微信小程序
  participant A as 后端 AuthController
  participant P as WeChatAuthProvider
  participant W as 微信 jscode2session
  participant C as WechatIdentityCryptoService
  participant D as PostgreSQL users
  participant S as AuthSessionService
  M->>A: POST /api/v1/auth/wechat-login { code }
  A->>P: exchangeCode(code)
  P->>W: GET jscode2session (AppID/Secret/code)
  W-->>P: openid + 可选 unionid
  P-->>A: WeChatIdentity（不含 session_key）
  A->>C: AES-256-GCM 加密 + HMAC 摘要
  A->>D: 按 wechat_openid_hash 查找
  alt 用户不存在
    A->>D: 创建 users（P2002 时重查）
  end
  A->>S: createParentSession(userId)
  S-->>A: Access/Refresh Token
  A-->>M: user.id + 会话凭证
```

**Provider 职责**

- `HttpWechatAuthProvider` 使用 Node.js 原生 `fetch` 调用官方接口，超时由 `WECHAT_API_TIMEOUT_MS`（默认 5000ms）控制，使用 `AbortSignal`；不自动重试已使用的 code。
- 只提取 `openid` / 可选 `unionid`，**丢弃 `session_key`**；不记录请求 URL、code、AppSecret、上游响应或 `errmsg`。
- 无效/重复 code → `invalid_code`；限流 → `rate_limited`；超时/网络/HTTP 失败/系统繁忙/JSON 或字段异常 → 受控不可用错误。
- Provider 通过 `WECHAT_AUTH_PROVIDER` token 注入，可被测试 Mock 替换；测试不访问真实微信服务。

**身份保护**

- OpenID 和 UnionID 分别使用 AES-256-GCM 加密，格式 `v1.<key_id>.<nonce>.<ciphertext>.<tag>`；12 字节随机 nonce，16 字节认证标签，版本+key_id 作为 AAD。
- HMAC-SHA256 查询摘要：OpenID 输入包含 `WECHAT_APP_ID` 作用域，UnionID 使用独立域；两者使用独立的 `WECHAT_ID_HASH_PEPPER`。
- 加密密钥与 HMAC 密钥为 Base64URL 编码 32 字节值，必须不同且不同于 JWT Secret / Refresh Pepper；staging/production 缺失或不合法时启动失败，development/test 登录失败关闭。
- 数据库不保存明文 OpenID/UnionID、session_key 或 AppSecret；响应不返回身份密文/摘要。

**用户查找与并发**

- 主查找键为 `users.wechat_openid_hash`；命中则复用 `users.id`，不按 UnionID 自动合并。
- 未命中时先加密/HMAC 再创建；并发首次登录由 `users_wechat_openid_hash_key` 唯一约束保护，捕获 Prisma `P2002` 后重新查询已有用户，两个请求最终使用同一 `user_id`，并各自调用会话服务创建独立 Session。
- UnionID 可缺失；已有用户缺少 UnionID 时在 `wechat_unionid_hash IS NULL` 条件下补全；已有不同 UnionID 不覆盖、不合并，仅记录不含身份值的告警。
- 查找到 `status=disabled` 用户时仍调用 `createParentSession`，由 AUTH-02 拒绝签发，不创建新用户绕过停用。
- 上游失败发生在用户创建之前，不会产生用户或 Session；会话创建失败允许保留已创建的用户记录，后续登录复用。

**日志边界**

- 只记录 request_id、Provider 成功/失败类别、用户新建/复用状态、内部 user_id；不记录 code、OpenID、UnionID、session_key、完整微信 URL、上游响应、身份密文/摘要、Access/Refresh Token 或密钥。
- 本阶段未做真实微信 AppID/AppSecret 联调；Mock Provider 测试不等同于真实微信联调。

### 4.6 家庭访问授权与当前家庭选择（FAM-01 已实现）

**模块组成**

- `FamiliesController`：`POST /families`、`GET /families/current`。
- `FamiliesService`：家庭创建事务、当前家庭列表/选择编排。
- `FamilyAccessService`：唯一家庭访问授权服务；所有查询显式包含 `userId + familyId`。
- `FamilyAccessGuard`：从 `request.auth.userId` 获取身份，解析路径/查询 family_id，执行权限 metadata。
- `family-permissions.ts`：集中权限矩阵，禁止 Controller 散落角色判断。
- `@RequireFamilyPermission()` / `@FamilyAccessOptional()`：路由权限与可选目标声明。

**创建流程**

```text
ParentAuthGuard
  → POST /families {name}
  → FamiliesService.createFamily(request.auth.userId, name)
  → Prisma $transaction
       users 查询（active）
       families 插入（created_by_user_id = authenticated userId）
       family_members 插入（role=owner, status=active）
  → 201 {id,name,status:active,role:owner,created_at}
```

客户端提交的 `user_id`、`created_by_user_id`、`role`、`status`、`family_id` 均不是 DTO 字段；全局 whitelist/forbidNonWhitelisted 会拒绝，创建者只来自认证上下文。事务任一步失败整体回滚。

**访问校验流程**

```text
ParentAuthGuard（JWT + session + user active）
  → FamilyAccessGuard
       request.auth.userId
       解析 :familyId / query family_id（冲突/非法 UUID → 400）
       FamilyAccessService.getActiveFamilyContext(userId, familyId)
         user active
         family_members.status=active
         families.status=active
         显式 userId + familyId
       根据 @RequireFamilyPermission metadata 检查集中权限矩阵
       成功：request.familyContext = 校验后的上下文
  → Controller/Service 只使用已授权上下文与 request.auth
```

`GET /families/current` 不传 family_id 时使用 `@FamilyAccessOptional()`：它只允许省略目标家庭，不绕过权限声明检查；Guard 仍要求 `@RequireFamilyPermission('family:read')`，Service 仍只查询当前 userId 的 active 成员关系。传 family_id 时执行完整授权。

**权限矩阵**

| 权限 | owner | parent | viewer |
| --- | --- | --- | --- |
| `family:read` | ✅ | ✅ | ✅ |
| `family:manage_content` | ✅ | ✅ | ❌ |
| `family:manage_members` | ✅ | ❌ | ❌ |
| `family:manage_settings` | ✅ | ❌ | ❌ |

未知角色/权限一律拒绝。当前只开放 family:read 对应 API；其他权限为后续 Issue 预留。

**当前家庭选择**

- 不持久化 `current_family_id`；选择仅对本次请求生效。
- 不传 family_id：返回全部 active 家庭；0 个为空数组/null，1 个自动 selected，多个 selected=null。
- 传 family_id：返回全部 active 家庭，同时 selected_family 为目标家庭完整上下文。
- 后续每个业务请求必须重新执行 userId + familyId + active membership + active family + permission 校验，不能复用上一次选择作为授权凭证。

**错误语义与隔离**

- 未登录/Token 无效：401。
- 参数非法、family_id 冲突、非法 UUID：400。
- 非成员、家庭不存在、成员 removed、家庭 archived：统一 404，消息一致，不返回家庭名称或成员信息。
- 已是 active 成员但角色无权限：403。
- 禁止仅凭 familyId 查询家庭；禁止客户端指定 userId/role；禁止返回全量家庭。
- 本任务建立家庭访问基础，不声称完成 Issue #10 的全量安全基线；后续需对全部家庭业务做系统性越权测试。

### 4.7 家庭内孩子档案（CHILD-01 已实现）

**数据模型**

- `children`：`id`、`family_id`、`nickname`（varchar 50）、`grade`、`status`、`created_at`、`updated_at`。
- `child_grade` 稳定枚举覆盖学前、小学 1–6、初中 1–3、高中 1–3、other。
- `child_status` 为 `active` / `inactive`；inactive 保留历史关联，不物理删除。
- 外键 `children.family_id → families.id ON DELETE RESTRICT`；索引 `(family_id, status)`。
- 不收集生日、性别、身份证号、学校、地址等非必要敏感信息。

**请求与授权流程**

```text
ParentAuthGuard
  → children 路由声明 @RequireFamilyPermission('family:read' | 'family:manage_content')
  → FamilyAccessGuard 解析 query family_id
  → FamilyAccessService 校验 user + family + active membership + role
  → request.familyContext.family.id
  → ChildrenController
  → ChildrenService（所有 child 查询显式包含 familyId）
```

- 创建/更新：`family:manage_content`；列表/详情：`family:read`。
- viewer 只读；parent/owner 可创建/更新。
- `family_id` 只从查询参数进入 Guard，不来自 body；body 的未知/伪造字段由全局 ValidationPipe 拒绝。
- 列表默认 active，`include_inactive=true` 可查看停用；详情允许 inactive。
- 详情和更新的数据库条件同时包含 `child.id` + `child.familyId`；跨家庭统一 404。
- 无 DELETE 接口；停用通过 `PATCH status=inactive`。

### 4.8 Android 设备注册、配对与设备认证（DEV-01 已实现）

**模型与状态**

- `devices`：pending_pairing → active → revoked；family_id 在交换成功时写入；在线状态由 last_seen_at 动态计算。
- `device_pairings`：pending → confirmed → exchanged；超时/未完成可 cancelled/expired；pairing_code_hash 唯一且不存原文。
- `device_credentials`：active → rotated/revoked；token_hash 为独立 Pepper 的 HMAC 摘要；自关联 replaced_by_credential_id。
- 所有外键 `RESTRICT/CASCADE`，不物理删除设备历史。

**三阶段配对**

```text
设备 POST /devices/pairing/init
  → 设备 pending_pairing + 配对 pending
  → 返回 device_id/pairing_id/one-time pairing_code/challenge/expires_at
家长 POST /devices/pairing/confirm?family_id
  → ParentAuthGuard + FamilyAccessGuard + family:manage_content
  → 条件 UPDATE pending → confirmed（family/user/time）
设备 POST /devices/pairing/exchange
  → 校验 confirmed/未过期/设备 pending/家庭 active
  → 用设备 P-256 公钥验签（绑定 device_id+pairing_id+challenge+expires_at）
  → 事务：confirmed→exchanged、设备→active+family_id、创建 DeviceCredential
  → 返回 Device Access JWT + opaque Refresh Token
```

**设备认证**

- 独立 `DEVICE_ACCESS_TOKEN_SECRET` / issuer / audience；typ=device_access，sub=device_id，cid=credential_id；默认 10 分钟。
- DeviceAuthGuard 验证 JWT 后查询 device active、family active、credential active/未过期；解绑或轮换后旧 Access Token 立即失效。
- 家长 Access Token 与设备 Access Token 互不通用。
- Device Refresh Token 独立 `DEVICE_REFRESH_TOKEN_PEPPER`；原子轮换，旧 token 重放撤销该设备 active 凭证体系。

**API 与安全**

- 家长设备列表/解绑：ParentAuthGuard + FamilyAccessGuard + family:read/manage_content。
- 设备心跳/refresh：DeviceAuthGuard / 独立 refresh，device_id 永不由客户端提供。
- 设备列表 online_status 与 status 分离；跨家庭统一 404。
- 配对码、签名、Token 原文不写日志；初始化/交换按 IP、心跳按设备做进程内频率限制；限流桶有容量上限并清理过期项。
- 本阶段不实现设备任务分发、bootstrap 任务内容、远程命令或 WebSocket。

---

## 5. 设备注册与扫码配对协议

### 5.1 安全目标

- 二维码不包含永久设备凭证。
- 配对码短时有效、一次性消费、不可猜测。
- 只有已登录且有家庭管理权限的家长能确认配对。
- 设备凭证与家长 access token 完全分离。
- 解绑后设备旧凭证立即失效。

### 5.2 推荐配对流程

```mermaid
sequenceDiagram
  participant D as Android 设备
  participant S as 后端
  participant P as 家长小程序
  D->>S: POST /devices/pairing/init（设备注册公钥/安装信息）
  S-->>D: device_id + pairing_code + expires_at
  D->>D: 展示二维码（pairing_code）
  P->>S: POST /devices/pairing/confirm（pairing_code, 当前家庭）
  S->>S: 校验家长权限、有效期、未消费
  S-->>P: 配对确认成功
  D->>S: POST /devices/pairing/exchange（pairing_code + 设备证明）
  S->>S: 原子消费 pairing_code，签发设备凭证
  S-->>D: device_access_token + device_refresh_token
  D->>S: GET /devices/me/bootstrap
  S-->>D: 家庭授权范围、设备配置、待同步游标
```

说明：二维码可承载随机高熵 pairing_code、服务端域名/协议版本等非敏感信息。不要放入 refresh token、长期 access token、微信凭据或家庭隐私数据。配对码建议至少 128 bit 随机熵；有效期建议 3–5 分钟；服务端仅存其哈希/摘要，限制尝试次数并在确认/交换成功后原子标记消费。

### 5.3 配对状态机

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> confirmed: 家长确认
  pending --> expired: 超时
  pending --> cancelled: 设备取消
  confirmed --> exchanged: 设备完成凭证交换
  confirmed --> expired: 超时
  exchanged --> [*]
  expired --> [*]
  cancelled --> [*]
```

### 5.4 配对接口草案

- `POST /api/v1/devices/pairing/init`：设备初始化配对，返回 device_id、pairing_code、expires_at。
- `POST /api/v1/devices/pairing/confirm`：家长确认配对，需用户 access token 与 family 管理权限。
- `POST /api/v1/devices/pairing/exchange`：设备用 pairing_code 与设备私钥证明换取设备凭证。
- `GET /api/v1/devices/me/bootstrap`：设备获取授权家庭、配置、同步策略。
- `POST /api/v1/devices/me/heartbeat`：设备心跳。
- `POST /api/v1/devices/:id/revoke`：家长解绑/撤销设备。

> DEV-01 已实现 init/confirm/exchange、心跳、refresh、列表与 revoke；`GET /devices/me/bootstrap`、任务同步、远程命令等仍为后续阶段，不在当前实现范围。

设备私钥建议在 Android Keystore 中生成并保护；若首期设备证明实施成本过高，仍必须采用短期一次性配对码、速率限制、HTTPS、设备凭证轮换和服务端撤销机制，并把设备证明列为安全增强项。

### 5.5 设备凭证生命周期

- 设备使用独立 device access token / refresh token，不复用家长 token。
- refresh token 轮换，旧 token 使用后立即失效。
- 解绑、丢失设备或异常登录时，服务端撤销 device credential family。
- 设备凭证只能访问设备 API；服务端从凭证解析 device_id，不信任客户端自行指定的 device_id。
- Android 端凭证存入 Keystore 支持的安全存储；禁止写入明文日志、二维码或普通偏好设置。

---

## 6. 题库、AI 出题与内容校验架构

### 6.1 AI 生成流程

```mermaid
flowchart TD
  A[家长提交出题条件] --> B[参数/权限/配额校验]
  B --> C[创建 ai_generation_job]
  C --> D[入队 BullMQ]
  D --> E[加载题库上下文与提示模板]
  E --> F[模型适配层调用]
  F --> G[解析结构化输出]
  G --> H[Schema 与字段校验]
  H --> I[答案/规则校验]
  I --> J[去重与风险检测]
  J --> K{是否需人工审核}
  K -->|是| L[needs_review]
  K -->|否| M[verified 或 pending]
  L --> N[家长预览/修订/确认]
  M --> O[保存题库/候选题]
  N --> O
  O --> P[完成 job 并通知前端]
```

### 6.2 异步任务设计

出题通常耗时且可能触发模型限流，采用异步接口：
1. API 校验请求、权限、额度和输入范围。
2. 创建 `ai_generation_jobs`，状态为 `queued`。
3. BullMQ worker 获取任务并调用模型适配器。
4. 保存阶段状态、进度、耗时、token 用量和错误分类。
5. 前端通过轮询 `GET /ai/jobs/:id` 获取状态；后续可升级 SSE/WebSocket。
6. worker 对可重试错误做指数退避；超过最大次数进入失败状态并可人工重试。

建议状态：`queued`、`running`、`validating`、`needs_review`、`completed`、`failed`、`cancelled`。

### 6.3 模型适配层

定义统一接口，例如：

```ts
interface LlmProvider {
  generateStructured<T>(input: {
    systemPrompt: string;
    userPrompt: string;
    schema: object;
    temperature?: number;
    maxOutputTokens?: number;
    timeoutMs: number;
  }): Promise<{
    output: T;
    provider: string;
    model: string;
    usage?: { inputTokens?: number; outputTokens?: number };
    latencyMs: number;
  }>;
}
```

模型配置包括 provider、model、endpoint、启停状态、超时、限额和密钥引用。密钥只保存在服务端密钥管理设施，不保存在数据库明文或客户端。数据库可保存 secret reference，不保存原始 key。

### 6.4 题目结构建议

题目至少包含：
- question_id、family_id、question_bank_id（可空）
- subject、grade、curriculum_version（可空）
- type：single_choice / multiple_choice / true_false / fill_blank / short_answer
- stem、options、answer_key、explanation
- knowledge_tags、difficulty、source_type、review_status
- created_by、created_at、updated_at

answer_key 不应在学生端题目下载接口中返回。服务端批改时读取标准答案；客户端仅收到题干和作答所需内容。

### 6.5 内容质量与审核

- Schema 通过只代表结构正确，不代表题目事实、答案或解析一定正确。
- 客观题做规则校验；可配置抽样复核或强制人工审核。
- 主观题评分提供评分维度、理由和置信提示；MVP 默认由家长确认关键评分。
- 题目来源与版权状态必须可追踪；不导入来源不明或未经许可的题库。
- 对生成内容设置内容安全策略、投诉入口、纠错和下架能力。
- 保存模型、prompt 版本、生成参数、审核人和审核时间，便于追踪质量问题。

---

## 7. 学习任务、分发与多设备同步

### 7.1 任务快照原则

任务发布时创建不可变的题目快照（question snapshot），至少保存题干、选项、题型、题目顺序、分值和任务所需展示字段。标准答案/评分规则保存在服务端的受控快照中，不能随普通设备任务下载接口暴露。

题库后续编辑不得改变已发布任务。若要修改已发布任务，创建新版本或新任务，不原地改写历史快照。

### 7.2 任务状态机

```mermaid
stateDiagram-v2
  [*] --> draft
  draft --> published: 发布
  draft --> cancelled: 取消
  published --> completed: 达成完成条件
  published --> cancelled: 取消
  published --> expired: 到期
  completed --> [*]
  cancelled --> [*]
  expired --> [*]
```

P1 才考虑 paused/resumed 状态；MVP 若不开发暂停恢复，不应在客户端展示未实现操作。

### 7.3 设备任务分配

- 一个任务可分配给一个或多个已绑定设备。
- 每个 task_device 记录分发状态：pending / delivered / in_progress / completed / revoked。
- 同一 child 的任务若发往多设备，服务端明确是否允许跨设备继续。MVP 建议允许，但答案以服务端 event_id 幂等写入，任务进度按 question_id 聚合。
- 设备只能获取分配给自己的任务，不能枚举家庭全部任务。
- 设备解绑后不得继续拉取新任务；已缓存内容可按业务策略清除，待同步答案应先安全处理或由服务端明确拒收/保留策略。

### 7.4 同步策略：游标 + 增量拉取

服务端对设备可见的变更维护单调递增的 change_seq（可按家庭或设备分区实现）。设备保存 last_sync_cursor。

建议接口：
- `GET /api/v1/devices/me/sync?cursor={cursor}`：获取增量变更和 next_cursor。
- `POST /api/v1/devices/me/sync/ack`：确认已应用到本地的游标（可选；也可仅由下一次请求回传 cursor）。
- `POST /api/v1/answers/batch-submit`：批量提交本地待同步答题事件。

同步响应包括：
- server_time
- next_cursor
- changes：任务发布/更新、任务撤销、配置变更等
- deleted_ids / revoked_ids：本地需要清理的资源
- payload_version：客户端解析版本

要求：
1. 变更按 cursor 稳定排序；同一 cursor 的分页需有确定性排序键。
2. 客户端必须先将变更事务性写入 Room，再推进本地 cursor。
3. 失败重试时重复收到的变更必须可安全应用。
4. cursor 失效或版本不兼容时，服务端返回明确错误码，客户端执行全量 bootstrap。
5. 设备恢复前台、网络恢复、应用冷启动时触发同步；心跳不替代数据同步。

### 7.5 答题离线队列

每次答案事件由客户端生成全局唯一 event_id（UUID），记录：
- event_id
- task_id、task_question_id、child_id
- answer_payload
- client_created_at、client_sequence
- device_id（服务端从设备凭证解析并校验）
- 本地同步状态

服务端建立唯一约束 `UNIQUE(device_id, event_id)`。重复提交返回首次处理结果，不重复计分、不重复写错题。服务端记录 received_at；客户端时间仅作参考，不能用于安全敏感的先后判断。

冲突处理：
- 同一学生、同一任务、同一道题多设备作答：MVP 建议保留全部答题事件，按服务端接收顺序确定当前有效答案；报告同时保留历史作答。后续若产品要求“最后一次答案生效”，需明确重答规则和版本号。
- 已取消/撤销任务的迟到答案：保留审计记录但标记 rejected/late，不计入正式成绩，具体规则需在产品验收时确认。
- 任务快照版本不匹配：拒绝自动套用，返回 TASK_VERSION_MISMATCH，客户端重新拉取任务。

### 7.6 实时性策略

MVP 采用“通知提示 + 主动增量同步”：
- 设备在线时可通过 WebSocket 接收轻量事件提示（例如 TASKS_CHANGED），消息本身不承载完整业务数据。
- 即使 WebSocket 丢消息，设备也能通过 cursor 拉取补齐。
- 暂不在线的设备在下次心跳/前台启动时获取变更。
- 不把 WebSocket 作为唯一数据可靠性机制。

---

## 8. 核心数据模型与 ER 关系

### 8.1 ER 图（逻辑模型）

```mermaid
erDiagram
  USERS ||--o{ FAMILIES : creates
  USERS ||--o{ FAMILY_MEMBERS : joins
  FAMILIES ||--o{ FAMILY_MEMBERS : has
  USERS ||--o{ AUTH_SESSIONS : owns
  AUTH_SESSIONS ||--o{ REFRESH_TOKENS : issues
  AUTH_SESSIONS ||--o{ AUTH_SECURITY_EVENTS : audits
  FAMILIES ||--o{ CHILDREN : owns
  FAMILIES ||--o{ DEVICES : owns
  FAMILIES ||--o{ QUESTION_BANKS : owns
  QUESTION_BANKS ||--o{ QUESTIONS : contains
  FAMILIES ||--o{ LEARNING_TASKS : owns
  CHILDREN ||--o{ LEARNING_TASKS : assigned
  LEARNING_TASKS ||--o{ TASK_QUESTIONS : snapshots
  QUESTIONS ||--o{ TASK_QUESTIONS : source
  LEARNING_TASKS ||--o{ TASK_DEVICES : delivered_to
  DEVICES ||--o{ TASK_DEVICES : receives
  TASK_QUESTIONS ||--o{ ANSWER_RECORDS : answered
  CHILDREN ||--o{ ANSWER_RECORDS : submits
  DEVICES ||--o{ ANSWER_RECORDS : records
  USERS ||--o{ AI_GENERATION_JOBS : requests
  FAMILIES ||--o{ AI_GENERATION_JOBS : scopes
  FAMILIES ||--o{ AUDIT_LOGS : records
```

### 8.2 核心表清单

| 表 | 关键字段（摘要） | 说明 |
|---|---|---|
| users | id, wechat_openid_hash/identifier, status | 内部用户 |
| families | id, name, created_by_user_id, status | 家庭（owner 由 family_members 表示） |
| family_members | family_id, user_id, role, status | 家庭成员与角色 |
| auth_sessions | id, user_id, status, expires_at, revoked_at | 家长认证会话 |
| refresh_tokens | id, session_id, token_hash, status, replaced_by_token_id | Refresh Token 摘要与轮换链 |
| auth_security_events | id, user_id, session_id, event_type, request_id | 认证安全审计 |
| children | id, family_id, display_name, grade, status | 学生档案 |
| devices | id, family_id, device_type, public_key, status, last_seen_at | 绑定设备 |
| device_pairings | id, device_id, code_hash, status, expires_at, confirmed_by | 一次性配对流程 |
| device_credentials | id, device_id, token_hash, family_id, expires_at, revoked_at | 设备刷新凭证/会话 |
| question_banks | id, family_id, name, subject, grade | 家庭题库 |
| questions | id, family_id, bank_id, type, stem, answer_key, review_status | 题目主数据 |
| ai_generation_jobs | id, family_id, requested_by, status, input_json, result_summary | AI 生成任务 |
| learning_tasks | id, family_id, child_id, title, status, published_at | 学习任务 |
| task_questions | id, task_id, source_question_id, position, snapshot_json, grading_snapshot_json | 发布题目快照 |
| task_devices | id, task_id, device_id, delivery_status, last_delivered_at | 设备分发状态 |
| answer_records | id, family_id, task_id, task_question_id, child_id, device_id, event_id, answer_json, grade_result | 答题事件 |
| wrong_questions | id, family_id, child_id, question_id, latest_answer_id | 错题索引 |
| audit_logs | id, family_id, actor_type, actor_id, action, target_type, target_id | 审计日志 |

> DB-01 已实现 `users`、`families`、`family_members`；AUTH-01/02 已实现登录与会话；FAM-01 已实现家庭访问授权；CHILD-01 已实现 `children`；其余业务表仍为规划，由后续 Issue 创建。

### 8.3 数据库设计约束

- 主键统一 UUID（建议 UUIDv7；若 ORM/数据库支持不足可用 UUIDv4）。DB-01 使用 Prisma `uuid(7)` 生成 UUIDv7；PostgreSQL 17 尚无 `uuidv7()`，因此暂不设置数据库默认值。
- 所有业务表包含 `created_at`、`updated_at`；可软删除的数据另设 `deleted_at`。
- 家庭业务表带 `family_id`，并对高频查询建立 `(family_id, created_at)` 等组合索引。
- `family_members` 对 `(family_id, user_id)` 建唯一约束。
- `device_pairings.code_hash` 唯一；成功交换需在事务中校验状态、有效期并原子消费。
- `answer_records` 对 `(device_id, event_id)` 建唯一约束。
- `task_questions` 对 `(task_id, position)` 建唯一约束。
- 对同一任务同一设备的分配建立 `UNIQUE(task_id, device_id)`。
- 外键和级联删除策略必须显式定义；儿童和答题数据删除应遵守产品保留与法律要求，不随意级联销毁审计证据。
- 题目、答案、任务快照中的 JSONB 需由应用层 Schema 版本控制，不能把所有关系字段都塞进 JSON。

### 8.4 ORM 与迁移工具

- 使用 Prisma 7（`prisma-client` 生成器 + `@prisma/adapter-pg` + `pg`）作为唯一 ORM；schema 与 migrations 统一由 Prisma Migrate 管理（ADR-007）。
- 统一通过 `DatabaseService` 管理连接池与 Prisma Client，应用启动时验证连接、关闭时释放；业务模块不得自行创建数据库连接。
- 仅允许通过版本化 migration 变更 schema；staging/production 只执行 `migrate deploy`，本地开发重置需通过安全脚本显式确认。
- 数据库健康检查区分 liveness 与 readiness；readiness 使用只读查询探测 PostgreSQL，不返回连接串或内部错误。
- 业务表由各自 Issue 逐步引入；BE-03 仅建立空 schema、baseline migration 和数据库基础设施。

---

## 9. API 规范与接口安全

### 9.1 通用约定

- Base path：`/api/v1`
- Content-Type：`application/json`
- 时间：ISO 8601 UTC 时间戳，客户端按用户时区展示。
- ID：UUID 字符串。
- 分页：cursor-based 优先；后台列表可使用 limit/offset。
- 用户 API：Bearer access token。
- 设备 API：独立设备凭证。
- 写操作：按业务要求提供 `Idempotency-Key` 或 body 内 event_id。

统一成功响应：

```json
{
  "code": 0,
  "message": "success",
  "data": {},
  "request_id": "req_xxx"
}
```

统一错误响应（`details` 为可选字段）：

```json
{
  "code": 40300,
  "message": "无权限",
  "details": [],
  "request_id": "req_xxx"
}
```

通用错误码：`0` 成功、`40000` 请求参数错误、`40100` 未认证、`40300` 无权限、`40400` 资源不存在、`40900` 资源冲突、`42200` 业务校验失败、`42900` 请求过于频繁、`50000` 服务器内部错误。5xx 只返回通用文案，不返回堆栈、SQL、连接信息或内部异常详情。

### 9.2 核心接口目录

| 模块 | 方法与路径 | 调用方 |
|---|---|---|
| 登录 | POST `/auth/wechat-login` | 小程序 |
| 会话 | POST `/auth/refresh`、POST `/auth/logout` | 小程序 |
| 家庭 | GET/POST `/families`、GET `/families/current` | 小程序 |
| 孩子 | GET/POST/PATCH `/children` | 小程序 |
| 配对 | POST `/devices/pairing/init`、POST `/devices/pairing/confirm`、POST `/devices/pairing/exchange` | Android/小程序 |
| 设备 | GET `/devices`、POST `/devices/me/heartbeat`、POST `/devices/:id/revoke` | 双端 |
| AI | POST `/ai/generate-questions`、GET `/ai/jobs/:id` | 小程序 |
| 题库 | GET/POST/PATCH `/question-banks`、GET/POST/PATCH `/questions` | 小程序 |
| 任务 | GET/POST `/learning-tasks`、POST `/learning-tasks/:id/publish`、POST `/learning-tasks/:id/cancel` | 小程序 |
| 同步 | GET `/devices/me/sync?cursor=...` | Android |
| 答题 | POST `/answers/batch-submit` | Android |
| 报告 | GET `/reports/overview`、GET `/reports/children/:id` | 小程序 |

所有接口最终以 OpenAPI 文件为准；本表是模块级路由基线，不是完整请求/响应定义。

### 9.3 AI 出题接口示例

请求：

```json
{
  "child_id": "uuid",
  "subject": "数学",
  "grade": "小学三年级",
  "curriculum_version": "可选教材版本",
  "knowledge_points": ["两位数乘一位数"],
  "difficulty": "medium",
  "question_types": ["single_choice", "fill_blank"],
  "count": 10
}
```

响应：

```json
{
  "code": 0,
  "message": "accepted",
  "data": {
    "job_id": "uuid",
    "status": "queued"
  },
  "request_id": "req_xxx"
}
```

### 9.4 设备增量同步响应示例

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "server_time": "2026-01-01T00:00:00Z",
    "next_cursor": "opaque_cursor",
    "changes": [
      {
        "type": "TASK_PUBLISHED",
        "resource_id": "uuid",
        "version": 1,
        "payload": {}
      }
    ],
    "revoked_ids": []
  },
  "request_id": "req_xxx"
}
```

### 9.5 核心业务错误原因（规划）

> 本节列出后续业务模块的细粒度错误原因；HTTP 响应中的 `code` 使用 9.1 的通用数值错误码，业务原因可在后续版本通过稳定字段扩展。

| 错误码 | 含义 | 客户端处理 |
|---|---|---|
| AUTH_TOKEN_EXPIRED | 用户/设备令牌过期 | 刷新凭证或重新登录 |
| RESOURCE_FORBIDDEN | 无资源访问权限 | 停止重试并提示 |
| PAIRING_CODE_EXPIRED | 配对码过期 | 重新生成二维码 |
| PAIRING_CODE_USED | 配对码已消费 | 不重复交换，重新配对 |
| DEVICE_REVOKED | 设备已解绑/撤销 | 清除本地会话并停止同步 |
| IDEMPOTENCY_CONFLICT | 幂等键对应不同请求体 | 保留本地事件并上报错误 |
| TASK_VERSION_MISMATCH | 本地任务版本过期 | 重新拉取任务快照 |
| SYNC_CURSOR_EXPIRED | 增量游标过期 | 全量 bootstrap |
| AI_PROVIDER_UNAVAILABLE | 模型服务不可用 | 延迟重试/展示失败状态 |
| AI_OUTPUT_INVALID | 模型输出结构不合格 | 自动重试有限次数或人工处理 |
| RATE_LIMITED | 超出频率/额度 | 按 Retry-After 退避 |

---

## 10. 异步任务、可靠性与幂等

### 10.1 BullMQ 队列

MVP 队列：
- `ai-generation`：生成题目。
- `report-aggregation`：必要时异步汇总报告。
- `notification-dispatch`：设备通知/消息派发。

### 10.2 重试策略

- 仅对网络超时、供应商 429/5xx 等暂时性错误重试。
- 参数错误、权限错误、Schema 永久不兼容不做无限重试。
- 指数退避并加入随机抖动；限制最大尝试次数。
- 超过重试上限记录失败原因，允许人工发起新 job。
- worker 任务必须幂等；重复消费不重复创建题目或重复扣额度。

### 10.3 事务与 Outbox

涉及“数据库写入 + 异步通知”的场景，建议在同一数据库事务写入业务数据和 outbox event，由 worker 发布通知。避免数据库已提交但通知丢失。MVP 可先对任务发布、任务撤销、设备解绑等关键操作采用 outbox 表。

### 10.4 幂等规则

- AI 创建请求：支持 Idempotency-Key，避免用户重复点击生成多个 job。
- 任务发布：同一任务重复发布返回当前状态，不重复创建快照/分配。
- 答题事件：`(device_id, event_id)` 唯一。
- 配对交换：一次性 token 原子消费。
- 设备命令：command_id 唯一，设备确认后记录执行结果。

---

## 11. 部署拓扑与环境

### 11.1 MVP 建议部署

```mermaid
flowchart TB
  Internet[微信/Android 客户端] --> HTTPS[HTTPS 入口 / 反向代理]
  HTTPS --> API[Backend API 容器]
  API --> PG[(PostgreSQL)]
  API --> Redis[(Redis)]
  Worker[Worker 容器] --> PG
  Worker --> Redis
  Worker --> LLM[模型 API]
  API --> OSS[对象存储]
  Worker --> OSS
  API --> Monitor[日志与监控]
  Worker --> Monitor
```

初期可使用一套 API 服务、一套 worker、一套 PostgreSQL、一套 Redis 和对象存储。API 与 worker 可部署在同一云环境但分开进程；不要把数据库直接暴露公网。

### 11.2 环境隔离

至少区分：
- local：开发者本机。
- dev：集成开发环境。
- staging：预发布/验收环境。
- production：生产环境。

不同环境使用不同数据库、Redis、微信应用配置、模型密钥和对象存储 bucket。禁止开发/测试数据混入生产家庭数据。

### 11.3 配置与密钥

- 通过环境变量或云密钥管理服务注入。
- 仓库仅提交 `.env.example`，不提交真实 `.env`。
- 定期轮换微信密钥、模型 API Key、数据库凭证和设备签名密钥。
- 日志脱敏：不记录 access/refresh token、配对码、完整儿童资料、题目答案密钥等敏感内容。

---

## 12. 安全、隐私与合规设计要求

本节是工程控制要求，不构成法律意见；具体义务须按运营主体、业务模式、数据流和适用法律法规专项评估。

1. 未成年人个人信息最小化收集；尤其对不满 14 周岁儿童个人信息设计监护人授权、访问、更正、删除和撤回机制。
2. 对家庭数据执行服务端租户隔离；建议增加自动化越权测试。
3. 全链路 HTTPS；数据库、备份和对象存储按云能力启用静态加密。
4. 凭证分用户/设备类型、短期有效、可撤销、可轮换。
5. AI 生成内容保留必要来源、模型版本、审核和纠错记录；按适用要求落实标识和内容安全。
6. 题库内容、教材内容和第三方素材必须有合法来源与授权依据；不使用来源不明网络题库。
7. 提供隐私政策、儿童个人信息规则、账号注销和数据请求处理流程。
8. 设定数据保留期限；过期数据按策略删除或匿名化，备份按周期自然淘汰。
9. 对管理员操作、家庭成员变更、设备绑定/解绑、数据导出/删除等敏感行为留审计日志。
10. 对模型输入做最小化，避免向模型供应商发送不必要的儿童身份信息。

---

## 13. 可观测性、运维与灾备

### 13.1 日志与追踪

统一记录：
- request_id / trace_id
- actor_type（user/device/system）
- actor_id（内部 ID，避免记录外部敏感标识）
- module、action、result、latency_ms
- error_code、retry_count

不得记录密码、token、配对码、模型密钥、儿童敏感资料或标准答案密钥。

### 13.2 关键指标

- API：请求量、P50/P95 延迟、错误率、限流次数。
- AI：生成成功率、平均耗时、token 用量、单题成本、Schema 失败率、人工退回率。
- 设备：在线设备数、心跳延迟、同步成功率、cursor 重置次数。
- 学习：任务发布成功率、答题提交成功率、离线队列积压。
- 队列：等待数、失败数、重试数、最老任务等待时间。

### 13.3 备份恢复

- PostgreSQL 定期自动备份；生产环境评估 PITR。
- 对象存储启用版本/生命周期策略（按成本和隐私要求选择）。
- 定期演练恢复，不以“备份任务成功”代替恢复验证。
- Redis 主要作为缓存/队列基础设施，不应成为唯一业务数据源。
- 明确 RPO/RTO 后再确定备份频率和高可用规格。

---

## 14. 性能与容量基线

MVP 初期不预设大规模并发承诺。先通过小规模真实负载测试建立基线。

建议初始目标（待压测确认）：
- 常规读 API P95 < 500ms（不含第三方模型调用）。
- 常规写 API P95 < 800ms（不含异步任务执行）。
- AI 生成请求快速返回 job_id，不同步等待模型完成。
- 设备同步采用分页/增量，避免每次下载全部任务。
- 题目附件走对象存储，不经 API 服务中转大文件。
- 对每个家庭、用户和设备设置合理请求速率及 AI 生成额度。

---

## 15. 测试策略与验收门槛

### 15.1 测试层级

- 单元测试：家庭权限、状态机、幂等、答案判分、AI 输出校验。
- 集成测试：PostgreSQL 事务、Redis/BullMQ、模型适配器 mock。
- API 契约测试：OpenAPI 与客户端模型一致。
- Android 本地测试：Room 迁移、离线队列、重复提交恢复。
- 端到端测试：登录→家庭→设备配对→出题→发布→答题→报告。
- 安全测试：跨家庭 IDOR、设备越权、配对重放、token 撤销、限流。
- 故障测试：模型超时、Redis 暂时不可用、网络断开、重复请求、worker 崩溃。

### 15.2 V1.0 架构验收标准

1. 未授权用户无法读取或修改其他家庭数据。
2. 设备凭证不能访问家长管理 API。
3. 配对码过期、重放、猜测和重复消费均被拒绝。
4. 设备解绑后旧凭证无法继续同步。
5. 已发布任务的题目快照不受题库编辑影响。
6. 同一答题 event_id 重复提交不产生重复成绩/错题。
7. 设备离线答题后恢复网络可补传；重复同步不会破坏状态。
8. AI 生成失败可追踪、有限重试，不产生重复题目或重复扣费。
9. 关键操作有 request_id 与审计记录。
10. 数据库可从备份恢复到测试环境并验证核心数据一致性。

---

## 16. 实施顺序与开发切分

建议按依赖顺序开发，不建议同时铺开所有客户端：

| 阶段 | 主要交付 | 验收重点 |
|---|---|---|
| A. 工程基础 | NestJS 工程、配置、日志、迁移、CI | 可启动、可测试、无密钥提交 |
| B. 身份与家庭 | 微信登录、家庭、孩子、权限守卫 | 家庭隔离测试通过 |
| C. 设备体系 | 设备注册、配对、凭证、心跳、解绑 | 配对状态机和撤销通过 |
| D. 题库与 AI | 题目模型、模型适配、生成 job、审核 | 结构校验、重试、人工复核 |
| E. 学习任务 | 任务快照、发布、设备分配 | 发布幂等、快照不可变 |
| F. Android 学习端 | 配对、拉任务、答题、Room 离线队列 | 遥控器/触屏和离线恢复 |
| G. 批改与报告 | 客观题判分、错题、报告 | 统计一致性 |
| H. 联调与上线准备 | E2E、安全、压测、备份恢复 | PRD P0 验收清单通过 |

---

## 17. 待确认事项与风险清单

以下事项不阻止先建立工程骨架，但在生产上线前必须确认：

1. 云服务商、部署地域、域名、对象存储及成本。
2. 微信小程序主体、AppID、登录配置和备案/上线要求。
3. 选用的模型供应商、数据处理条款、内容安全能力、价格和限额。
4. 教材版本与题目内容来源的版权合规方案。
5. 儿童个人信息的收集字段、监护人授权与数据删除流程。
6. 设备是否支持 Android Keystore/硬件密钥保护；低端 TV 兼容策略。
7. 同一任务多设备作答的产品规则（当前建议保留全部事件，服务端接收顺序决定有效答案）。
8. 任务撤销后设备离线缓存和迟到答案的处理规则。
9. 目标并发、家庭数、设备数、AI 月调用量与预算。
10. 生成式 AI 服务、内容标识、备案/资质等适用要求需由专业人员按实际业务模式核验。

---

## 18. 版本记录

| 版本 | 日期 | 说明 |
|---|---|---|
| V1.0 | 2026-11-11 | 建立 MVP 总体架构、模块边界、家庭授权、设备配对、AI 生成、任务同步、核心数据模型、API、安全、部署与验收基线 |

> 本文档定义技术基线，不代表代码已实现。所有实现变更应通过 Pull Request 更新文档，并在 `docs/decisions.md` 追加重要架构决策。
