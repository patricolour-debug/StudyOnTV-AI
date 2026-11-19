# DEV-02 Android 设备配对与设备凭证交付报告

## 1. 开发分支与基线

- 基线分支：`main`
- 基线 HEAD SHA：`90c680b5ea9824bcd97a1eee7bd0a0c512e69df4`
- 开发分支：`feature/dev-02-android-device-pairing`
- 实现提交：`0946fbe43005039f19f559cf0e199bb9bcc6c583`
- 未合并到 main，未修改 DEV-01 后端 API/数据库。
- **后续修正：** R1/R2/R3 的安全修正及最新测试结果见
  `docs/dev-02/dev-02-r1-r3-fix-report.md`；本文中关于明文 Token 和内存
  Refresh 状态的旧描述已被该修正取代。

## 2. 文件改动清单

**Android 工程**

- `android/settings.gradle.kts`
- `android/build.gradle.kts`
- `android/gradle.properties`
- `android/gradlew`
- `android/gradlew.bat`
- `android/gradle/wrapper/gradle-wrapper.jar`
- `android/gradle/wrapper/gradle-wrapper.properties`
- `android/app/build.gradle.kts`
- `android/app/proguard-rules.pro`
- `android/app/src/main/AndroidManifest.xml`
- `android/app/src/main/res/values/strings.xml`

**设备客户端**

- `android/app/src/main/java/com/studyontv/ai/device/Base64Url.kt`
- `.../DevicePublicKeyJwk.kt`
- `.../EcPublicKeyCodec.kt`
- `.../DeviceKeyProvider.kt`
- `.../AndroidKeystoreDeviceKeyManager.kt`
- `.../PairingSignature.kt`
- `.../DeviceCredentialStore.kt`
- `.../DeviceApiClient.kt`
- `.../DeviceState.kt`
- `.../DevicePairingRepository.kt`
- `.../DeviceAuthRepository.kt`
- `.../DeviceConfig.kt`
- `.../QrCodeGenerator.kt`
- `.../MainActivity.kt`

**测试/工具**

- `android/app/src/test/java/com/studyontv/ai/device/Base64UrlTest.kt`
- `.../EcPublicKeyCodecTest.kt`
- `.../PairingSignatureTest.kt`
- `.../EcdsaSignatureTest.kt`
- `.../DeviceSignatureVectorTest.kt`
- `.../DeviceStateMachineTest.kt`
- `.../DevicePairingRepositoryTest.kt`
- `.../DeviceAuthRepositoryTest.kt`
- `.../DeviceApiIntegrationTest.kt`
- `.../TestFakes.kt`
- `android/app/src/androidTest/java/com/studyontv/ai/device/AndroidKeystoreDeviceKeyManagerTest.kt`
- `android/tools/device-signature-vector.json`
- `android/tools/verify-device-vector.mjs`
- `android/tools/README.md`
- `android/README.md`
- `.github/workflows/android-ci.yml`

**文档**

- `docs/dev-02/android-inspection-report.md`
- `docs/dev-02/android-device-pairing-report.md`
- `README.md`（Android 目录链接）

未修改 `backend/` 生产代码、DEV-01 DTO/签名协议/Token 结构/issuer/audience/数据库表。

## 3. API 契约映射

| Android 方法 | DEV-01 API | 请求/响应 |
| --- | --- | --- |
| `HttpDeviceApiClient.init` | `POST /devices/pairing/init` | 发送 display_name/device_type/platform/model/app_version/public_key；读取 device_id/pairing_id/pairing_code/challenge/expires_at |
| 二维码 | 本地 | 内容为服务端原始 pairing_code |
| 小程序 | `POST /devices/pairing/confirm` | Android 不调用、不持有家长 Token |
| `exchange` | `POST /devices/pairing/exchange` | pairing_code + DER Base64URL 签名；读取 access/refresh/expires/credential_expires_at |
| `heartbeat` | `POST /devices/me/heartbeat` | Device Bearer；body app_version |
| `refresh` | `POST /devices/me/refresh` | body refresh_token；同时保存新 access/refresh |
| 家长 revoke | `POST /devices/:id/revoke` | Android 只在下一次 401 后清理并进入重新配对 |

## 4. 密钥管理设计

- 使用 `AndroidKeyStore`，别名固定为 `studyontv_device_identity_v1`。
- EC P-256 + `PURPOSE_SIGN` + `DIGEST_SHA256`；私钥不可导出。
- 从 `ECPublicKey.w` 读取坐标，规范化为固定 32 字节无符号大端，Base64URL 无 padding；`x`/`y` 均为 43 字符。
- 签名 `SHA256withECDSA`，输出 DER，Base64URL 无 padding；未转换为 r||s。
- 凭证保存时写入当前公钥 SHA-256 指纹；恢复时校验 Keystore 存在且指纹一致。密钥丢失/不匹配时清理旧凭证并进入 `NEEDS_REPAIRING`，仅重新配对时生成新密钥。
- Access/Refresh Token、过期信息和 Refresh 状态整体使用 Android Keystore AES-256-GCM 加密；私钥不写入 SharedPreferences、数据库、文件或日志。

## 5. 签名协议验证

固定向量 `android/tools/device-signature-vector.json` 已用真实后端验证：

