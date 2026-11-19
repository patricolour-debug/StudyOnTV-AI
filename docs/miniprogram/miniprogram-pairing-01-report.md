# MINIPROGRAM-PAIR-01 开发报告

## 1. 开发分支与基线

- 仓库：`patricolour-debug/StudyOnTV-AI`
- 基线：`main`
- 基线 SHA：`90c680b5ea9824bcd97a1eee7bd0a0c512e69df4`
- 开发分支：`feature/miniprogram-pairing-01`
- 审查修正前 HEAD：`c9413e20428ad079c40d37a44d8db135d8e76f5d`
- 登录/域名修正提交：`87f7bd05f01f143b7b189dac0e77639fae6ab207`
- 本次自动化测试记录对应代码/测试提交：`87f7bd05f01f143b7b189dac0e77639fae6ab207`
- PR 最终 HEAD：`78e52de917c9f2d1dc883bda2c8fb21c5969892d`
- PR：#23（https://github.com/patricolour-debug/StudyOnTV-AI/pull/23）
- PR 状态：**CLOSED / MERGED**
- 合并时间：2026-11-19
- Merge Commit：`2b731937562e9f7d07d451d6d4cf453a8563da3a`
- 合并目标：`main`
- 本次 PAIR-02 文档核查时的 main HEAD：`2b731937562e9f7d07d451d6d4cf453a8563da3a`
- 未修改 `backend/`、Prisma、Android 工程或 DEV-01 配对协议。

## 2. 实际新增文件

**小程序工程/配置**

- `miniprogram/app.ts`
- `miniprogram/app.json`
- `miniprogram/app.wxss`
- `miniprogram/project.config.json`
- `miniprogram/sitemap.json`
- `miniprogram/tsconfig.json`
- `miniprogram/package.json`
- `miniprogram/package-lock.json`
- `miniprogram/.gitignore`

**页面**

- `miniprogram/pages/device-pairing/index.ts`
- `miniprogram/pages/device-pairing/index.wxml`
- `miniprogram/pages/device-pairing/index.wxss`
- `miniprogram/pages/device-pairing/index.json`

**服务/状态/工具**

- `miniprogram/services/api-client.ts`
- `miniprogram/services/auth-service.ts`
- `miniprogram/services/family-service.ts`
- `miniprogram/services/device-pairing-service.ts`
- `miniprogram/services/pairing-flow.ts`
- `miniprogram/utils/storage.ts`
- `miniprogram/utils/validation.ts`
- `miniprogram/utils/permissions.ts`
- `miniprogram/config/environment.ts`
- `miniprogram/types/api.ts`
- `miniprogram/types/auth.ts`
- `miniprogram/types/family.ts`
- `miniprogram/types/device.ts`
- `miniprogram/types/wx.d.ts`

**测试/文档**

- `miniprogram/tests/auth-service.test.ts`
- `miniprogram/tests/pairing-flow.test.ts`
- `miniprogram/tests/helpers.ts`
- `miniprogram/vitest.config.ts`
- `miniprogram/README.md`
- `docs/miniprogram/miniprogram-pairing-01-report.md`

## 3. 页面功能

`pages/device-pairing/index` 覆盖：

- 未登录：微信登录按钮、隐私提示。
- 登录中/家庭加载中：加载状态。
- 无家庭：明确提示当前账号未加入家庭，不开发家庭管理。
- 有家庭：显示家庭列表、角色标签；owner/parent 可选择，viewer 显示不可确认提示。
- 已选家庭：显示家庭名、角色、扫码按钮、切换家庭。
- 扫码成功：先进入二次确认，不立即提交；显示“确认绑定设备？”和家庭名，不伪造设备型号。
- 确认中：按钮防重复、页面 loading。
- 成功：显示 confirmed 和“请返回 Android 设备，等待设备完成安全凭证交换”，明确不等于 Android 已完成 exchange。
- 失败：按 400/401/403/404/429/5xx/网络映射为安全中文提示，不展示后端堆栈、Token 或内部异常。
- 扫码取消：不报错。

## 4. API 对接

| 功能 | 调用 |
| --- | --- |
| 微信登录 | `POST /api/v1/auth/wechat-login`，body `{code}` |
| 家庭列表 | `GET /api/v1/families/current`，Bearer |
| 配对确认 | `POST /api/v1/devices/pairing/confirm?family_id=...`，Bearer，body `{pairing_code}` |
| Token 刷新 | `POST /api/v1/auth/refresh`，body `{refresh_token}` |

