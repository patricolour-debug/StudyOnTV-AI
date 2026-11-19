package com.studyontv.ai.device

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.studyontv.ai.BuildConfig
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import java.io.IOException

class MainActivity : ComponentActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var keyProvider: DeviceKeyProvider
    private lateinit var credentialStore: DeviceCredentialStore
    private lateinit var stateMachine: DeviceStateMachine
    private lateinit var pairingRepository: DevicePairingRepository
    private lateinit var authRepository: DeviceAuthRepository
    private lateinit var api: DeviceApiClient
    private var credentials: DeviceCredentials? = null
    private var heartbeatJob: Job? = null
    private var pairing by mutableStateOf<PairingSession?>(null)
    private var message by mutableStateOf<String?>(null)
    private var busy by mutableStateOf(false)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        keyProvider = AndroidKeystoreDeviceKeyManager()
        credentialStore = EncryptedCredentialStore(
            keyValueStore = SharedPreferencesKeyValueStore(applicationContext),
            cipher = AndroidKeystoreAesGcmCipher(),
        )
        stateMachine = DeviceStateMachine()
        api = HttpDeviceApiClient(BuildConfig.API_BASE_URL)
        pairingRepository = DevicePairingRepository(
            keyProvider = keyProvider,
            credentialStore = credentialStore,
            api = api,
            stateMachine = stateMachine,
        )
        authRepository = DeviceAuthRepository(
            credentialStore = credentialStore,
            api = api,
            stateMachine = stateMachine,
        )
        setContent {
            MaterialTheme {
                DeviceScreen(
                    state = stateMachine.state.collectAsState().value,
                    pairing = pairing,
                    message = message,
                    busy = busy,
                    onStartPairing = ::startPairing,
                    onExchange = ::exchangePairing,
                    onHeartbeat = ::sendHeartbeat,
                    onRefresh = ::refreshCredentials,
                )
            }
        }
        lifecycleScope.launch {
            restoreSession()
        }
    }

    override fun onDestroy() {
        heartbeatJob?.cancel()
        scope.cancel()
        super.onDestroy()
    }

    private suspend fun restoreSession() {
        credentials = pairingRepository.restore()
        val current = credentials
        if (current == null) return
        try {
            credentials = authRepository.heartbeat(BuildConfig.VERSION_NAME)
            startHeartbeatLoop()
        } catch (error: DeviceCredentialUnavailableException) {
            message = "设备凭证不可用，需要重新配对"
        } catch (error: IOException) {
            message = "网络不可用，已保留本地设备凭证"
        } catch (error: DeviceHttpException) {
            message = if (error.status == 401) {
                "设备凭证已失效，需要重新配对"
            } else {
                "设备验证暂时失败"
            }
        }
    }

    private fun startPairing() {
        if (busy) return
        scope.launch {
            busy = true
            message = null
            try {
                pairing = pairingRepository.startPairing(
                    displayName = DeviceConfig.DEFAULT_DISPLAY_NAME,
                    deviceType = DeviceConfig.DEFAULT_DEVICE_TYPE,
                    model = Build.MODEL,
                    appVersion = BuildConfig.VERSION_NAME,
                )
            } catch (error: IOException) {
                message = "网络不可用，请稍后重试"
            } catch (error: DeviceHttpException) {
                message = "配对初始化失败"
            } finally {
                busy = false
            }
        }
    }

    private fun exchangePairing() {
        val session = pairing ?: return
        if (busy) return
        scope.launch {
            busy = true
            try {
                credentials = pairingRepository.exchange(session)
                pairing = null
                message = "设备已配对并保存凭证"
                startHeartbeatLoop()
            } catch (error: DeviceHttpException) {
                message = "配对交换失败，请确认小程序已完成确认"
            } catch (error: IOException) {
                message = "网络不可用，配对会话仍保留"
            } catch (error: IllegalStateException) {
                message = "设备凭证保存失败，需要重新配对"
            } finally {
                busy = false
            }
        }
    }

    private fun sendHeartbeat() {
        if (credentials == null || busy) return
        scope.launch {
            busy = true
            try {
                credentials = authRepository.heartbeat(BuildConfig.VERSION_NAME)
                message = "心跳成功"
            } catch (error: DeviceRefreshRecoveryRequiredException) {
                message = "Refresh 状态未确认，需要重新配对"
            } catch (error: DeviceCredentialUnavailableException) {
                message = "设备凭证不可用，需要重新配对"
            } catch (error: IOException) {
                message = "网络不可用，心跳稍后重试"
            } catch (error: DeviceHttpException) {
                message = if (error.status == 401) {
                    "设备已被撤销或凭证失效，需要重新配对"
                } else {
                    "心跳失败"
                }
            } finally {
                busy = false
            }
        }
    }

    private fun refreshCredentials() {
        if (credentials == null || busy) return
        scope.launch {
            busy = true
            try {
                credentials = authRepository.refresh()
                message = "设备凭证已刷新"
            } catch (error: DeviceRefreshRecoveryRequiredException) {
                message = "Refresh 结果无法确认，需要重新配对"
            } catch (error: DeviceCredentialUnavailableException) {
                message = "设备凭证不可用，需要重新配对"
            } catch (error: IOException) {
                message = "网络不可用，设备进入恢复状态"
            } catch (error: DeviceHttpException) {
                message = if (error.status == 401) {
                    "刷新凭证失效，需要重新配对"
                } else {
                    "刷新失败"
                }
            } finally {
                busy = false
            }
        }
    }

    private fun startHeartbeatLoop() {
        heartbeatJob?.cancel()
        if (credentials == null) return
        heartbeatJob = scope.launch {
            while (isActive) {
                delay(DeviceConfig.HEARTBEAT_INTERVAL_MS)
                val current = credentials ?: break
                try {
                    credentials = authRepository.heartbeat(BuildConfig.VERSION_NAME)
                } catch (_: IOException) {
                    if (stateMachine.state.value == DeviceState.NEEDS_REPAIRING) break
                } catch (_: DeviceHttpException) {
                    // 401 after refresh is handled by DeviceAuthRepository.
                    if (stateMachine.state.value == DeviceState.NEEDS_REPAIRING) break
                }
            }
        }
    }
}