```text
$ node --experimental-strip-types android/tools/verify-device-vector.mjs
DEV-02 signature vector accepted by backend verifyDeviceSignature
```

该向量使用与 Android 相同的 P-256/SHA-256 DER ECDSA + Base64URL 格式，直接调用 `backend/src/modules/devices/device-crypto.ts` 的 `verifyDeviceSignature`，不是 Mock。

真实后端集成测试（JVM 客户端 + 真实 DEV-01 后端 + 真实 PostgreSQL）执行了：

```text
POST /devices/pairing/init          201
POST /devices/pairing/confirm       200（父令牌，测试夹具）
POST /devices/pairing/exchange      200（客户端真实 P-256 签名）
POST /devices/me/heartbeat          200
POST /devices/me/refresh            200（刷新 token 轮换）
POST /devices/:id/revoke            200（父令牌）
POST /devices/me/heartbeat          401（撤销后）
```

集成测试文件为 `DeviceApiIntegrationTest.kt`，需要环境变量
`DEVICE_API_BASE_URL`、`DEVICE_PARENT_TOKEN`、`DEVICE_FAMILY_ID`；未提供时跳过。

## 6. 测试用例与通过数量

环境：JDK 17.0.12、Gradle 8.11.1、AGP 8.7.3、Kotlin 2.0.21、compile/target 35、min 26。

| 检查 | 结果 |
| --- | --- |
| `./gradlew :app:testDebugUnitTest` | ✅ 54 个 JVM 测试（含 1 个真实后端集成测试；无环境时该测试跳过） |
| `./gradlew :app:assembleDebug` | ✅ debug APK 构建成功 |
| `./gradlew :app:assembleDebugAndroidTest` | ✅ 仪器测试 APK 构建成功（未执行，无设备） |
| `node --experimental-strip-types android/tools/verify-device-vector.mjs` | ✅ 后端验签通过 |

JVM 覆盖：

- Base64URL 无 padding、43 字符、32 字节坐标。
- P-256 JWK 坐标转换/前导零规范化。
- 签名原文字段顺序、LF、无尾换行、使用服务端原始 expires_at。
- `SHA256withECDSA` DER + Base64URL 格式和验签。
- 固定签名向量与后端验签。
- `UNPAIRED/PAIRING/WAITING/CONNECTED/REFRESHING/NETWORK/NEEDS_REPAIRING/REVOKED` 状态机合法/非法迁移。
- init、exchange、原子保存、重复 exchange、保存失败、restore 指纹校验。
- heartbeat 成功、网络失败保留凭证、Access 过期刷新、401 刷新重试、refresh 401 清理、网络超时不盲目重放。

没有执行真实 Android Keystore 仪器测试：当前 `adb devices` 无设备、无已创建 AVD；`AndroidKeystoreDeviceKeyManagerTest` 已编译，待真机运行。

## 7. 真机测试结果

**未完成，缺设备。**

- 检查时 `adb devices` 输出为空。
- 未执行：首次配对、扫码确认、凭证保存、App 强制退出恢复、手机重启恢复、断网/恢复、Token 刷新、设备撤销、重新配对。
- 不以“二维码能展示”替代真机/密码学验收；该验收项当前不满足。

## 8. 已知问题

- 没有 Android 16 真机/模拟器，Keystore 持久化、重启恢复、断网恢复、撤销真机验收未完成。
- Token 已由 Keystore AES-256-GCM 加密；备份已禁用并显式排除凭证文件。
- Debug 允许本地 cleartext HTTP；Release 禁止 cleartext 且拒绝非 HTTPS API 地址。
- Refresh 不确定状态已持久化到加密凭证记录；重启后进入恢复/重新配对，不再重放旧 token。
- 最小 UI 只覆盖配对、二维码、用户触发 exchange、心跳/刷新/状态显示，不是完整学习端 UI。
- 未实现小程序确认页面；本任务边界只含 Android。
- Android CI 已新增，但真机测试不在 CI 中。

## 9. 安全风险

- SharedPreferences token 明文存储风险（应用私有，但非硬件加密）。
- HTTP cleartext 仅限本地开发，生产必须 HTTPS；未做证书固定。
- 客户端无法区分“Refresh Token 无效”和“设备 revoked”，两者都表现为 401，只能统一进入 `NEEDS_REPAIRING`。
- 旧 Refresh Token 重放会导致后端撤销设备凭证；客户端已避免同一进程内盲目重放，但跨进程不确定状态仍需后端幂等/状态接口配合。
- 设备密钥丢失后重新配对必须清理旧凭证；已实现，但真机 Keystore 删除/恢复场景未验收。
- 二维码包含短期 pairing_code，不含 Token/私钥；仍需防止截屏/肩窥。

## 10. 后续需要后端配合

- 建议后端提供明确的设备撤销/凭证状态错误码或状态查询（当前只有 401，客户端无法区分 revoked 与 invalid refresh）。
- 建议后端为 refresh 增加幂等键或短期状态查询，以安全处理客户端超时后的不确定结果。
- 如需更强的设备证明，可后续评估 Android Key Attestation；本任务未改变 DEV-01 的 ECDSA 配对协议。
- 生产环境需后端提供 HTTPS、设备配对限流和审计；DEV-01 已有 IP 交换限流，Android 侧不修改。
