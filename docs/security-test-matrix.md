# 家庭隔离与越权访问安全测试矩阵（SEC-01）

> 范围：当前已实现的后端认证（AUTH-01/02）、家庭访问授权（FAM-01）、孩子档案（CHILD-01）及家庭隔离测试基线。设备、题库、学习任务、答题、报告等尚未实现，不在本矩阵的“已实现”范围；未来模块必须按本文末的规则补齐测试。

## 1. 安全目标与边界

安全边界按以下链路建立：

```text
Access Token（身份）
  + Session 仍 active
  + User 仍 active
  + family_id
  + FamilyMember.status=active
  + Family.status=active
  + 角色权限
  + 资源 family_id 归属（Child 查询/更新同时匹配 familyId）
```

测试必须验证的是现有 `ParentAuthGuard`、`FamilyAccessGuard`、`FamilyAccessService`、`FamiliesService`、`ChildrenService` 的真实行为，不得在测试或 Controller 中另写一套角色/归属判断。

测试分层：

- 无数据库 HTTP E2E：认证 Guard 的固定错误、参数校验等（`test/*.e2e-spec.ts`）。
- 真实 PostgreSQL + HTTP：需要真实 Session、家庭、成员、孩子的组合场景（`test/db/*.db-spec.ts`）。
- 单元测试：Service 查询条件、权限矩阵、错误映射；不能替代真实数据库隔离测试。

## 2. 认证状态矩阵

| 场景 | 期望 | 已有测试 |
| --- | --- | --- |
| 未提供 Access Token 访问家庭接口 | 401 / 40100 | `families.db-spec.ts` > “rejects unauthenticated family requests with 401” |
| 未提供 Access Token 访问孩子接口 | 401 / 40100 | `children.db-spec.ts` > “rejects unauthenticated child requests” |
| 无效/格式错误 JWT | 401 / 40100 | `auth.e2e-spec.ts` > “rejects a malformed JWT”；**SEC-01 新增** `security-family-isolation.db-spec.ts` > “rejects malformed and expired tokens on both family and child endpoints” |
| 伪造签名 JWT | 401 / 40100 | `auth.e2e-spec.ts` > “rejects a JWT signed with another secret” |
| 过期 JWT | 401 / 40100 | `auth.e2e-spec.ts` > “rejects an expired JWT”；**SEC-01 新增** 同上真实 PostgreSQL + HTTP 测试 |
| 错误 issuer/audience/type | 401 / 40100 | `auth.e2e-spec.ts` 对应测试 |
| Session 已撤销后继续使用旧 Access Token | 401 / 40100 | **SEC-01 新增** `security-family-isolation.db-spec.ts` > “rejects both family and child endpoints after the session is revoked” |
| 用户已 disabled 后继续使用旧 Access Token | 401 / 40100 | **SEC-01 新增** `security-family-isolation.db-spec.ts` > “rejects both family and child endpoints after the user is disabled” |
| 正常有效 Session 可继续家庭授权 | 200（或业务正常码） | `families.db-spec.ts` / `children.db-spec.ts` 正常路径；SEC-01 撤销前先验证 200 |

说明：Session 撤销测试使用真实 `RefreshTokenService.logout()` 撤销真实 Session，再以原 Access Token 请求 `GET /families/current?family_id=...` 和 `GET /children?family_id=...`，不是 mock。

## 3. 家庭成员关系矩阵

| 场景 | 期望 | 已有测试 |
| --- | --- | --- |
| 用户 A 查询家庭 B（非成员） | 404 / 40400，不返回家庭信息 | `families.db-spec.ts` > “returns the same 404 for another user's family and a missing family”；SEC-01 非成员组合测试 |
| 用户 A 用家庭 B 的 family_id 查孩子列表 | 404 / 40400 | **SEC-01 新增** `security-family-isolation.db-spec.ts` > “blocks non-members from reading, creating and updating another family and child” |
| 用户 A 用家庭 B 的 family_id 创建孩子 | 404 / 40400，不创建 | 同上 |
| 用户 A 用家庭 B 的 family_id 更新孩子 | 404 / 40400，不修改 | 同上 |
| 用户 A 用家庭 A 的 family_id + 家庭 B 的 child_id 读详情 | 404 / 40400 | 同上；`children.db-spec.ts` > “prevents a member of family A from accessing a family B child” |
| 用户 A 用家庭 A 的 family_id + 家庭 B 的 child_id 更新 | 404 / 40400，数据库不变 | 同上；`children.db-spec.ts` > “prevents same-user cross-family IDOR with family A and child B” |
| 不存在家庭 vs 无权家庭 | 相同 404 状态和消息 | `families.db-spec.ts` > “returns the same 404 for another user's family and a missing family” |

