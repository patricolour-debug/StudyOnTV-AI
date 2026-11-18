# API 规范

> 状态：接口基线草案。具体请求/响应 Schema、错误码、鉴权与幂等要求将在技术设计阶段补齐。API 前缀：`/api/v1`。

## 统一响应

```json
{
  "code": 0,
  "message": "success",
  "data": {},
  "request_id": "traceable-request-id"
}
```

成功响应固定为 `{ code: 0, message: "success", data, request_id }`；每个请求通过 `X-Request-Id` 请求/响应头透传请求标识，响应体中的 `request_id` 与该 Header 一致。

统一错误响应：

```json
{
  "code": 40300,
  "message": "无权限",
  "details": [],
  "request_id": "req_xxx"
}
```

通用错误码：

| code | 含义 | 典型 HTTP 状态 |
|---|---|---|
| 0 | 成功 | 2xx |
| 40000 | 请求参数错误 | 400 |
| 40100 | 未认证 | 401 |
| 40300 | 无权限 | 403 |
| 40400 | 资源不存在 | 404 |
| 40900 | 资源冲突 | 409 |
| 42200 | 业务校验失败 | 422 |
| 42900 | 请求过于频繁 | 429 |
| 50000 | 服务器内部错误 | 5xx |

约定：

- 错误响应的 `code` 使用上表数值；5xx 的 `message` 使用通用文案，不返回堆栈、SQL、数据库连接信息或内部异常详情。
- 参数校验失败返回 `40000`，`details` 为 `[{ field, message }]` 字段级错误列表；其余错误的 `details` 可选。
- request_id 由服务端生成或透传合法客户端值，并写入响应 Header 与响应体。

## 家长认证接口（AUTH-01 / AUTH-02 已实现）

受保护接口使用 `Authorization: Bearer <access_token>`。Access Token 为短期 JWT（HS256），包含 `sub`（内部用户 ID）、`sid`（会话 ID）、`typ=parent_access`、`iss`、`aud`、`iat`、`exp`、`jti`，默认有效期 600 秒（配置项 `AUTH_ACCESS_TOKEN_TTL_SECONDS`）。

### POST `/api/v1/auth/wechat-login`

请求体：

```json
{ "code": "wechat-temporary-code" }
```

- `code` 为微信小程序 `wx.login()` 返回的临时凭证，必须是 1–512 个非空白字符。
- 服务端调用微信官方 `GET https://api.weixin.qq.com/sns/jscode2session` 验证；客户端不得直接调用微信接口。
- 成功后按 OpenID 摘要查找或创建内部用户，并调用 AUTH-02 会话服务签发凭证。

成功（HTTP 200）：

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

- 响应只包含内部 `user.id` 和会话凭证，不包含 OpenID、UnionID、session_key、AppSecret、微信原始响应、客户端 code、身份密文或 HMAC 摘要。
- 同一微信身份重复登录复用同一个内部用户；并发首次登录由数据库唯一约束保护，不会创建重复用户。
- 微信上游失败不会创建用户；用户停用时按 AUTH-02 拒绝签发会话。

### POST `/api/v1/auth/refresh`

请求体：

```json
{ "refresh_token": "opaque-refresh-token" }
```

成功（HTTP 200，统一成功响应包裹）：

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

- 每次成功刷新都会轮换 Refresh Token；旧 Token 立即失效并保留为 `rotated` 记录用于重放检测。
- 同时使用同一个 Refresh Token 并发刷新时，最多一个请求成功；其他请求按无效凭证处理并撤销关联会话。
- Refresh Token 只以 HMAC-SHA256 摘要存储，不保存原文；不得放入 URL、查询参数或日志。
- `session_expires_at` 是会话绝对过期时间，刷新不会延长。

### POST `/api/v1/auth/logout`

请求体与 refresh 相同。不要求 Access Token（允许 Access Token 过期后登出），但 Refresh Token 必须是合法格式。

成功（HTTP 200）：

```json
{
  "code": 0,
  "message": "success",
  "data": { "logged_out": true },
  "request_id": "req_xxx"
}
```

