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

## 初步端点清单

| 模块 | 方法与路径 |
|---|---|
| 登录 | POST `/auth/wechat-login` |
| 刷新 | POST `/auth/refresh` |
| 登出 | POST `/auth/logout` |
| 家庭 | GET/POST `/families`；GET `/families/current` |
| 孩子 | GET/POST/PATCH `/children` |
| 设备配对 | POST `/devices/pairing`；POST `/devices/pairing/confirm` |
| 设备管理 | GET `/devices`；POST `/devices/:id/commands` |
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
