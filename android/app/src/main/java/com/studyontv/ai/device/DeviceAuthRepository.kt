package com.studyontv.ai.device

import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import java.time.Instant
import kotlin.coroutines.coroutineContext

class DeviceRefreshRecoveryRequiredException :
    IOException("refresh requires a new secure pairing")

class DeviceCredentialUnavailableException :
    IOException("device credential is unavailable")

class CredentialPersistenceException(message: String) : IOException(message)

/**
 * Refresh and heartbeat are serialized and always re-read the persisted
 * credential record. Caller-held DeviceCredentials are never authoritative.
 */
class DeviceAuthRepository(
    private val credentialStore: DeviceCredentialStore,
    private val api: DeviceApiClient,
    private val stateMachine: DeviceStateMachine,
) {
    private val operationMutex = Mutex()

    suspend fun heartbeat(appVersion: String): DeviceCredentials =
        operationMutex.withLock { heartbeatLocked(appVersion) }

    /** Compatibility overload: the argument is deliberately ignored. */
    suspend fun heartbeat(
        @Suppress("UNUSED_PARAMETER") credentials: DeviceCredentials,
        appVersion: String,
    ): DeviceCredentials = heartbeat(appVersion)

    suspend fun refresh(): DeviceCredentials =
        operationMutex.withLock { refreshLocked() }

    /** Compatibility overload: the argument is deliberately ignored. */
    suspend fun refresh(
        @Suppress("UNUSED_PARAMETER") credentials: DeviceCredentials,
    ): DeviceCredentials = refresh()

    private suspend fun heartbeatLocked(appVersion: String): DeviceCredentials {
        var current = loadReadyCredential()
        if (current.accessExpiresAtEpochSeconds <=
            Instant.now().epochSecond + DeviceConfig.ACCESS_TOKEN_REFRESH_SKEW_SECONDS
        ) {
            current = refreshLocked()
        }
        return try {
            heartbeatOnceLocked(current, appVersion)
        } catch (error: DeviceHttpException) {
            if (error.status != 401) {
                stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
                throw error
            }
            // Explicit 401 from heartbeat: rotate once, then retry once.
            val refreshed = refreshLocked()
            try {
                heartbeatOnceLocked(refreshed, appVersion)
            } catch (second: DeviceHttpException) {
                if (second.status == 401) {
                    clearForRepairLocked()
                }
                throw second
            }
        }
    }

    private suspend fun refreshLocked(): DeviceCredentials {
        val current = loadReadyCredential()
        stateMachine.transition(DeviceState.REFRESHING)

        // Persist intent before the request; the result must never become
        // READY unless a complete new record is saved later.
        val inFlight = current.copy(refreshState = RefreshState.IN_FLIGHT)
        try {
            credentialStore.save(inFlight)
        } catch (_: Exception) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw CredentialPersistenceException("unable to persist refresh intent")
        }

        val response = try {
            api.refresh(current.refreshToken)
        } catch (error: DeviceHttpException) {
            if (error.status == 400 || error.status == 401) {
                credentialStore.clear()
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            } else {
                // The server may have rotated before an explicit error was
                // rendered. Do not automatically replay the old token.
                markRecoveryRequired(current)
            }
            throw error
        } catch (error: IOException) {
            // Timeout/connection loss: keep IN_FLIGHT; current process is now
            // in recovery and cannot refresh or heartbeat again.
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw error
        }

        coroutineContext.ensureActive()
        val persisted = readPersistedCredential()
            ?: throw recoveryAfterStaleWrite()
        if (persisted.refreshState != RefreshState.IN_FLIGHT ||
            persisted.refreshToken != current.refreshToken
        ) {
            throw recoveryAfterStaleWrite()
        }

        val updated = persisted.copy(
            accessToken = response.accessToken,
            refreshToken = response.refreshToken,
            accessExpiresAtEpochSeconds = Instant.now().epochSecond + response.expiresIn,
            refreshState = RefreshState.READY,
        )
        try {
            credentialStore.save(updated)
        } catch (_: Exception) {
            // Persisted record remains IN_FLIGHT. Never report success.
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw CredentialPersistenceException("unable to persist refreshed credentials")
        }
        stateMachine.transition(DeviceState.CONNECTED)
        return updated
    }

    private suspend fun heartbeatOnceLocked(
        credentials: DeviceCredentials,
        appVersion: String,
    ): DeviceCredentials {
        try {
            api.heartbeat(credentials.accessToken, appVersion)
        } catch (error: IOException) {
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        }
        coroutineContext.ensureActive()

        // A late or concurrent write must not let an old heartbeat restore a
        // pending/recovery record to READY.
        val persisted = readPersistedCredential()
            ?: throw recoveryAfterStaleWrite()
        if (persisted.refreshState != RefreshState.READY ||
            persisted.accessToken != credentials.accessToken
        ) {
            throw recoveryAfterStaleWrite()
        }

        val updated = persisted.copy(
            lastHeartbeatAtEpochSeconds = Instant.now().epochSecond,
            refreshState = RefreshState.READY,
        )
        try {
            credentialStore.save(updated)
        } catch (_: Exception) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw CredentialPersistenceException("unable to persist heartbeat metadata")
        }
        stateMachine.transition(DeviceState.CONNECTED)
        return updated
    }

    /** Re-reads storage; caller-held objects are never used for authority. */
    private fun loadReadyCredential(): DeviceCredentials {
        val result = try {
            credentialStore.load()
        } catch (_: Exception) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw DeviceCredentialUnavailableException()
        }
        val credentials = when (result) {
            is CredentialLoadResult.Loaded -> result.credentials
            CredentialLoadResult.Absent -> {
                stateMachine.transition(DeviceState.UNPAIRED)
                throw DeviceCredentialUnavailableException()
            }
            CredentialLoadResult.Corrupt -> {
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
                throw DeviceCredentialUnavailableException()
            }
        }
        if (credentials.refreshState != RefreshState.READY ||
            stateMachine.state.value == DeviceState.NEEDS_REPAIRING ||
            stateMachine.state.value == DeviceState.REVOKED ||
            stateMachine.state.value == DeviceState.UNPAIRED
        ) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw DeviceRefreshRecoveryRequiredException()
        }
        return credentials
    }

    private fun readPersistedCredential(): DeviceCredentials? =
        try {
            when (val result = credentialStore.load()) {
                is CredentialLoadResult.Loaded -> result.credentials
                CredentialLoadResult.Absent, CredentialLoadResult.Corrupt -> null
            }
        } catch (_: Exception) {
            null
        }

    private fun recoveryAfterStaleWrite(): DeviceRefreshRecoveryRequiredException {
        stateMachine.transition(DeviceState.NEEDS_REPAIRING)
        return DeviceRefreshRecoveryRequiredException()
    }

    private fun markRecoveryRequired(credentials: DeviceCredentials) {
        runCatching {
            credentialStore.save(credentials.copy(refreshState = RefreshState.RECOVERY_REQUIRED))
        }
        stateMachine.transition(DeviceState.NEEDS_REPAIRING)
    }

    suspend fun clearForRepair() {
        operationMutex.withLock { clearForRepairLocked() }
    }

    private fun clearForRepairLocked() {
        credentialStore.clear()
        stateMachine.transition(DeviceState.NEEDS_REPAIRING)
    }
}