- 撤销对应 Session 及该 Session 下所有 active Refresh Token。
- 已撤销 Session 的 Access Token 即使 JWT 未过期也不能通过 Guard。
- 无效/已失效 Refresh Token 返回统一成功结果，不泄露 Session 或用户是否存在。

### 认证错误

| 场景 | HTTP | code |
| --- | --- | --- |
| 请求体参数缺失/格式错误 | 400 | 40000 |
| 微信 code 无效、重复使用 | 401 | 40100 |
| 微信接口限流 | 429 | 42900 |
| 微信接口超时、网络/系统故障、返回格式错误 | 503 | 50000 |
| 微信登录配置缺失或加密/HMAC 配置无效 | 503 | 50000 |
| 用户停用 | 403 | 40300 |
| Access Token 缺失、伪造、过期、issuer/audience/typ 错误 | 401 | 40100 |
| Session 已撤销/过期 | 401 | 40100 |
| Refresh Token 无效、过期、已轮换重放 | 401 | 40100 |
| 认证配置缺失或安全审计写入失败 | 500 | 50000 |

Token 失败统一使用 `40100` 和通用消息，避免泄露用户、Session 或 Token 状态；更细的内部原因只写入受控安全日志。所有响应包含 `request_id`，并遵循统一错误结构。

## 家庭接口（FAM-01 已实现）

家庭接口均要求家长 Access Token：`Authorization: Bearer <access_token>`，并经过 `ParentAuthGuard` 后，家庭范围接口再经过 `FamilyAccessGuard`。创建者/访问者身份只来自 `request.auth.userId`。

### POST `/api/v1/families`

请求：

```json
{ "name": "我的家庭" }
```

- `name` 必填、字符串；服务端去除首尾空白后长度必须为 1–100。
- 全局 `ValidationPipe` 使用 `whitelist + forbidNonWhitelisted`；`user_id`、`role`、`status`、`created_by_user_id`、`family_id` 等未知字段直接 400，不得改变创建者或 owner 角色。
- Family 与 owner `family_members` 在同一数据库事务中创建。

成功（HTTP 201）：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "id": "family-uuid",
    "name": "我的家庭",
    "status": "active",
    "role": "owner",
    "created_at": "2026-11-17T12:00:00.000Z"
  },
  "request_id": "req_xxx"
}
```

不返回创建者或其他用户身份信息。

### GET `/api/v1/families/current`

可选查询参数：`family_id=<uuid>`。当前家庭**不持久化**，仅在本次请求生效。

不传 `family_id` 时返回当前用户所有有效家庭：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "families": [
      {
        "id": "family-uuid-1",
        "name": "家庭 A",
        "role": "owner",
        "joined_at": "2026-11-17T12:00:00.000Z"
      },
      {
        "id": "family-uuid-2",
        "name": "家庭 B",
        "role": "parent",
        "joined_at": "2026-11-17T12:00:00.000Z"
      }
    ],
    "selected_family": null
  },
  "request_id": "req_xxx"
}
```

选择规则：

- 无有效家庭：`families=[]`，`selected_family=null`。
- 只有一个有效家庭：自动设置 `selected_family`（包含 `id`、`name`、`status`、`role`、`joined_at`、`created_at`）。
- 多个有效家庭：`selected_family=null`，由客户端通过 `family_id` 选择。
- 传入合法 `family_id`：先校验 UUID、当前用户 active、成员关系 active、家庭 active 和 `family:read` 权限；`families` 仍返回全部有效家庭，`selected_family` 返回目标家庭。
- 传入非法 UUID、空值、数组或路径参数与查询参数冲突：400。
- 当前用户不是成员、成员已 removed、家庭 archived、家庭不存在或合法 UUID 指向无权家庭：统一 HTTP 404 / `40400`，消息不区分资源是否存在，不返回家庭名称或成员信息。

### 家庭权限

| 权限 | owner | parent | viewer |
| --- | --- | --- | --- |
| `family:read` | ✅ | ✅ | ✅ |
| `family:manage_content` | ✅ | ✅ | ❌ |
| `family:manage_members` | ✅ | ❌ | ❌ |
| `family:manage_settings` | ✅ | ❌ | ❌ |

