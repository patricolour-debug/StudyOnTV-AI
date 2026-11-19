package com.studyontv.ai.device

import java.io.IOException
import java.time.Instant

class DeviceRefreshRecoveryRequiredException :
    IOException("refresh requires a new secure pairing")

class CredentialPersistenceException(message: String) : IOException(message)

class DeviceAuthRepository(
    private val credentialStore: DeviceCredentialStore,
    private val api: DeviceApiClient,
    private val stateMachine: DeviceStateMachine,
) {
    suspend fun heartbeat(
        credentials: DeviceCredentials,
        appVersion: String,
    ): DeviceCredentials {
        requireReady(credentials)
        var current = credentials
        if (current.accessExpiresAtEpochSeconds <=
            Instant.now().epochSecond + DeviceConfig.ACCESS_TOKEN_REFRESH_SKEW_SECONDS
        ) {
            current = refresh(current)
        }
        return try {
            heartbeatOnce(current, appVersion)
        } catch (error: DeviceHttpException) {
            if (error.status == 401) {
                val refreshed = refresh(current)
                try {
                    heartbeatOnce(refreshed, appVersion)
                } catch (second: DeviceHttpException) {
                    if (second.status == 401) {
                        clearForRepair()
                    }
                    throw second
                }
            } else {
                stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
                throw error
            }
        }
    }

    suspend fun refresh(credentials: DeviceCredentials): DeviceCredentials {
        requireReady(credentials)
        stateMachine.transition(DeviceState.REFRESHING)

        val inFlight = credentials.copy(refreshState = RefreshState.IN_FLIGHT)
        try {
            // Must be durable before the request leaves the device.
            credentialStore.save(inFlight)
        } catch (error: Exception) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw CredentialPersistenceException("unable to persist refresh intent")
        }

        val response = try {
            api.refresh(credentials.refreshToken)
        } catch (error: DeviceHttpException) {
            if (error.status == 400 || error.status == 401) {
                credentialStore.clear()
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            } else {
                // The server may have rotated before an explicit error was
                // rendered. Do not automatically replay the old token.
                markRecoveryRequired(credentials)
            }
            throw error
        } catch (error: IOException) {
            // Timeout/connection loss: keep IN_FLIGHT persisted.
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        }

        val updated = credentials.copy(
            accessToken = response.accessToken,
            refreshToken = response.refreshToken,
            accessExpiresAtEpochSeconds = Instant.now().epochSecond + response.expiresIn,
            refreshState = RefreshState.READY,
        )
        try {
            credentialStore.save(updated)
        } catch (error: Exception) {
            // Never clear IN_FLIGHT or tell callers the refresh succeeded.
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw CredentialPersistenceException("unable to persist refreshed credentials")
        }
        stateMachine.transition(DeviceState.CONNECTED)
        return updated
    }

    private suspend fun heartbeatOnce(
        credentials: DeviceCredentials,
        appVersion: String,
    ): DeviceCredentials {
        requireReady(credentials)
        try {
            api.heartbeat(credentials.accessToken, appVersion)
        } catch (error: IOException) {
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        }
        val updated = credentials.copy(
            lastHeartbeatAtEpochSeconds = Instant.now().epochSecond,
            refreshState = RefreshState.READY,
        )
        try {
            credentialStore.save(updated)
        } catch (error: Exception) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw CredentialPersistenceException("unable to persist heartbeat metadata")
        }
        stateMachine.transition(DeviceState.CONNECTED)
        return updated
    }

    private fun requireReady(credentials: DeviceCredentials) {
        if (credentials.refreshState != RefreshState.READY) {
            stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            throw DeviceRefreshRecoveryRequiredException()
        }
    }

    private fun markRecoveryRequired(credentials: DeviceCredentials) {
        runCatching {
            credentialStore.save(credentials.copy(refreshState = RefreshState.RECOVERY_REQUIRED))
        }
        stateMachine.transition(DeviceState.NEEDS_REPAIRING)
    }

    fun clearForRepair() {
        credentialStore.clear()
        stateMachine.transition(DeviceState.NEEDS_REPAIRING)
    }
}
