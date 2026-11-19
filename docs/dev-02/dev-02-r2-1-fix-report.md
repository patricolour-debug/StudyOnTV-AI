# DEV-02-R2.1 修复报告：Refresh 持久化状态强制校验与旧凭证重放防护

## 1. Git 信息

- 分支：`feature/dev-02-android-device-pairing`
- 修复前 HEAD：`e470c717c9897296bcac01326d24b1adb6d75a4e`
- 修复提交：`092c7a56423b6b8192e411a118c9429fe80cedad`
- 后续仅追加本报告/文档提交；最终 PR HEAD 见最终回复。
- PR：#22，保持 OPEN，未合并
- 后端改动：**无**。`backend/` diff 为空。

## 2. 修复前漏洞与触发路径

原 `DeviceAuthRepository.refresh(credentials)` 和 `heartbeat(credentials, ...)` 只检查调用者传入的 `DeviceCredentials.refreshState`：

```kotlin
private fun requireReady(credentials: DeviceCredentials) {
    if (credentials.refreshState != RefreshState.READY) ...
}
```

触发路径：

1. Refresh 开始，持久化记录被写成 `IN_FLIGHT`。
2. `MainActivity` 仍持有旧的 `READY` 对象。
3. Refresh 超时或网络中断，Repository 抛出异常但 Activity 的旧对象还是 `READY`。
4. 用户/心跳循环再次传入旧对象。
5. `requireReady` 只看内存对象，允许再次提交旧 Refresh Token。
6. 后端识别 replay，可能撤销设备凭证。

另外：

- Heartbeat 成功后使用调用者传入的旧对象 `copy(lastHeartbeatAt...)` 保存，可能把持久化的 `IN_FLIGHT` 覆盖回 `READY`。
- Refresh 与 Heartbeat 没有共享互斥锁，存在并发写入。
- 迟到的 Heartbeat 成功回调没有重新读取/校验持久化状态。
- `DeviceCredentialStore.load()` 的失败没有统一在 Repository 层转成安全恢复。

## 3. 修复后的权威状态与状态流转

### 3.1 唯一权威来源

`DeviceAuthRepository` 的 Refresh 和 Heartbeat 现在都：

1. 进入 Repository 级 `Mutex`。
2. 调用 `loadReadyCredential()` 重新读取 `DeviceCredentialStore`。
3. 只接受持久化记录 `refreshState == READY`。
4. 忽略调用者传入的 `DeviceCredentials`（兼容重载保留，但参数不参与判断）。

调用者持有的旧 `READY` 对象不能绕过持久化状态。

`loadReadyCredential()` 处理：

- `Absent`：进入 `UNPAIRED`，抛 `DeviceCredentialUnavailableException`，不发送网络请求。
- `Corrupt`：进入 `NEEDS_REPAIRING`，抛 `DeviceCredentialUnavailableException`，不退回任何内存凭证。
- `IN_FLIGHT` / `RECOVERY_REQUIRED`：进入 `NEEDS_REPAIRING`，抛 `DeviceRefreshRecoveryRequiredException`。
- 设备状态已经是 `NEEDS_REPAIRING`/`REVOKED`/`UNPAIRED`：即使持久化读取到 `READY` 也拒绝操作。

### 3.2 正常 Refresh

```text
Mutex
  → load persisted
  → assert READY
  → persist IN_FLIGHT
  → assert save succeeded
  → POST /devices/me/refresh
  → re-read persisted
  → assert still IN_FLIGHT and same old refresh token
  → persist complete new record: new access + new refresh + READY
  → assert save succeeded
  → report success
```

任何一步失败都不会把旧记录恢复为 `READY`。

### 3.3 超时/网络不确定

- `IOException`：持久化 `IN_FLIGHT` 保留，状态转为 `NEEDS_REPAIRING`，立即禁止 Refresh/Heartbeat，抛原始异常。
- 不再把状态留在 `NETWORK_UNAVAILABLE` 后允许同进程重试。
- App 重启：`DevicePairingRepository.restore()` 读取 `IN_FLIGHT`，持久化为 `RECOVERY_REQUIRED` 并进入 `NEEDS_REPAIRING`，不调用 Refresh。
- 不会自动使用旧 Refresh Token 重试。

