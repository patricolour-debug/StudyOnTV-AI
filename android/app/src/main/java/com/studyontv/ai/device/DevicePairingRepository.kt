package com.studyontv.ai.device

import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.Instant

data class PairingSession(
    val deviceId: String,
    val pairingId: String,
    val pairingCode: String,
    val challenge: String,
    val expiresAt: String,
)

/**
 * Owns init/exchange. It refuses to create a second credential set for one
 * pairing session and only enters CONNECTED after credentials were saved.
 */
class DevicePairingRepository(
    private val keyProvider: DeviceKeyProvider,
    private val credentialStore: DeviceCredentialStore,
    private val api: DeviceApiClient,
    private val stateMachine: DeviceStateMachine,
) {
    private val exchangeMutex = Mutex()
    private var exchangeCompleted = false

    suspend fun startPairing(
        displayName: String,
        deviceType: String,
        model: String?,
        appVersion: String,
    ): PairingSession {
        val loaded = credentialStore.load()
        check(
            loaded !is CredentialLoadResult.Loaded ||
                loaded.credentials.refreshState != RefreshState.READY,
        ) {
            "device is already paired"
        }
        stateMachine.transition(DeviceState.PAIRING)
        val jwk = if (keyProvider.hasKey()) keyProvider.publicJwk() else keyProvider.createFreshKey()
        try {
            val response = api.init(
                PairingInitRequest(
                    displayName = displayName,
                    deviceType = deviceType,
                    model = model,
                    appVersion = appVersion,
                    publicKey = jwk,
                ),
            )
            exchangeCompleted = false
            stateMachine.transition(DeviceState.WAITING_FOR_CONFIRMATION)
            return PairingSession(
                deviceId = response.deviceId,
                pairingId = response.pairingId,
                pairingCode = response.pairingCode,
                challenge = response.challenge,
                expiresAt = response.expiresAt,
            )
        } catch (error: IOException) {
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        } catch (error: DeviceHttpException) {
            stateMachine.transition(DeviceState.UNPAIRED)
            throw error
        } catch (error: RuntimeException) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw error
        }
    }

    suspend fun exchange(session: PairingSession): DeviceCredentials = exchangeMutex.withLock {
        check(!exchangeCompleted) { "pairing exchange already completed" }
        val payload = PairingSignature.build(
            deviceId = session.deviceId,
            pairingId = session.pairingId,
            challenge = session.challenge,
            expiresAtIso = session.expiresAt,
        )
        val signature = keyProvider.sign(payload)
        try {
            val response = api.exchange(session.pairingCode, signature)
            val credentials = DeviceCredentials(
                deviceId = response.deviceId,
                accessToken = response.accessToken,
                refreshToken = response.refreshToken,
                accessExpiresAtEpochSeconds =
                    Instant.now().epochSecond + response.expiresIn,
                credentialExpiresAtEpochSeconds =
                    Instant.parse(response.credentialExpiresAt).epochSecond,
                keyFingerprint = keyProvider.publicJwk().fingerprint(),
                lastHeartbeatAtEpochSeconds = null,
            )
            credentialStore.save(credentials)
            exchangeCompleted = true
            stateMachine.transition(DeviceState.CONNECTED)
            return credentials
        } catch (error: IOException) {
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        } catch (error: DeviceHttpException) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw error
        } catch (error: kotlinx.coroutines.CancellationException) {
            throw error
        } catch (error: Exception) {
            credentialStore.clear()
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw error
        }
    }

    /** Restores identity only when key, fingerprint and refresh state are safe. */
    fun restore(): DeviceCredentials? {
        val loaded = when (val result = credentialStore.load()) {
            CredentialLoadResult.Absent -> null
            CredentialLoadResult.Corrupt -> {
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
                return null
            }
            is CredentialLoadResult.Loaded -> result.credentials
        }
        if (loaded == null) {
            stateMachine.transition(DeviceState.UNPAIRED)
            return null
        }
        if (!keyProvider.hasKey()) {
            credentialStore.clear()
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            return null
        }
        val fingerprint = runCatching { keyProvider.publicJwk().fingerprint() }.getOrNull()
        if (fingerprint != loaded.keyFingerprint) {
            credentialStore.clear()
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            return null
        }
        when (loaded.refreshState) {
            RefreshState.READY -> {
                stateMachine.transition(DeviceState.CONNECTED)
                return loaded
            }
            RefreshState.IN_FLIGHT -> {
                // A process may have died while the refresh response was in
                // flight. Never replay the old token; persist recovery state.
                runCatching {
                    credentialStore.save(
                        loaded.copy(refreshState = RefreshState.RECOVERY_REQUIRED),
                    )
                }
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
                return null
            }
            RefreshState.RECOVERY_REQUIRED -> {
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
                return null
            }
        }
    }
}
