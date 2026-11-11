# StudyOnTV AI 后端

StudyOnTV AI 面向中国大陆家庭，提供「AI 出题 → 题库 → 学习任务 → 多终端答题 → 自动批改 → 学习报告」的闭环。本目录是其后端服务，采用 NestJS + TypeScript 的模块化单体架构，通过 REST + JSON 为微信小程序和 Android TV / 手机 / 平板提供 API。

> 当前阶段：BE-01 工程初始化。工程可以安装、启动、构建、测试，**尚未实现任何业务功能**。产品与技术约束以仓库根目录 `docs/` 下的文档为准。

## 技术栈

| 类别     | 选型                            | 当前版本                                         |
| -------- | ------------------------------- | ------------------------------------------------ |
| 运行时   | Node.js（LTS）                  | 24.21.0（推荐 24 LTS；`engines` 要求 ≥ 22.13.0） |
| 包管理   | npm                             | 11.19.0（`engines` 要求 ≥ 10.9.0）               |
| 框架     | NestJS                          | 12.4.2                                           |
| 语言     | TypeScript                      | 6.0.3（严格模式）                                |
| 测试     | Vitest                          | 4.1.12                                           |
| 代码检查 | ESLint + typescript-eslint      | 10.14.0 / 8.72.2                                 |
| 格式化   | Prettier                        | 3.9.10                                           |
| API 风格 | REST + JSON，全局前缀 `/api/v1` | —                                                |

计划接入但本阶段未安装：PostgreSQL、Redis、BullMQ、微信登录、JWT 认证、AI 模型适配层。版本以 `package.json` 和 `package-lock.json` 为准。

## 环境要求

- Node.js 24 LTS（本工程在 v24.21.0 上完成验证）。`package.json` 的 `engines` 要求 `node >= 22.13.0`。
- npm >= 10.9.0，随 Node.js 安装。
- 如使用 nvm，可执行 `nvm use`（`backend/.nvmrc` 已固定为 24）。

## 安装依赖

```bash
cd backend
npm install
```

## 环境变量

1. 复制模板并按需填写本地值：

   ```bash
   cp .env.example .env
   ```

2. `.env` 已被 `.gitignore` 排除，**禁止提交真实密钥、数据库密码、微信凭据或 AI Key**。仓库中只保留变量名和空值示例 `.env.example`。

3. 本阶段应用只读取以下两个变量（均有默认值）：

   | 变量         | 默认值   | 说明                            |
   | ------------ | -------- | ------------------------------- |
   | `PORT`       | `3000`   | HTTP 监听端口                   |
   | `API_PREFIX` | `api/v1` | 全局 API 前缀（可省略首尾 `/`） |

   其余变量（`DATABASE_URL`、`REDIS_*`、`JWT_*`、`WECHAT_*`、`AI_*`）为后续模块预留，当前不会被读取。

4. **本阶段不会自动加载 `.env` 文件**（Node.js 默认行为）。请在启动时通过进程环境变量传入，例如：

   ```bash
   PORT=3000 API_PREFIX=api/v1 npm run start:dev
   ```

   统一配置模块（含 `.env` 加载与校验）将在后续阶段按技术架构实现。微信、模型等真实凭据当前不需要配置。

## 开发环境启动

```bash
npm run start:dev
```

启动成功后日志会输出监听地址，例如：

```text
[Bootstrap] StudyOnTV AI backend is running at http://localhost:3000/api/v1
[Bootstrap] NODE_ENV=development
```

本阶段没有注册任何业务 Controller，因此访问 `/api/v1` 下的任意路径会返回 NestJS 默认的 `404`，这是预期行为。

其他启动方式：

```bash
npm run start        # 非 watch 模式启动
npm run start:debug  # 调试模式（--debug --watch）
```

## 构建与生产运行

```bash
npm run build        # 编译到 dist/
npm run start:prod   # node dist/main.js
```

构建产物为 ESM（`package.json` 中 `"type": "module"`），入口文件为 `dist/main.js`。

## 测试

```bash
npm test             # 运行单元测试
npm run test:watch   # watch 模式
npm run test:cov     # 运行测试并生成覆盖率报告（coverage/）
npm run test:e2e     # 运行端到端测试（启动真实 Nest 应用）
```

