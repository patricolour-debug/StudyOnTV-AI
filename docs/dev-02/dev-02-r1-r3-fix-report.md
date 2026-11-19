# DEV-02-R1～R3 安全修正报告

> R2.1 的持久化状态强制校验见 `docs/dev-02/dev-02-r2-1-fix-report.md`；本文的 46 测试为 R1-R3 当时结果。

## 1. 修正前后 Git SHA

- 修正开始前 HEAD：`b063b3881ca032d577c3fe2097db57c27f5ec471`
- 修正分支：`feature/dev-02-android-device-pairing`
- 代码修正提交：`2ef3a62`（本报告随后的文档提交会更新 PR HEAD，最终 SHA 见最终回复）。
- 未修改 `backend/`，未修改 DEV-01 API、DTO、签名协议、JWT issuer/audience 或数据库。

## 2. R1：Debug / Release 网络安全隔离

### 实际修改

- `android/app/src/main/AndroidManifest.xml`
  - 主 Manifest 显式 `android:usesCleartextTraffic="false"`。
  - 增加备份排除配置。
- `android/app/src/debug/AndroidManifest.xml`
  - Debug 专属覆盖 `usesCleartextTraffic="true"`，并引用 Debug 专属 `network_security_config`。
- `android/app/src/release/AndroidManifest.xml`
  - Release 显式 `usesCleartextTraffic="false"`。
- `android/app/src/debug/res/xml/network_security_config.xml`
  - 仅 Debug 允许 cleartext；Release 不引用该配置。
- `android/app/build.gradle.kts`
  - Debug API 地址使用 `STUDYONTV_DEBUG_API_BASE_URL`（或旧 `STUDYONTV_API_BASE_URL`），默认 `http://10.0.2.2:3000/api/v1`。
  - Release API 地址使用 `STUDYONTV_RELEASE_API_BASE_URL`，默认占位 HTTPS 地址。
  - Release API 地址不以 `https://` 开头时，Gradle 配置阶段直接失败。
- `.github/workflows/android-ci.yml`
  - 构建 Debug、创建 Release HTTPS 构建、检查合并 Manifest、验证 Release HTTP 配置必须失败。

### 验证证据

已实际执行：

```text
./gradlew :app:assembleDebug
BUILD SUCCESSFUL

./gradlew :app:assembleRelease \
  -PSTUDYONTV_RELEASE_API_BASE_URL=https://api.example.test/api/v1
BUILD SUCCESSFUL

./gradlew :app:assembleRelease \
  -PSTUDYONTV_RELEASE_API_BASE_URL=http://127.0.0.1:3000/api/v1
FAILURE: STUDYONTV_RELEASE_API_BASE_URL must use HTTPS
```

合并 Manifest 检查：

```text
debug:   android:usesCleartextTraffic="true"
         android:networkSecurityConfig="@xml/network_security_config"
release: android:usesCleartextTraffic="false"
         （无 networkSecurityConfig 引用）
```

`android/tools/verify-network-config.sh` 对合并后的 Debug/Release Manifest 做自动断言，已通过。

未添加 TrustManager、HostnameVerifier 或任何关闭 TLS 校验的代码。

## 3. R3：AES-GCM 加密存储

### 实际修改

- `CredentialCipher.kt`
  - `AesGcmCodec`：AES/GCM/NoPadding、128-bit tag、12 字节随机 IV。
- `AndroidKeystoreAesGcmCipher.kt`
  - Android Keystore AES-256 密钥，别名 `studyontv_device_credentials_aes_v1`，不可导出。
  - 加密时创建/读取 KeyStore key；解密时只读取现有 key，缺失时安全失败，不自动重建。
- `CredentialRecordCodec.kt`
  - 完整凭证记录 JSON：device_id、access_token、refresh_token、access_expiry、credential_expiry、key_fingerprint、refresh_state、last_heartbeat。
  - 外层加密记录：`version`、`iv`、`ciphertext`（Base64URL）。