本阶段实际开放创建和读取家庭；成员邀请/移除、角色修改、家庭设置、归档恢复 API 均未实现。viewer 当前为只读角色。

### 家庭错误摘要

| 场景 | HTTP | code |
| --- | --- | --- |
| 未登录/Token 无效 | 401 | 40100 |
| `name` 缺失/空/超长；`family_id` 非法或冲突 | 400 | 40000 |
| 非成员/不存在/removed/archived 家庭 | 404 | 40400 |
| 已是成员但角色无所需权限 | 403 | 40300 |

## 孩子档案接口（CHILD-01 已实现）

所有接口要求家长 Access Token，并且 `family_id` 通过查询参数传入：

```http
Authorization: Bearer <access_token>
?family_id=<uuid>
```

`family_id` 只是本次请求的家庭选择，不是授权凭证；`ParentAuthGuard` + `FamilyAccessGuard` 会验证当前用户对该家庭的 active 成员关系和所需权限。请求体中不接受 `family_id`、`user_id`、`role` 等身份字段。

### POST `/api/v1/children?family_id=<uuid>`

权限：`family:manage_content`。

```json
{ "nickname": "小明", "grade": "primary_3" }
```

- `nickname` 去首尾空白后 1–50 字符；同家庭允许重名。
- `grade` 必须是稳定年级枚举之一。
- 创建时 `status` 固定为 `active`；客户端不能指定 status、id、familyId、createdAt、updatedAt。
- 创建者身份和家庭归属分别来自 `request.auth.userId` 与 Guard 已验证的 `request.familyContext`。

成功 HTTP 201：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "id": "child-uuid",
    "nickname": "小明",
    "grade": "primary_3",
    "status": "active",
    "created_at": "2026-11-17T12:00:00.000Z",
    "updated_at": "2026-11-17T12:00:00.000Z"
  },
  "request_id": "req_xxx"
}
```

### GET `/api/v1/children?family_id=<uuid>`

权限：`family:read`。

可选 `include_inactive=true` 查看停用档案；默认只返回 `active`。

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "children": [
      {
        "id": "child-uuid",
        "nickname": "小明",
        "grade": "primary_3",
        "status": "active",
        "created_at": "2026-11-17T12:00:00.000Z",
        "updated_at": "2026-11-17T12:00:00.000Z"
      }
    ]
  },
  "request_id": "req_xxx"
}
```

### GET `/api/v1/children/:id?family_id=<uuid>`

权限：`family:read`。

- 数据库查询必须同时限定 `child.id` 与 `child.familyId`。
- 默认可以读取 inactive 档案。
- 不存在、其他家庭孩子、家庭不匹配统一返回 404 / `40400`，不泄露孩子是否存在、昵称或年级。
- 成功返回单个孩子对象（结构同上）。

### PATCH `/api/v1/children/:id?family_id=<uuid>`

权限：`family:manage_content`。

```json
{ "nickname": "小明同学", "grade": "primary_4", "status": "inactive" }
```

- 至少提交 `nickname`、`grade`、`status` 之一。
- 可修改昵称、年级和状态；status 可设为 `inactive`，也可恢复为 `active`。
- 不允许修改 id、familyId、createdAt；请求体中的受保护字段会被 whitelist/forbidNonWhitelisted 拒绝。
- 更新 WHERE 同时限定 `child.id` 与 `familyId`；不存在/跨家庭统一 404。
- 本任务不提供 DELETE 接口。

### 孩子接口权限与错误

| 操作 | 权限 |
| --- | --- |
| 创建 | `family:manage_content` |
| 列表 | `family:read` |
| 详情 | `family:read` |
| 更新 | `family:manage_content` |

| 场景 | HTTP | code |
| --- | --- | --- |
| 未登录/Token 无效 | 401 | 40100 |
| family_id 缺失/格式错误、昵称非法、年级/状态非法、空更新、child id 格式错误 | 400 | 40000 |
| 家庭不存在/非成员、孩子不存在/跨家庭 | 404 | 40400 |
| viewer 创建/更新 | 403 | 40300 |
| 服务端异常 | 500 | 50000 |

