# MINIPROGRAM-PAIR-02 真实微信联调准备报告

## 1. 基线与合并状态

- 仓库：`patricolour-debug/StudyOnTV-AI`
- 基线分支：`main`
- PAIR-02 核查时 main HEAD：`2b731937562e9f7d07d451d6d4cf453a8563da3a`
- PR #23：`MERGED`，合并时间 2026-11-19，Merge Commit `2b731937562e9f7d07d451d6d4cf453a8563da3a`
- PR #23 最终 head：`78e52de917c9f2d1dc883bda2c8fb21c5969892d`
- 小程序工程已确认在 main 中，未重新创建工程。

## 2. 环境状态总表

| 项目 | 状态 | 说明 |
|---|---|---|
| 小程序 AppID | **缺失** | `project.config.json` 仍为 `touristappid`，仅本地导入用 |
| 微信开发者账号 | **已登录（工具侧）/平台权限未核查** | 未提供真实 AppID，无法核查公众平台开发/上传权限 |
| 微信开发者工具 | **已登录** | CLI `islogin` 返回 `login: true` |
| 微信公众平台账号权限 | **未核查** | 无真实 AppID/账号上下文，不能确认开发/上传权限 |
| 后端 HTTPS 域名 | **缺失** | `infrastructure/` 只有本地 PostgreSQL，无反向代理/证书/域名 |
| request 合法域名 | **未配置/无法核查** | 无真实 AppID，无法在微信公众平台核对 |
| 后端 `WECHAT_APP_ID` | **未配置** | `backend/.env` 不存在，进程环境变量未设置 |
| 后端 `WECHAT_APP_SECRET` | **未配置** | 只记录状态，未读取/输出值 |
| 身份加密密钥 | **未配置** | `WECHAT_ID_ENCRYPTION_KEY` / `WECHAT_ID_ENCRYPTION_KEY_ID` 未设置 |
| HMAC Pepper | **未配置** | `WECHAT_ID_HASH_PEPPER` 未设置 |
| 数据库 | **本地配置存在，生产/测试部署未验证** | `infrastructure/docker-compose.yml` 仅本地 PostgreSQL |
| DEV-01 配对 API | **代码可用，HTTPS 部署待验证** | 本阶段未启动真实 HTTPS 联调 |
| Android 设备 | **已连接** | `adb devices` 显示 vivo V2436A；本阶段未做全链路验收 |

> 上表只记录“已配置/未配置”和可观察状态，未读取、未输出任何真实密钥、Token 或 AppSecret。

## 3. 微信小程序侧核查

- `project.config.json` 使用 `touristappid`。
- `setting.urlCheck` 为 `true`。
- `config/environment.ts`：
  - `develop`：`http://127.0.0.1:3000/api/v1`
  - `trial`/`release`：`RELEASE_API_BASE_URL` 为空，未配置时明确报错。
  - 无伪造生产域名、无 AppSecret。
- 开发者工具登录已可用，但项目 AppID 仍为游客 ID，不能代替真实小程序编译/预览。
- 真实微信登录、真实页面预览、真机扫码均未完成。

## 4. 后端微信登录配置核查

已核对：

- `backend/src/modules/auth/auth.controller.ts` 提供：
  - `POST /api/v1/auth/wechat-login`
  - `POST /api/v1/auth/refresh`
- `backend/src/modules/auth/auth.module.ts` 将 `WECHAT_AUTH_PROVIDER` 绑定到 `HttpWechatAuthProvider`。
- `HttpWechatAuthProvider` 实际请求：
  - `https://api.weixin.qq.com/sns/jscode2session`
  - 使用 `WECHAT_APP_ID`、`WECHAT_APP_SECRET`、临时 code。
  - 使用 `AbortSignal.timeout(WECHAT_API_TIMEOUT_MS)`。
  - 注释明确：包含 AppSecret/code 的 URL 不写日志；上游 errmsg/响应正文不传播。
- `AppConfigService` 读取：
  - `WECHAT_APP_ID`
  - `WECHAT_APP_SECRET`
  - `WECHAT_ID_ENCRYPTION_KEY`
  - `WECHAT_ID_ENCRYPTION_KEY_ID`
  - `WECHAT_ID_HASH_PEPPER`
  - `WECHAT_API_TIMEOUT_MS`
- `env.validation.ts`：
  - AppID/Secret 1–128 字符、无空白。
  - 身份加密 key/pepper 为 base64url 32 字节（43 字符）。
  - 两个 key 必须不同，并与父 JWT/Refresh 密钥不同。
  - staging/production 缺少上述 WeChat 配置会启动失败。
  - `WECHAT_API_TIMEOUT_MS` 1000–15000。
- `backend/.env.example` 覆盖上述变量；当前 `backend/.env` 不存在，进程环境变量也全部未设置。

结论：后端代码具备真实微信调用实现，不是只有接口定义；但**当前环境没有可用的微信服务端配置**，也没有已部署的 HTTPS 测试环境。

## 5. HTTPS 与部署核查

