# DEV-02 Android 工程现状检查报告

> R1-R3 安全修正已在此后完成，当前实现请以 `docs/dev-02/dev-02-r1-r3-fix-report.md` 为准。

## 1. 基线

- 检查时间：2026-11-18
- 基线分支：`main`
- 实际 HEAD SHA：`90c680b5ea9824bcd97a1eee7bd0a0c512e69df4`
- DEV-01 合并提交：`90c680b5ea9824bcd97a1eee7bd0a0c512e69df4`（与基线 HEAD 一致）
- 开发分支：`feature/dev-02-android-device-pairing`

## 2. 实际工程目录

检查结果：**仓库没有可复用的 Android 工程**。

- `android/` 下只有 `.gitkeep`，没有 `settings.gradle(.kts)`、`build.gradle(.kts)`、`gradlew`、`AndroidManifest.xml`、Kotlin/Java 源码或资源。
- `admin-web/`、`miniprogram/` 同样只有 `.gitkeep`。
- 现有实际代码只有 `backend/`（NestJS）及 `docs/`、`infrastructure/`。

因此不存在可复用的现有网络层、依赖注入、页面入口、登录、设备模块、二维码模块或 Android 测试框架。根据任务书“不得自行创建与现有工程无关的架构”的约束，本任务在 `android/` 内建立**最小可运行 Kotlin + Jetpack Compose 模块**，作为后续 Android 客户端的基础，不修改后端和已有业务模块。

## 3. 当前工具链

| 项 | 实际值 |
| --- | --- |
| JDK | 17.0.12 |
| Gradle | 8.11.1（本地缓存的官方发行版；已生成 wrapper） |
| Android Gradle Plugin | 8.7.3 |
| Kotlin | 2.0.21 |
| Compose Compiler | Kotlin 2.0.21 Compose plugin |
| compileSdk / targetSdk | 35 / 35 |
| minSdk | 26（Android Keystore EC + `java.util.Base64`） |
| Android SDK | 本机 `~/Library/Android/sdk`，platform 35、build-tools 34/35/36/37 |
| 真机 | 当前 `adb devices` 无连接设备 |
| 模拟器 | 本机无已创建 AVD，未执行真机/模拟器验收 |

## 4. 现有文件与可复用模块

实际不存在可复用的 Android 文件。可复用的是后端契约与文档：

- `backend/src/modules/device-pairing/device-pairing.controller.ts`
- `backend/src/modules/device-pairing/device-pairing.service.ts`
- `backend/src/modules/device-pairing/dto/*`
- `backend/src/modules/devices/device-crypto.ts`
- `backend/src/modules/devices/device-token.service.ts`
- `backend/src/modules/devices/device-auth.guard.ts`
- `backend/src/modules/devices/devices.controller.ts`
- `backend/src/modules/devices/devices.service.ts`
- `docs/api-specification.md` 设备章节
- `docs/security-test-matrix.md` 设备章节

## 5. 需要新增的 Android 模块

| 模块 | 文件 | 责任 |
| --- | --- | --- |
| Keystore 身份 | `DeviceKeyProvider.kt`、`AndroidKeystoreDeviceKeyManager.kt`、`EcPublicKeyCodec.kt`、`Base64Url.kt` | P-256 密钥、JWK、DER 签名 |
| 配对协议 | `PairingSignature.kt`、`DevicePairingRepository.kt` | init、二维码内容、签名原文、exchange |
| 凭证存储 | `DeviceCredentialStore.kt` | 原子保存 access/refresh token 与密钥指纹 |
| 设备认证 | `DeviceApiClient.kt`、`DeviceAuthRepository.kt` | heartbeat、refresh、401/网络/服务端错误 |
| 状态机 | `DeviceState.kt` | 统一状态入口 |
| 最小 UI | `MainActivity.kt`、`QrCodeGenerator.kt` | 显示 pairing_code 二维码、用户触发 exchange |
| 测试 | `app/src/test/**`、`app/src/androidTest/**`、`tools/verify-device-vector.mjs` | JVM 单测、Keystore 仪器测试、签名向量后端验证 |

## 6. 依赖与技术风险

- 仓库没有 Android 依赖版本基线；本任务采用当前本机可构建的 AGP 8.7.3 / Kotlin 2.0.21 / Compose BOM 2024.12.01。
- 网络层没有现成框架，使用 `HttpURLConnection`，避免为单个最小模块引入 Retrofit/OkHttp 依赖。
- 本地持久化使用 `SharedPreferences` 保存 **token 和元数据**；私钥始终只在 Android Keystore。`SharedPreferences` 不是硬件加密存储，root/备份风险需在后续安全加固中评估。
- `android:usesCleartextTraffic="true"` 仅用于本地开发/模拟器；生产必须改为 HTTPS 并移除 cleartext 配置。
- 当前没有真机/模拟器，无法执行 Android Keystore 仪器测试、扫码、App 重启、手机重启、断网恢复和撤销真机验收。
- 二维码使用 ZXing `core`，二维码内容为服务端原始 `pairing_code`，不包装自定义 JSON。
- 没有 DEV-01 配对状态查询接口，客户端不轮询、不虚构 status API；exchange 由用户在小程序确认后主动触发。

## 7. Android Keystore 实现方案

- 使用 `AndroidKeyStore` 中稳定别名 `studyontv_device_identity_v1`。
- 生成 EC P-256 密钥对，`PURPOSE_SIGN`、`DIGEST_SHA256`，私钥不可导出。
- 从证书 `PublicKey` 读取 `ECPublicKey.w`，将 `x`、`y` 分别规范化为 32 字节无符号大端，再做 Base64URL（NO_PADDING）。
- 签名使用 `Signature("SHA256withECDSA")`，输出 DER，再 Base64URL（无 padding）；不转换为 r||s。
- 密钥丢失/别名不可用时，`DevicePairingRepository.restore()` 清理旧凭证并进入 `NEEDS_REPAIRING`；重新配对时才允许生成新密钥，绝不复用旧设备凭证。
- 私钥不写 SharedPreferences、数据库、普通文件或日志。

## 8. DEV-01 API 映射

| Android 动作 | DEV-01 API | 契约 |
| --- | --- | --- |
| 初始化配对 | `POST /api/v1/devices/pairing/init` | 只发送 display_name/device_type/platform/model/app_version/public_key；保存 device_id/pairing_id/pairing_code/challenge/expires_at |
| 二维码 | 本地展示 | 内容严格等于服务端 pairing_code |
| 家长确认 | 微信小程序调用 `POST /devices/pairing/confirm` | Android 不调用、不伪造家长 Token |
| 设备交换 | `POST /api/v1/devices/pairing/exchange` | pairing_code + DER Base64URL signature；签名原文使用服务端原样 expires_at |
| 心跳 | `POST /api/v1/devices/me/heartbeat` | Device Bearer；body app_version |
| 刷新 | `POST /api/v1/devices/me/refresh` | body refresh_token；保存新 access/refresh |
| 解绑 | 家长调用 `POST /devices/:id/revoke` | Android 只在下一次 401 后识别并进入重新配对 |

## 9. 结论

Android 工程为空白，本任务建立最小可构建模块；未修改后端契约、数据库或 DEV-01 安全校验。真机验收因无设备暂不能完成，必须在报告中明确记录，不得以“二维码可显示”替代密码学、真实后端交换和撤销处理验收。