停用孩子仅表示档案 `status=inactive`，数据库记录保留，供历史业务关联；不进行物理删除。

## Android 设备配对与管理接口（DEV-01 已实现）

设备身份与家长身份完全分离：家长接口使用 Parent Access Token；设备接口使用独立 Device Access Token。家庭设备管理接口复用 `ParentAuthGuard + FamilyAccessGuard`，设备 `me` 接口使用 `DeviceAuthGuard`。

### 配对初始化

`POST /api/v1/devices/pairing/init`，无需 Access Token。

```json
{
  "display_name": "客厅电视",
  "device_type": "tv",
  "platform": "android",
  "model": "Android TV",
  "app_version": "0.1.0",
  "public_key": {
    "kty": "EC",
    "crv": "P-256",
    "x": "base64url-x",
    "y": "base64url-y"
  }
}
```

- `public_key` 必须是 P-256 EC JWK，坐标 base64url；服务端验证曲线。
- 不接收 family_id/user_id/role/status。
- 创建 pending 设备和 pending 配对；配对码 256-bit 随机，仅返回一次，数据库只存 SHA-256 摘要。
- 默认配对码 5 分钟有效；初始化按 IP 做进程内频率限制。
- 成功 HTTP 201：

```json
{
  "code": 0,
  "message": "success",
  "data": {
    "device_id": "device-uuid",
    "pairing_id": "pairing-uuid",
    "pairing_code": "one-time-code",
    "challenge": "server-random-challenge",
    "expires_at": "2026-11-17T12:05:00.000Z"
  },
  "request_id": "req_xxx"
}
```

### 家长确认配对

`POST /api/v1/devices/pairing/confirm?family_id=<uuid>`，需要家长 Access Token。

权限：`family:manage_content`（ParentAuthGuard + FamilyAccessGuard）。

```json
{ "pairing_code": "one-time-code" }
```

- 校验配对码摘要、未过期、设备仍 pending_pairing、家庭 active、成员 active、家长权限。
- 原子 pending → confirmed，保存 confirmedFamilyId/confirmedByUserId/confirmedAt。
- 同一配对码第二次确认（包括另一个家庭）返回 400，不会重复绑定。
- 成功 HTTP 200：`{device_id, status:"confirmed", expires_at}`。

### 设备凭证交换

`POST /api/v1/devices/pairing/exchange`，无需家长 Token。

```json
{
  "pairing_code": "one-time-code",
  "signature": "base64url-der-ecdsa-signature"
}
```

设备必须用 P-256 私钥对以下 UTF-8 文本做 SHA-256 ECDSA（DER 签名）签名：

```text
studyontv-device-pairing:v1
device_id:<device_id>
pairing_id:<pairing_id>
challenge:<challenge>
expires_at:<expires_at ISO-8601>
```

- 校验 confirmed、未过期、设备 pending、家庭 active、公钥签名。
- 非法签名原子递增 attempt_count；默认最多 10 次。
- 同一事务内 confirmed → exchanged、设备 pending_pairing → active 并写入 family_id/paired_at、创建设备凭证。
- 并发重复交换最多一个成功。
- 未认证交换按 IP 做进程内有界频率限制；超限返回 429 / `42900`。
- 成功 HTTP 200：

```json
{
  "device_id": "device-uuid",
  "access_token": "device-access-jwt",
  "token_type": "Bearer",
  "expires_in": 600,
  "refresh_token": "opaque-device-refresh-token",
  "credential_expires_at": "2026-12-17T12:05:00.000Z"
}
```

### 家庭设备列表

`GET /api/v1/devices?family_id=<uuid>`，家长 Access Token，权限 `family:read`。

返回该家庭 devices（包括 active/revoked 历史），字段：

`device_id`、`display_name`、`device_type`、`platform`、`model`、`app_version`、`status`、`online_status`、`last_seen_at`、`paired_at`。