API Base URL 由 `config/environment.ts` 提供：

- `develop`：`http://127.0.0.1:3000/api/v1`，用于开发者工具本地联调。
- `trial`/`release`：`RELEASE_API_BASE_URL` 当前为空，必须替换为实际 HTTPS 测试/生产域名；未配置时页面明确报错，不使用示例域名静默运行。

## 5. 认证与安全

- `access_token`/`refresh_token`/过期时间保存在小程序本地存储；不打印 Token。
- 业务请求统一加 `Authorization: Bearer`。
- 401 时只刷新一次，并发 401 共享同一个 Refresh Promise。
- Refresh 成功保存完整新 Token；失败清除登录态并要求重新登录。
- 不实现多设备登录管理。
- 扫码值是原始 `pairing_code`，不是 URL/JSON；校验长度 1–512、字符集 `[A-Za-z0-9_-]`。
- 配对码只保存在 `PairingFlow` 内存中，不写本地永久存储、控制台或第三方。
- 确认按钮在 `flow.confirming` 状态直接返回，防止重复提交。
- 家庭权限服务端最终校验；前端 owner/parent 限制只是交互提示。
- 未在源码中写 AppSecret、真实 AppID、用户/家庭 ID 或 Token。

## 6. 自动化测试结果

执行：

```bash
cd miniprogram
npm install
npm run typecheck
npm test
```

结果：

```text
TypeScript typecheck: 通过（无输出错误）
Vitest:
Test Files  2 passed (2)
Tests       24 passed (24)
```

覆盖：

1. 登录成功并保存完整 Token。
2. 登录失败不写入 Token，并回到 `unauthenticated`。
3. 空家庭列表。
4. owner 家庭可选择。
5. parent 家庭可选择。
6. viewer 不可选择/不可确认。
7. 扫码格式校验（空、空格、斜杠、超长、中文）。
8. 无效配对码不调用后端。
9. 有效扫码只进入确认页，不立即提交。
10. 配对成功。
11. 配对失败的安全错误映射。
12. 401 后刷新并重试。
13. Refresh 失败清除登录态。
14. 并发 401 只刷新一次。
15. 确认按钮防重复提交。
16. 微信登录失败后直接回到 `unauthenticated`。
17. 登录失败后再次点击登录可正常进入家庭加载流程。
18. 登录失败不发起家庭列表请求。
19. 登录成功但家庭列表加载失败仍按家庭错误处理，不误判为登录失败。

测试使用 `FakeTransport`/`FakeAuth`/`FakeFamilies`/`FakePairing`，属于 Mock 测试；不代表真实微信登录或真实设备配对。

### 6.2 SHA 与 CI 对应关系

- **自动化测试历史记录对应提交**：`87f7bd05f01f143b7b189dac0e77639fae6ab207`；24 个 Vitest 测试在该提交上执行通过。
- **PAIR-02 在 main `2b73193` 上重新执行**：小程序 `npm ci`、typecheck、24 个 Vitest 测试通过；后端 `npm test` 258 个测试通过，`npm run build` 通过（详见 `miniprogram-pair-02-integration-readiness.md`）。
- **PR 最终 HEAD**：`78e52de917c9f2d1dc883bda2c8fb21c5969892d`。
- **合并提交**：`2b731937562e9f7d07d451d6d4cf453a8563da3a`。
- **PR 最终 HEAD CI**：
  - Miniprogram CI（success，HEAD `78e52de`）：https://github.com/patricolour-debug/StudyOnTV-AI/actions/runs/44471931684
  - Backend CI（success，HEAD `78e52de`）：https://github.com/patricolour-debug/StudyOnTV-AI/actions/runs/44471931637
- **合并提交后 CI**：Backend CI（success，HEAD `2b73193`）https://github.com/patricolour-debug/StudyOnTV-AI/actions/runs/44472930731；Miniprogram CI 只配置了 `pull_request`，合并提交没有单独运行 Miniprogram CI。

## 6.1 本轮审查修正

- R1-01：`project.config.json` 的 `setting.urlCheck` 恢复为 `true`；README 说明仅本地调试时临时关闭，体验版/生产必须 HTTPS + 合法 request 域名。
- R1-02：`PairingFlow.login()` 将 `wx.login`/后端登录失败与家庭加载失败分离；登录失败回到 `unauthenticated`，不请求家庭列表，用户可直接重试登录。
- R1-03：开发报告更新提交 SHA、24 个测试结果和真实环境未完成说明。