当前测试覆盖：

- `AppModule` 能正常实例化（`src/app.module.spec.ts`）。
- `PORT` / `API_PREFIX` 的默认值、合法值解析与非法值校验（`src/common/config/app-config.spec.ts`）。
- 应用能在 `/api/v1` 前缀下提供路由、且前缀外不可访问（`test/app.e2e-spec.ts`，使用测试专用探针 Controller，不暴露业务接口）。

测试不依赖数据库、Redis、微信凭据或 AI Key。

## 代码检查与格式化

```bash
npm run lint         # ESLint 检查 src/ 与 test/
npm run lint:fix     # 自动修复可修复问题
npm run format       # Prettier 格式化（遵循 .prettierrc / .prettierignore）
npm run format:check # 只检查格式，不写入
```

## 目录结构

```text
backend/
├── src/
│   ├── main.ts                 # 应用入口：创建应用、应用全局配置、监听端口
│   ├── app.module.ts           # 根模块（后续注册各业务模块）
│   ├── app.setup.ts            # 共享 HTTP 配置（全局前缀），供入口与 e2e 复用
│   ├── modules/                # 业务模块（本阶段仅占位目录）
│   │   ├── auth/
│   │   ├── users/
│   │   ├── families/
│   │   ├── children/
│   │   ├── devices/
│   │   ├── device-pairing/
│   │   ├── question-banks/
│   │   ├── questions/
│   │   ├── ai/
│   │   ├── learning-tasks/
│   │   ├── answers/
│   │   ├── reports/
│   │   ├── notifications/
│   │   └── audit/
│   ├── common/                 # 通用能力（本阶段仅 config 有实现）
│   │   ├── auth/
│   │   ├── database/
│   │   ├── errors/
│   │   ├── idempotency/
│   │   ├── logging/
│   │   ├── pagination/
│   │   └── config/             # 运行时配置（PORT、API_PREFIX）
│   └── workers/                # 异步任务（本阶段仅占位目录）
│       ├── ai-generation/
│       └── report-generation/
├── test/                       # 端到端测试
├── .env.example                # 环境变量模板（只含变量名与空值）
├── .gitignore                  # 依赖、构建产物与本地环境文件
├── .nvmrc                      # Node.js 版本
├── eslint.config.mjs           # ESLint flat config
├── nest-cli.json
├── package.json / package-lock.json
├── tsconfig.json / tsconfig.build.json
├── vitest.config.ts / vitest.config.e2e.ts
└── README.md
```

各业务模块目录中的 `.gitkeep` 仅用于保留空目录，不代表模块已实现。

## 当前阶段与未实现功能

本阶段（GitHub Issue [#1](https://github.com/patricolour-debug/StudyOnTV-AI/issues/1)）只完成工程初始化：可运行、可构建、可测试的 NestJS 骨架，`/api/v1` 全局前缀，环境变量模板，代码检查、格式化与测试工具链。

以下功能**明确未实现**，将由后续阶段按技术架构推进：

- 数据库接入与迁移（PostgreSQL）、Redis、BullMQ。
- 微信登录、JWT 签发/刷新/轮换、会话与权限守卫。
- 家庭、孩子、设备注册与扫码配对、设备凭证。
- AI 出题、结构化校验、题库与题目管理。
- 学习任务、答题、自动批改、报告与通知。
- 微信小程序、Android 客户端、管理后台与会员支付。
- 统一响应格式、错误码、分页、请求日志、限流等公共能力（`src/common/` 下仅保留占位目录）。

产品与技术约束请阅读仓库根目录文档：

- [产品需求文档 PRD v1.0](../docs/PRD-v1.0.md)
- [技术架构设计文档](../docs/architecture.md)
- [数据库设计](../docs/database-design.md)
- [API 规范](../docs/api-specification.md)
- [开发计划](../docs/development-plan.md)
- [决策记录](../docs/decisions.md)

## 安全约定

- 仓库只提交 `.env.example`，不提交 `.env`、真实密钥、账号密码或用户隐私数据。
- 日志中不得输出 access token、refresh token、配对码、模型 API Key 等敏感内容。
- 家庭业务数据必须由服务端做归属与权限校验，不能依赖客户端隐藏。