- `DeviceCredentialStore.kt`
  - 新 `EncryptedCredentialStore`：Token + RefreshState 作为一个逻辑记录整体加密、一次性写入。
  - `CredentialLoadResult`：`Absent` / `Loaded` / `Corrupt`；解密失败不退回明文。
  - 旧明文 key 迁移：读取旧 key → 加密写入 → 读回并 GCM 验证 → 确认一致后删除旧 key。
- `KeyValueStore.kt`
  - SharedPreferences 单次 `commit()`，支持一次写入加密记录并删除旧明文 key。
- `MainActivity.kt`
  - 使用 `EncryptedCredentialStore(SharedPreferencesKeyValueStore, AndroidKeystoreAesGcmCipher)`。
- `AndroidManifest.xml` + `res/xml/backup_rules.xml` + `res/xml/data_extraction_rules.xml`
  - `allowBackup=false`，并显式排除凭证 SharedPreferences 文件。

### 存储格式与原子性

逻辑记录（加密前）：

```json
{
  "device_id": "...",
  "access_token": "...",
  "refresh_token": "...",
  "access_expires_at": 0,
  "credential_expires_at": 0,
  "key_fingerprint": "...",
  "refresh_state": "READY|IN_FLIGHT|RECOVERY_REQUIRED",
  "last_heartbeat_at": 0
}
```

持久化格式：

```json
{"version":1,"iv":"base64url","ciphertext":"base64url"}
```

- 每次加密由 Cipher 生成新的随机 IV，不复用。
- 解密使用 GCM 认证标签；篡改 IV/密文、错误密钥、缺失 Keystore key 都返回 `Corrupt`/异常。
- 凭证记录只有一个 SharedPreferences key，`commit()` 一次性更新；不会出现 Token 与状态分离写入。
- 保存失败保留旧完整记录；不先清除 `IN_FLIGHT` 再写新 Token。
- 不存在解密失败后读取明文的回退路径。

### 旧明文迁移

旧实现（DEV-02 首版）使用 `studyontv_device_credentials` 的多个明文 key。已实现迁移且测试覆盖：

1. 读取旧 key。
2. 用 Keystore AES-GCM 加密并写入新记录。
3. 读回、解密、校验记录一致。
4. 只有校验成功后才删除旧 key。
5. 迁移写入失败时保留旧数据并返回 `Corrupt`，不使用明文凭证。
6. 旧存储没有 RefreshState：迁移时 access token 仍有效则标记 `READY`；access token 已过期则保守标记 `RECOVERY_REQUIRED`，避免直接重放旧 Refresh Token。

## 4. R2：Refresh 状态持久化

### 状态机

`RefreshState` 持久化在加密凭证记录中：

- `READY`：允许 Refresh。
- `IN_FLIGHT`：已持久化“准备提交 Refresh”，结果未确认。
- `RECOVERY_REQUIRED`：结果无法安全确认，禁止 Refresh，要求重新配对。

### 发起 Refresh

1. 要求当前记录为 `READY`。
2. 构造 `IN_FLIGHT` 记录。
3. 通过加密存储 `commit()` 持久化；失败则不发送网络请求。
4. 持久化成功后才调用 `/devices/me/refresh`。

### 成功

1. 校验响应字段。
2. 构造新 Access/Refresh Token + `READY` 的完整记录。
3. 一次加密保存。
4. 保存成功后才返回成功并进入 `CONNECTED`。
5. 保存失败不清除旧记录的 `IN_FLIGHT`，不报告成功。

### 不确定/失败

- IOException/超时/连接中断/响应读取失败：保留持久化的 `IN_FLIGHT`，进入 `NETWORK_UNAVAILABLE`，不自动重放。
- App 重启：`DevicePairingRepository.restore()` 读取到 `IN_FLIGHT` 时，将状态持久化为 `RECOVERY_REQUIRED` 并进入 `NEEDS_REPAIRING`；不调用 Refresh API。
- `RECOVERY_REQUIRED`：直接阻止 Refresh，要求重新配对。
- 明确 400/401：清理凭证并进入 `NEEDS_REPAIRING`。
- 明确 5xx/429：标记 `RECOVERY_REQUIRED`，不自动重放旧 token。
- 已不存在 `refreshOutcomeUnknown` 内存变量。