### 3.4 成功后本地保存失败

- 新 Token + `READY` 整体保存失败时，持久化记录保持 `IN_FLIGHT`。
- 不报告成功，不进入 `CONNECTED`，抛 `CredentialPersistenceException`。
- 当前进程和重启后都只能进入恢复流程。

### 3.5 明确错误

- Refresh 400/401：清理凭证，进入 `NEEDS_REPAIRING`。
- Refresh 其他 HTTP 状态：持久化为 `RECOVERY_REQUIRED`（保存失败则保持 `IN_FLIGHT`），进入 `NEEDS_REPAIRING`，不重放。
- Heartbeat 401：在同一互斥锁内执行一次 Refresh，再重试一次 Heartbeat；第二次 401 清理凭证并进入恢复。
- Heartbeat 其他 HTTP/网络错误：不写回状态，凭据保持原持久化状态。

## 4. 并发控制与迟到响应

### 4.1 Repository 级互斥

`DeviceAuthRepository` 新增：

```kotlin
private val operationMutex = Mutex()
```

- `refresh()` 与 `heartbeat()` 都通过 `operationMutex.withLock` 执行。
- 同一时间只有一个 Refresh 或 Heartbeat 能读/写凭证。
- Refresh 内部需要 Heartbeat 重试时调用 private `refreshLocked()`，不会重复加锁。
- `clearForRepair()` 也通过同一互斥锁。
- MainActivity 不再直接修改凭证状态；只持有展示用缓存，最终判断由 Repository 执行。

### 4.2 迟到响应

- 网络请求返回后先 `coroutineContext.ensureActive()`。
- Refresh 成功保存前重新读取持久化记录，确认仍是 `IN_FLIGHT` 且 Refresh Token 与请求发起时一致。
- Heartbeat 成功保存前重新读取持久化记录，确认仍是 `READY` 且 Access Token 与请求发起时一致。
- 任一条件不满足：进入 `NEEDS_REPAIRING`，抛 `DeviceRefreshRecoveryRequiredException`，不写入旧状态。
- 旧 Heartbeat 的成功回调无法把 `IN_FLIGHT`/`RECOVERY_REQUIRED` 写回 `READY`。

## 5. MainActivity 调整

- `restoreSession()` 重新读取 Repository 恢复结果，不再从旧内存对象判断。
- `sendHeartbeat()` 调用 `authRepository.heartbeat(appVersion)`，不传旧凭证。
- `refreshCredentials()` 调用 `authRepository.refresh()`，不传旧凭证。
- 心跳循环调用无参版本；如果 Repository 进入 `NEEDS_REPAIRING` 立即停止循环。
- `DeviceRefreshRecoveryRequiredException` 显示明确的“需要重新配对”提示。
- Activity 重建后重新 `restore()`，从持久化记录恢复状态。
- UI 的 busy/按钮禁用只作为辅助，安全判断完全在 Repository。

## 6. 新增测试与结果

### 6.1 R2.1 A-G 对应