@Composable
private fun DeviceScreen(
    state: DeviceState,
    pairing: PairingSession?,
    message: String?,
    busy: Boolean,
    onStartPairing: () -> Unit,
    onExchange: () -> Unit,
    onHeartbeat: () -> Unit,
    onRefresh: () -> Unit,
) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(24.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Text("StudyOnTV 设备配对", style = MaterialTheme.typography.headlineSmall)
        Text("状态：${state.name}", style = MaterialTheme.typography.titleMedium)
        Text(
            "API：${BuildConfig.API_BASE_URL}",
            style = MaterialTheme.typography.bodySmall,
        )
        if (message != null) {
            Text(message, color = MaterialTheme.colorScheme.error)
        }
        Spacer(Modifier.height(4.dp))
        Button(onClick = onStartPairing, enabled = !busy && pairing == null) {
            Text("开始配对")
        }
        if (pairing != null) {
            val bitmap = remember(pairing.pairingCode) {
                QrCodeGenerator.create(pairing.pairingCode)
            }
            Image(
                bitmap = bitmap.asImageBitmap(),
                contentDescription = "设备配对二维码",
                modifier = Modifier.fillMaxWidth().height(280.dp),
            )
            Text("请用家长小程序扫描二维码，或输入下方配对码：")
            SelectionContainer {
                Text(pairing.pairingCode, style = MaterialTheme.typography.titleMedium)
            }
            Button(onClick = onExchange, enabled = !busy) {
                Text("小程序已确认，连接设备")
            }
            Text("配对有效期：${pairing.expiresAt}", style = MaterialTheme.typography.bodySmall)
        }
        if (state == DeviceState.CONNECTED || state == DeviceState.NETWORK_UNAVAILABLE) {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedButton(onClick = onHeartbeat, enabled = !busy) {
                    Text("发送心跳")
                }
                OutlinedButton(onClick = onRefresh, enabled = !busy) {
                    Text("刷新凭证")
                }
            }
        }
        if (state == DeviceState.NEEDS_REPAIRING || state == DeviceState.REVOKED) {
            Text("设备身份或凭证已失效，请重新配对。")
        }
    }
}