## 5. 新增/更新测试清单

| 测试 | 覆盖 | 结果 |
| --- | --- | --- |
| `AesGcmCodecTest` | AES-GCM 正常、随机 IV、篡改密文/IV、错误 key | ✅ 5 |
| `EncryptedCredentialStoreTest` | 加密记录、随机 IV、篡改、缺失 key、原子保存失败、旧明文迁移、过期旧数据、失败保留旧数据、clear | ✅ 12 |
| `DeviceAuthRepositoryTest` | IN_FLIGHT 先持久化、保存失败不发请求、成功保存 READY、超时保留 IN_FLIGHT、重启阻断、401、网络失败、保存新 Token 失败、IN_FLIGHT heartbeat 阻断 | ✅ 11 |
| `DevicePairingRepositoryTest` | restore IN_FLIGHT→RECOVERY、Corrupt→NEEDS、加密存储跨进程重启、密钥指纹、正常配对 | ✅ 7 |
| 原有 crypto/state/API 测试 | Base64URL、JWK、签名原文、DER、向量、状态机、真实后端集成 | ✅ 原有测试继续通过 |
| `AndroidKeystoreDeviceKeyManagerTest` | Keystore 私钥/签名（仪器） | 编译，未执行（R4 真机范围） |
| `AndroidKeystoreAesGcmCipherTest` | Keystore AES 加解密、IV、篡改、删 key 失败（仪器） | 编译，未执行（R4 真机范围） |

本地完整结果：**46 个 JVM 测试，1 个真实后端集成测试在无 fixture 时跳过；有 fixture 时全部通过。**
实际执行结果：`tests=46 skipped=1 failures=0 errors=0`（默认无 fixture）；真实后端集成测试单独执行通过。

### 联合场景覆盖

- A 正常 Refresh：READY → IN_FLIGHT（先持久化）→ 新 Token + READY 原子保存。
- B 响应丢失/重启：IN_FLIGHT 持久化 → 超时 → 重建仓库读取 → RECOVERY_REQUIRED/NEEDS_REPAIRING，无 Refresh 调用。
- C 新 Token 保存失败：旧记录保持 IN_FLIGHT，抛 `CredentialPersistenceException`，不会进入 CONNECTED。
- D 密文损坏/Key 不可用：`CredentialLoadResult.Corrupt`，不使用旧 Token，不退回明文。

## 6. 构建与 Manifest 验证

- Debug HTTP：成功。
- Release HTTPS：成功。
- Release HTTP：按预期失败。
- Debug 合并 Manifest：cleartext=true + debug networkSecurityConfig。
- Release 合并 Manifest：cleartext=false，无 networkSecurityConfig。
- 未新增 TLS 绕过逻辑。
- Android 16 真机验收不在 R1-R3 范围（R4 单独执行），本轮未声称完成。

## 7. 未解决问题与剩余风险

- TrustManager/证书固定未实施；生产 HTTPS 仍依赖系统 CA，但未放宽任何 TLS 校验。
- Token 加密记录依赖 Android Keystore；设备恢复/迁移到新设备时 AES key 不存在会安全失败并要求重新配对，这是预期行为。
- 旧明文迁移只在 App 首次读取时执行；若迁移失败，保留旧数据但拒绝使用，需排查/重新配对。
- 真机 Keystore AES/加密存储、进程重启、手机重启未在 R4 前执行。
- 后端无 Refresh 结果查询接口；客户端安全策略是“不确定即恢复/重新配对”，可能产生比后端实际状态更保守的重新配对要求。

## 8. 后端与协议声明

- **未修改 `backend/` 任何代码。**
- **未修改 Prisma Schema、Migration、DEV-01 API、DTO、签名原文、JWT issuer/audience 或 Refresh rotation 规则。**
- 未新增后端状态查询接口。
