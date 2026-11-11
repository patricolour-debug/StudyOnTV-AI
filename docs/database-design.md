# 数据库设计

> 状态：初稿占位。正式表结构、字段类型、索引、约束和 ER 图将在技术架构阶段确定。

## 核心实体（初稿）

- 身份与家庭：`users`、`families`、`family_members`、`children`
- 设备：`devices`、`device_pairings`
- 题库：`question_banks`、`questions`
- 学习：`learning_tasks`、`task_devices`、`task_questions`、`answer_records`、`wrong_questions`
- AI 与运营：`model_configs`、`ai_generation_jobs`、`audit_logs`

## 必须落实的约束

1. 家庭业务数据具备明确的 `family_id` 归属，并建立服务端授权校验。
2. 任务发布时保存题目快照，避免题库变更影响历史任务。
3. 答题提交、任务发布和设备命令具备幂等键或唯一约束。
4. 设备配对 token 仅存储必要的安全摘要，设置过期和一次性消费约束。
5. 为常用查询建立组合索引；敏感数据最小化收集并定义保留周期。

正式设计需补充字段字典、外键、唯一约束、索引、迁移策略和数据删除策略。