## 4. owner / parent / viewer 权限矩阵

| 操作 | owner | parent | viewer | 测试 |
| --- | --- | --- | --- | --- |
| 查询家庭信息 | 允许 | 允许 | 允许 | `families.db-spec.ts` > “enforces viewer read and denied manage-settings permissions through the guard” |
| 查询孩子列表 | 允许 | 允许 | 允许 | `children.db-spec.ts` > “lets owner and parent create and update children while viewer can only read” |
| 查询孩子详情 | 允许 | 允许 | 允许 | 同上 |
| 创建孩子 | 允许 | 允许 | 403 / 40300 | 同上 |
| 修改孩子 | 允许 | 允许 | 403 / 40300 | 同上 |
| `family:manage_members` | 允许 | 403 / 40300 | 403 / 40300 | `families.db-spec.ts` > “enforces owner, parent and viewer permissions against real memberships” |
| `family:manage_settings` | 允许 | 403 / 40300 | 403 / 40300 | 同上；viewer settings probe |
| 未知角色/未知权限 | 拒绝 | 拒绝 | 拒绝 | `family-permissions.spec.ts` |

权限基线集中定义在 `backend/src/modules/families/family-permissions.ts`；Controller 不得新写 `if (role === 'owner')`。

## 5. 跨家庭资源 IDOR 矩阵

| 场景 | 期望 | 测试 |
| --- | --- | --- |
| 同一用户属于 A/B，A family_id + B child_id 查询 | 404，不返回 B 数据 | `children.db-spec.ts` > “prevents same-user cross-family IDOR with family A and child B” |
| 同一用户 A/B，A family_id + B child_id 更新 | 404，B 的昵称/年级/状态不变 | 同上 |
| 用户 A 属于 A、孩子 B 属于 B（非成员） | 404，不返回/不修改 | **SEC-01 新增** “blocks non-members…” |
| 随机不存在 child_id | 404 / 40400 | `children.db-spec.ts` > “returns 400 for invalid child IDs and 404 for unknown children” |
| 真实存在但属于其他家庭的 child_id | 404 / 40400，与不存在一致 | 同上；SEC-01 非成员测试 |
| Child 列表只含指定家庭 | 只返回该 family_id 的 active 孩子 | `children.db-spec.ts` / `children.service.spec.ts` |
| 归档家庭的孩子不可读 | 404 | **SEC-01 新增** “does not expose or modify children after a member is removed or the family is archived” |
| 已移除成员读孩子 | 404 | 同上 |
| 已 disabled 用户读家庭/孩子 | 401 | **SEC-01 新增** “rejects both family and child endpoints after the user is disabled” |
| 物理删除孩子接口 | 不存在；DELETE 不删除记录 | **SEC-01 新增** “rejects invalid permission metadata and does not physically delete children” |

## 6. family_id 伪造与参数冲突矩阵

| 输入 | 期望 | 测试 |
| --- | --- | --- |
| Body 伪造 `family_id` | 400，创建者/归属不变 | `families.db-spec.ts` > “rejects forged identity...”；`children.db-spec.ts` > “rejects unknown/forged fields...” |
| Body 伪造 `familyId` / `userId` / `role` / `createdByUserId` | 400，业务未执行 | **SEC-01 新增** “rejects camelCase and protected body fields...” |
| Body 伪造 `user_id` / `status` / `created_at` | 400 | `children.db-spec.ts` 现有 forged 测试；`families.db-spec.ts` 现有测试 |
| Query 使用非成员家庭 family_id | 404 | **SEC-01 新增** 非成员组合测试 |
| 路径参数与 query family_id 冲突 | 400 / 40000 | `families.db-spec.ts` > “rejects invalid family IDs and conflicting path/query IDs” |
| 非法/空/数组 family_id | 400 | `children.db-spec.ts` / `families.db-spec.ts` |
| 客户端 role 决定权限 | 不可能；权限来自 FamilyMember | 所有角色矩阵测试 |
| 客户端 userId 决定身份 | 不可能；身份来自 `request.auth.userId` | 所有认证/IDOR 测试 |

## 7. Guard 防御性检查