- `infrastructure/docker-compose.yml` 只有 PostgreSQL，没有后端服务、Nginx/Traefik 或 TLS 证书配置。
- 未发现可访问的 HTTPS 测试 API 域名。
- `miniprogram/config/environment.ts` 的 trial/release 地址为空，这是刻意的 fail-closed 配置。
- 未启动/部署任何新环境；没有创建虚假域名或伪造证书。
- 真实微信联调不能使用 `127.0.0.1` 作为真机地址。

## 6. 真实联调顺序（R1–R7）

### R1：微信开发者工具准备

1. 使用真实小程序 AppID 导入 `miniprogram/`。
2. 登录微信开发者工具（当前工具登录已可用）。
3. 确认项目编译通过、页面可打开、控制台无运行错误。
4. 保留 `urlCheck: true`；仅本地调试 HTTP 时临时关闭。

### R2：后端真实微信登录

1. 在隔离的测试环境配置 `WECHAT_APP_ID`、`WECHAT_APP_SECRET` 及身份加密/HMAC 配置。
2. 部署可通过 HTTPS 访问的 DEV-01 后端。
3. 小程序执行 `wx.login()`，调用 `POST /api/v1/auth/wechat-login`。
4. 验收用户创建/复用、Access/Refresh Token 返回、日志不泄露敏感信息。

### R3：家庭列表

1. `GET /api/v1/families/current`，Bearer。
2. 验收 owner/parent/viewer 展示与权限。
3. viewer 不允许配对确认。
4. 空家庭显示提示；本阶段不实现家庭创建/加入。

### R4：Android 二维码

1. Android 设备启动配对并显示二维码。
2. 小程序 `wx.scanCode` 扫描原始 `pairing_code`。
3. 校验 1–512 位 `[A-Za-z0-9_-]`。
4. 进入二次确认，不立即提交。

### R5：小程序确认配对

1. `POST /api/v1/devices/pairing/confirm?family_id=...`，Bearer。
2. 验收 owner/parent 成功、viewer 被后端拒绝、无效/过期码被拒绝。
3. 小程序显示 confirmed；**不代表 Android 已 exchange/CONNECTED**。

### R6：Android exchange

1. Android 使用 DEV-01 配对 challenge 和设备私钥签名。
2. 调用 exchange，取得设备 Token 并安全保存。
3. 验收 Android 进入 CONNECTED；小程序不能伪造该状态。
4. 不修改 DEV-01/DEV-02 协议。

### R7：Heartbeat

1. `POST /api/v1/devices/me/heartbeat`，Device Bearer。
2. 验收正常设备成功、撤销设备 401、家庭/设备状态校验正确。

## 7. 当前阻塞项

1. **真实小程序 AppID**：项目仍为 `touristappid`；需要微信公众平台 AppID 与开发权限。
2. **微信公众平台 request 合法域名**：无真实 AppID/域名，无法配置或核查。
3. **后端微信服务端配置**：`backend/.env` 不存在，AppID/AppSecret/加密 key/pepper 均未设置。
4. **HTTPS 测试后端**：没有已部署 HTTPS 域名/证书/反向代理。
5. **测试数据与账号**：需要专用家庭、owner/parent/viewer 账号和 Android 设备绑定同一测试环境。
6. **真实微信登录/扫码**：依赖以上 1–5，尚未执行。

## 8. 本阶段已执行验证

```bash
cd miniprogram
npm ci
npm run typecheck
npm test
# 结果：typecheck 通过；2 个测试文件，24 个 Vitest 测试通过

cd ../backend
npm test
npm run build
# 结果：23 个测试文件、258 个测试通过；nest build 成功
```

说明：

- 以上是本次在 main `2b731937562e9f7d07d451d6d4cf453a8563da3a` 上实际执行的结果。
- Miniprogram 测试是 Vitest，不是 JVM 测试。
- Mock 测试不代表真实微信登录或 Android 配对成功。

## 9. CI 记录

- PR #23 最终 head `78e52de`：
  - Miniprogram CI success：https://github.com/patricolour-debug/StudyOnTV-AI/actions/runs/44471931684
  - Backend CI success：https://github.com/patricolour-debug/StudyOnTV-AI/actions/runs/44471931637
- Merge Commit `2b73193`：
  - Backend CI success：https://github.com/patricolour-debug/StudyOnTV-AI/actions/runs/44472930731
  - Miniprogram CI 仅配置了 `pull_request` 触发，合并提交没有单独运行 Miniprogram CI；不把 PR CI 写成 Merge Commit CI。

## 10. 是否具备真实联调条件

**不具备。** 代码和合并状态已确认，但真实微信 AppID、服务端微信配置、HTTPS 域名和合法 request 域名均未就绪。不得用 Mock 测试代替真实微信登录、扫码、confirm、Android exchange 或 Heartbeat 验收。

## 11. 下一阶段建议

进入 `MINIPROGRAM-PAIR-03` 前先完成：

1. 提供真实小程序 AppID 并确认开发者/上传权限。
2. 配置微信公众平台 request 合法域名。
3. 在隔离测试环境配置后端微信 AppID/AppSecret/身份加密/HMAC 配置。
4. 部署可访问的 HTTPS 测试后端并验证证书。
5. 准备专用家庭、owner/parent/viewer 账号和 Android 设备。
6. 按 R1–R7 顺序执行并分别记录小程序 confirmed、Android CONNECTED、Heartbeat 的结果。
