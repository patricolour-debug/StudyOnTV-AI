# StudyOnTV AI 微信小程序：最小设备配对

本工程只实现 Android 设备配对确认，不包含家庭管理、儿童管理、AI 出题、学习任务等业务。

## 当前状态

- 代码已通过 PR #23 合并到 `main`（Merge Commit `2b731937562e9f7d07d451d6d4cf453a8563da3a`）。
- 当前工程使用 `touristappid`，仅用于本地导入/打开，不代表真实小程序 AppID。
- 真实微信登录、真实 AppID 编译预览、真机扫码和 Android exchange 全链路仍未完成；当前处于真实环境联调准备阶段（详见 `../docs/miniprogram/miniprogram-pair-02-integration-readiness.md`）。
- 真实微信登录需要真实 AppID、微信公众平台权限和后端 AppSecret 配置。
- 体验版/正式版必须使用 HTTPS，并在微信公众平台配置 request 合法域名。
- AppSecret 只能保存在后端，不能写入小程序源码、配置或 Git。
- Token 当前保存于微信本地存储，没有额外加密层，这是已知风险；不得将 Mock 测试描述为真实微信联调。


## 导入微信开发者工具

1. 打开微信开发者工具，选择“导入项目”。
2. 项目目录选择本目录 `miniprogram/`。
3. 将 `project.config.json` 中的 `appid` 替换为实际小程序 AppID；当前提交使用 `touristappid`，仅用于本地打开。
4. 在“详情 → 本地设置”中确认已启用 TypeScript 编译（`useCompilerPlugins: ["typescript"]`）。
5. 仓库中的 `project.config.json` 默认 `setting.urlCheck: true`。只在本地开发者工具调试 `http://127.0.0.1` 测试后端时，临时在“详情 → 本地设置”取消“校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书”；不要把这个临时关闭提交到仓库或用于体验版/正式版。
6. 体验版和正式版必须使用 HTTPS，并在微信公众平台配置合法的 request 域名；不得通过关闭域名校验规避平台域名配置。

## API 配置

- `config/environment.ts`
  - `develop` 默认使用 `http://127.0.0.1:3000/api/v1`。
  - 真机通过同一局域网访问时，改成 Mac 的局域网 IP，并确保后端监听可达；微信真机不允许任意 HTTP，开发阶段需要开发者工具/测试域名配置。
  - `trial` / `release` 必须把 `RELEASE_API_BASE_URL` 设置为实际 HTTPS 测试/生产域名；当前为空，未配置时页面会明确报错，不会静默使用示例域名。
- 后端微信登录、家庭和 DEV-01 配对接口必须已部署并配置真实 AppID/AppSecret（AppSecret 只在后端）。
- 微信公众平台需配置 request 合法域名。
- 本地调试使用 HTTP 时仅能临时关闭开发者工具的域名校验；项目默认配置保持 `urlCheck: true`。

## 页面流程

1. 微信登录：`wx.login()` → `POST /auth/wechat-login`。
2. 读取家庭：`GET /families/current`。
3. 选择 owner/parent 家庭；viewer 只能查看，不能确认。
4. 扫码：`wx.scanCode({ onlyFromCamera: true, scanType: ['qrCode'] })`。
5. 二维码值是 Android 端显示的原始 `pairing_code`，不是 URL/JSON；前端进行 1–512 位 `[A-Za-z0-9_-]` 校验。
6. 二次确认后调用 `POST /devices/pairing/confirm?family_id=...`。
7. 成功只表示小程序确认成功；Android 仍需执行 exchange 才能进入 CONNECTED。

## 认证

- Token 保存于小程序本地存储；不写日志。
- 业务请求自动带 `Authorization: Bearer`。
- 401 时只尝试一次 Refresh；并发 401 共享同一个 Refresh Promise。
- Refresh 失败清除登录态并要求重新登录。
- 不把 pairing_code 写入本地永久存储或控制台。

## 自动化测试

```bash
cd miniprogram
npm install
npm run typecheck
npm test
```

测试使用 Vitest，不依赖微信运行时；覆盖登录成功/失败、空家庭、owner/parent/viewer、扫码格式、无效码不发请求、确认成功/失败、401 刷新、Refresh 失败退出、确认防重复。

## 已知限制

- 本仓库没有真实小程序 AppID、微信开发者登录态、微信 AppSecret 或已配置的 HTTPS request 域名，因此无法在本环境完成真实微信登录、真机扫码和 Android exchange 联调。
- 上述能力必须以真实微信环境单独验收，不得用 Mock 结果替代。