| 场景 | 期望 | 测试 |
| --- | --- | --- |
| 有 FamilyAccessGuard、无 `@RequireFamilyPermission()` | 403 / 40300 | `families.db-spec.ts` > “requires a valid permission declaration...” |
| `@FamilyAccessOptional()` 但无权限声明 | 403 / 40300 | 同上 |
| 权限 metadata 缺失/非法枚举 | 403 / 40300 | **SEC-01 新增** invalid-permission probe |
| Optional + `family:read` + 无 family_id | 正常 | `families.db-spec.ts` 同上；current 无 family_id 正常测试 |
| 无有效认证身份 | 401 | `families.db-spec.ts` / `children.db-spec.ts` 未登录测试 |
| 非法 family UUID | 400 | `children.db-spec.ts` / `families.db-spec.ts` |
| 不存在/无权家庭 | 404 | family/children 测试 |
| parent 获得 owner 专属权限 | 403 | `families.db-spec.ts` 权限矩阵 |
| viewer 获得内容管理权限 | 403 | `children.db-spec.ts` viewer create/update |

## 8. 错误策略

| HTTP | code | 语义 |
| --- | --- | --- |
| 401 | 40100 | 未认证；Token 缺失/无效/过期；Session 撤销/过期；User disabled |
| 403 | 40300 | 已认证，但角色/权限不足；路由权限声明缺失或非法 |
| 404 | 40400 | 资源不存在，或用户无权获知其存在；家庭/孩子跨租户统一使用 |
| 400 | 40000 | 参数缺失/非法、UUID/年级/状态/昵称非法、family_id 冲突 |
| 500 | 50000 | 服务端异常，不暴露堆栈/SQL |

禁止通过不同 404 消息区分“不存在”和“非成员”，避免家庭/孩子资源枚举。

## 9. 测试文件与执行方式

| 文件 | 类型 | 说明 |
| --- | --- | --- |
| `backend/test/auth.e2e-spec.ts` | HTTP 无数据库 | JWT 缺失/格式/签名/过期/issuer/audience/type |
| `backend/test/db/auth-session.db-spec.ts` | PostgreSQL + HTTP | Session/Refresh Token 轮换、撤销、重放、Guard |
| `backend/test/db/families.db-spec.ts` | PostgreSQL + HTTP | 家庭创建、当前家庭、Guard、权限矩阵、非成员 |
| `backend/test/db/children.db-spec.ts` | PostgreSQL + HTTP | 孩子 CRUD、inactive、跨家庭 IDOR、viewer |
| `backend/test/db/security-family-isolation.db-spec.ts` | PostgreSQL + HTTP | **SEC-01 跨模块基线**：撤销 Session、disabled、非成员组合、伪造 body、archived/removed、非法 metadata、DELETE 边界 |
| `backend/src/modules/children/children.service.spec.ts` | 单元 | Child 查询/更新始终含 id + familyId |
| `backend/src/modules/families/family-access.service.spec.ts` | 单元 | 404/403/400、disabled、查询条件 |
| `backend/src/modules/families/family-permissions.spec.ts` | 单元 | 权限矩阵与未知角色/权限 |

执行：

```bash
cd backend
npm test          # 单元
npm run test:e2e  # 无数据库 HTTP E2E
npm run test:db   # 真实 PostgreSQL + HTTP 安全/集成测试
```

`test/db/*.db-spec.ts` 由 `vitest.config.db.ts` 自动发现，`npm run test:db` 先执行 `prisma migrate deploy` 到 `TEST_DATABASE_URL`。CI 的 PostgreSQL integration tests 步骤执行该命令；测试失败会使 CI 失败，不使用 `continue-on-error`。

## 10. 未来家庭业务模块的强制要求

新增设备、题库、学习任务、答题、报告等家庭业务时，必须：

1. 所有路由使用 `ParentAuthGuard` + `FamilyAccessGuard`，并声明合法 `@RequireFamilyPermission()`。
2. 授权只来自 `request.auth.userId` 与 Guard 验证后的 `request.familyContext`；不接受 body/query 的 userId、role、familyId 作为授权依据。
3. 每条资源查询/更新同时包含 `familyId` 与资源 ID；禁止仅按资源 ID 查询后返回。
4. 非成员/不存在资源统一 404；已认证但权限不足 403；身份/会话无效 401；参数错误 400。
5. 新增角色/权限必须集中更新 `family-permissions.ts` 与本文矩阵。
6. 新增表保留 `family_id` 外键与 `RESTRICT` 删除策略（除非有单独 ADR）。
7. 对每个新资源至少增加：非成员读取、跨家庭读取、跨家庭修改、资源枚举、已移除成员、归档家庭、disabled 用户、真实 PostgreSQL + HTTP 测试。
8. CI 必须自动发现并执行新测试；不得跳过或标记为 expected failure。

> 当前已实现的只有认证、家庭访问授权和孩子档案；本矩阵不声称设备、题库、任务、答题、报告已完成。
