package com.studyontv.ai.device

import java.io.IOException
import java.time.Instant

class DeviceRefreshUncertainException : IOException("refresh outcome is unknown")

class DeviceAuthRepository(
    private val credentialStore: DeviceCredentialStore,
    private val api: DeviceApiClient,
    private val stateMachine: DeviceStateMachine,
) {
    private var refreshOutcomeUnknown = false

    suspend fun heartbeat(
        credentials: DeviceCredentials,
        appVersion: String,
    ): DeviceCredentials {
        var current = credentials
        if (current.accessExpiresAtEpochSeconds <= Instant.now().epochSecond + DeviceConfig.ACCESS_TOKEN_REFRESH_SKEW_SECONDS) {
            if (refreshOutcomeUnknown) {
                stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
                throw DeviceRefreshUncertainException()
            }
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
        if (refreshOutcomeUnknown) {
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw DeviceRefreshUncertainException()
        }
        stateMachine.transition(DeviceState.REFRESHING)
        return try {
            val response = api.refresh(credentials.refreshToken)
            val updated = credentials.copy(
                accessToken = response.accessToken,
                refreshToken = response.refreshToken,
                accessExpiresAtEpochSeconds =
                    Instant.now().epochSecond + response.expiresIn,
            )
            credentialStore.save(updated)
            refreshOutcomeUnknown = false
            stateMachine.transition(DeviceState.CONNECTED)
            updated
        } catch (error: DeviceHttpException) {
            if (error.status == 401) {
                credentialStore.clear()
                stateMachine.transition(DeviceState.NEEDS_REPAIRING)
            } else {
                stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            }
            throw error
        } catch (error: IOException) {
            refreshOutcomeUnknown = true
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        }
    }

    private suspend fun heartbeatOnce(
        credentials: DeviceCredentials,
        appVersion: String,
    ): DeviceCredentials {
        try {
            api.heartbeat(credentials.accessToken, appVersion)
            val updated = credentials.copy(
                lastHeartbeatAtEpochSeconds = Instant.now().epochSecond,
            )
            credentialStore.save(updated)
            stateMachine.transition(DeviceState.CONNECTED)
            return updated
        } catch (error: IOException) {
            stateMachine.transition(DeviceState.NETWORK_UNAVAILABLE)
            throw error
        }
    }

    fun resetRefreshUncertainty() {
        refreshOutcomeUnknown = false
    }

    fun clearForRepair() {
        refreshOutcomeUnknown = false
        credentialStore.clear()
        stateMachine.transition(DeviceState.NEEDS_REPAIRING)
    }
}