| 测试 | 覆盖 |
|---|---|
| `staleCallerObjectIsIgnoredWhenPersistedRecordIsReady` | 旧调用者对象与持久化 READY 不一致时，使用持久化 Refresh Token |
| `staleReadyObjectCannotBypassPersistedInFlightState` | A：旧 READY 对象 + 持久化 IN_FLIGHT，Refresh 0 调用、状态保持 |
| `heartbeatAfterRefreshTimeoutIsRejectedBeforeNetwork` | B：Refresh 超时后旧对象 Heartbeat，0 网络调用，IN_FLIGHT 保持 |
| `newRepositoryCannotReplayPersistedInFlightToken` | C：新 Repository 读取 IN_FLIGHT，禁止旧 Token |
| `processRestartDetectsInFlightInEncryptedStore` | C：加密存储跨 Repository/进程重建识别 IN_FLIGHT |
| `refreshAndHeartbeatAreSerializedWithoutOverwritingNewToken` | D：Refresh 延迟期间 Heartbeat 等待，完成后使用新 Access Token |
| `lateHeartbeatSuccessCannotOverwriteInFlightState` | E：迟到 Heartbeat 成功不能覆盖 IN_FLIGHT |
| `newTokenSaveFailureLeavesInFlightAndDoesNotReportSuccess` | F：新 Token 原子保存失败，旧 IN_FLIGHT 保留、不报告成功 |
| `corruptStoreFailsBothOperationsWithoutNetwork` | G：解密/格式失败，Refresh/Heartbeat 均 0 网络调用，不回退旧对象 |
| `absentOrUnreadableStoreFailsWithoutNetworkOrFallback` | G：记录不存在或读取异常，均 0 网络调用、不回退旧对象 |
| `inFlightSaveFailureDoesNotCallApi` | 发起 Refresh 前本地保存失败，0 Refresh 调用 |
| `timeoutKeepsInFlightAndSecondAttemptIsBlocked` | 超时后第二次 Refresh 被拒绝，网络只 1 次 |
| `inFlightHeartbeatDoesNotCallNetwork` | 持久化 IN_FLIGHT 时 Heartbeat 0 网络调用 |
| `refresh401ClearsCredentialsAndNeedsRepairing` | 明确 401 清理凭证 |
| `refreshAndHeartbeatAreSerialized...` | 串行化与 Token 一致性 |

### 6.2 结果

```text
./gradlew :app:testDebugUnitTest
tests=54 skipped=1 failures=0 errors=0
```

默认无 fixture 时 1 个 `DeviceApiIntegrationTest` 跳过；使用真实 DEV-01 后端 fixture 执行时：

```text
tests=54 skipped=0 failures=0 errors=0
init 201 / confirm 200 / exchange 200 / heartbeat 200 / refresh 200 / revoke 200 / heartbeat 401
```

## 7. 构建与回归

| 检查 | 结果 |
|---|---|
| `./gradlew :app:assembleDebug` | ✅ 成功 |
| `./gradlew :app:assembleRelease -PSTUDYONTV_RELEASE_API_BASE_URL=https://...` | ✅ 成功 |
| `./gradlew :app:assembleDebugAndroidTest` | ✅ 成功 |
| `android/tools/verify-network-config.sh` | ✅ Debug cleartext=true，Release cleartext=false，Release 无 networkSecurityConfig |
| R1 Release HTTP 拒绝 | ✅ 仍按预期失败 |
| R3 AES-GCM/加密存储测试 | ✅ 继续通过 |
| `backend/` diff | ✅ 0 |

## 8. 修改文件

- `android/app/src/main/java/com/studyontv/ai/device/DeviceAuthRepository.kt`
- `android/app/src/main/java/com/studyontv/ai/device/MainActivity.kt`
- `android/app/src/test/java/com/studyontv/ai/device/DeviceAuthRepositoryTest.kt`
- `android/app/src/test/java/com/studyontv/ai/device/TestFakes.kt`
- `docs/dev-02/dev-02-r2-1-fix-report.md`
- `android/README.md`（R2.1 状态说明）
- 未修改 `DeviceCredentialStore.kt` 的实际存储格式；R3 的加密记录继续作为唯一持久化凭证记录。

## 9. 未解决问题与剩余风险

- R4 真机验收不在本任务范围；Android Keystore AES/进程重启真机行为仍需 R4。
- 没有任何后端 Refresh 状态查询接口；结果不确定时只能安全地要求重新配对。
- 崩溃发生在“IN_FLIGHT 已保存、网络请求尚未发出”时会保守地要求重新配对；这是安全优先的预期行为。
- 旧版本明文迁移已完成，但真实旧安装升级仍需 R4 验证。
- 旧 `DeviceCredentials` 兼容重载仍存在；参数被显式忽略，保留只为减少调用方编译破坏。
