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