- `online_status` 由 `last_seen_at` 与配置阈值动态计算（默认 180 秒）；不写入设备生命周期状态。
- 不返回公钥、配对码、Token/摘要。
- 不返回其他家庭设备。

### 设备心跳

`POST /api/v1/devices/me/heartbeat`，Device Access Token。

```json
{ "app_version": "0.1.1" }
```

- device_id 只来自验证后的 Device Access Token，不接受 body 指定。
- 更新 last_seen_at；revoked 设备/撤销凭证返回 401。
- 心跳不能恢复设备；按设备做进程内频率限制。
- 成功返回 `{device_id, last_seen_at}`。

### 设备 Refresh Token 轮换

`POST /api/v1/devices/me/refresh`，不需要旧 Device Access Token。

```json
{ "refresh_token": "opaque-device-refresh-token" }
```

- HMAC-SHA256 摘要查找；独立 `DEVICE_REFRESH_TOKEN_PEPPER`。
- 校验设备 active、家庭 active、凭证 active/未过期。
- 原子消费旧凭证并创建新凭证，返回新 Access/Refresh Token。
- 旧 Refresh Token 重放会撤销该设备全部 active 凭证，返回 401。
- 解绑后旧 refresh 不能换新 token。

### 家长解绑设备

`POST /api/v1/devices/:id/revoke?family_id=<uuid>`，家长 Access Token，权限 `family:manage_content`。

- 设备查询同时匹配 `device.id + family_id`；跨家庭/不存在统一 404。
- 事务内设备 → revoked、active 凭证 → revoked、pending/confirmed 配对 → cancelled；exchanged 历史保留。
- 返回 `{revoked:true, device_id}`；重复解绑幂等。
- 解绑后旧 Access/Refresh Token 立即失效。
- 不提供设备物理删除 API。

### 设备错误与认证边界

| 场景 | HTTP | code |
| --- | --- | --- |
| 未认证/设备 Token 缺失、伪造、过期、凭证撤销、设备 revoked | 401 | 40100 |
| viewer 确认配对/解绑、缺少管理权限 | 403 | 40300 |
| 家庭非成员/不存在、跨家庭设备、设备不存在 | 404 | 40400 |
| 配对码/签名/设备公钥/参数非法、配对过期、重复消费 | 400 | 40000 |
| 初始化/心跳频率超限 | 429 | 42900 |
| 服务端异常 | 500 | 50000 |

家长 Access Token 不能访问设备 `me` 接口；设备 Access Token 不能访问家长家庭接口。配对码、公钥签名、Device Token 原文不得写入日志。

## 初步端点清单

| 模块 | 方法与路径 |
|---|---|
| 登录（已实现） | POST `/auth/wechat-login` |
| 刷新（已实现） | POST `/auth/refresh` |
| 登出（已实现） | POST `/auth/logout` |
| 家庭（已实现） | POST `/families`；GET `/families/current` |
| 孩子（已实现） | POST `/children`；GET `/children`；GET/PATCH `/children/:id` |
| 设备配对（已实现） | POST `/devices/pairing/init`；POST `/devices/pairing/confirm`；POST `/devices/pairing/exchange` |
| 设备管理（已实现基础） | GET `/devices`；POST `/devices/me/heartbeat`；POST `/devices/me/refresh`；POST `/devices/:id/revoke` |
| AI 出题 | POST `/ai/generate-questions`；GET `/ai/jobs/:id` |
| AI 校验 | POST `/ai/validate-questions`；POST `/ai/evaluate-answer` |
| 题库 | `/question-banks`、`/questions` |
| 学习任务 | `/learning-tasks`；POST `/learning-tasks/:id/publish`、`pause`、`resume`、`cancel` |
| 答题 | POST `/answers/submit` |
| 报告 | GET `/reports/overview`；GET `/reports/children/:id` |
| 错题 | GET `/wrong-questions` |

## API 约定

- 业务接口必须执行用户、家庭、学生和设备的资源级授权。
- 写接口定义幂等策略；错误响应使用稳定错误码。
- 分页、排序、筛选、时间格式和时区统一。
- 使用 OpenAPI 描述请求/响应，并维护接口变更记录。