## 7. 微信开发者工具测试

实际执行：

```text
/Applications/wechatwebdevtools.app/Contents/MacOS/cli open \
  --project .../StudyOnTV-AI/miniprogram
✔ open
```

工程已被开发者工具打开；本次 PAIR-02 核查时 CLI `islogin` 返回 `true`，但项目仍使用 `touristappid`，没有真实小程序 AppID。此前执行预览：

```text
✔ Using AppID: touristappid
✖ Uploading
Error: 需要重新登录
```

因此：

- **工程导入/打开：已执行成功。**
- **TypeScript 类型检查：通过。**
- **真实 AppID 的开发者工具编译/页面预览：未完成**；`touristappid` 仅用于本地打开，不能替代真实小程序预览。
- 未将 touristappid 的结果描述为真实小程序编译成功。

## 8. 真实微信/Android 联调状态

| 项目 | 当前状态 |
| --- | --- |
| 小程序代码开发 | 已完成 |
| PR #23 合并 | 已完成（Merge Commit `2b73193`） |
| 自动化测试 | 已有通过记录（24 个 Vitest；PAIR-02 在 main `2b73193` 重新执行通过） |
| 真实微信登录 | 未验收 |
| 开发者工具真实页面预览 | 未验收（项目仍为 touristappid） |
| 真机微信扫码 | 未验收 |
| 后端真实微信登录 | 待环境配置与联调 |
| 配对 confirm 真实联调 | 未完成 |
| Android exchange 真实联调 | 未完成 |
| Android CONNECTED | 未完成 |
| Heartbeat 真实联调 | 未完成 |

| 项目 | 状态 |
| --- | --- |
| 真实微信登录 | 未完成（无登录态、无真实 AppID/后端微信配置） |
| 真实家庭列表 | 未完成（依赖真实登录） |
| 微信开发者工具真实页面预览 | 未完成（开发者工具未登录，预览返回 `需要重新登录`） |
| 微信开发者工具真实页面预览 | 未完成（项目仍为 touristappid，无真实 AppID） |
| 微信开发者工具真实扫码 | 未完成（无真实 AppID/合法域名） |
| 真机微信扫码 | 未完成（无真实 AppID/HTTPS request 域名） |
| 小程序 confirm | 未完成（依赖真实登录/真机扫码） |
| Android exchange → CONNECTED | 未完成（依赖上述真实链路） |
| Heartbeat 验证 | 未完成 |

没有把 Mock 的 confirm 结果描述为真实设备配对成功。

## 9. 缺失前置条件

1. 微信公众平台小程序 AppID 和开发者权限/登录。
2. 微信开发者工具登录。
3. 真实后端微信登录凭据（AppID/AppSecret，只在服务端配置）。
4. 已备案并配置到微信平台的 HTTPS request 合法域名。
5. 可用于测试的专用家庭、用户和设备。
6. 若要完成 Android exchange，需要 Android 设备端与同一后端联调。

## 10. 已知问题与风险

- 小程序 Token 存储在微信本地存储，属于平台提供的能力；没有额外加密层。
- `project.config.json` 默认 `urlCheck: true`；仅本地开发者工具调试 HTTP 时临时在 IDE 中关闭，不得提交关闭配置，体验版/生产必须使用 HTTPS 合法域名。
- 微信登录失败（`wx.login` 或后端登录接口）会回到 `unauthenticated`，保留登录按钮；不会调用家庭列表，也不会暴露原始异常。
- `touristappid` 只能用于本地打开，不能用于真实登录/扫码/发布。
- `RELEASE_API_BASE_URL` 为空是刻意设计，避免提交伪造生产域名；部署前必须配置。
- 没有实现家庭创建/加入；无家庭用户只看到提示。
- 微信开发者工具与真机能力不同，真机扫码、相机权限和 request 域名仍需真机验证。
- 没有实际验证 Android 端二维码（本任务边界是 miniprogram，未修改 Android）。

## 11. 是否具备 MINIPROGRAM-PAIR-01 完成条件

代码开发、类型检查、自动化测试和工程导入已完成。
PR #23 已合并，但真实微信登录、开发者工具真实页面预览、真机扫码、小程序真实 confirm、Android exchange/CONNECTED 和 Heartbeat **仍未完成**，因此不能宣称全链路验收完成。等待真实微信/服务端环境配置后补测；Mock 测试不代表真实配对验收。联调准备状态见 `docs/miniprogram/miniprogram-pair-02-integration-readiness.md`。
