package com.studyontv.ai.device

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class DeviceState {
    UNPAIRED,
    PAIRING,
    WAITING_FOR_CONFIRMATION,
    CONNECTED,
    REFRESHING,
    NETWORK_UNAVAILABLE,
    CREDENTIAL_EXPIRED,
    REVOKED,
    NEEDS_REPAIRING,
}

/** Single transition gate for all authentication state changes. */
class DeviceStateMachine(initial: DeviceState = DeviceState.UNPAIRED) {
    private val mutable = MutableStateFlow(initial)
    val state: StateFlow<DeviceState> = mutable.asStateFlow()

    fun transition(next: DeviceState) {
        val current = mutable.value
        if (current == next) return
        check(next in ALLOWED[current].orEmpty()) {
            "invalid device state transition: $current -> $next"
        }
        mutable.value = next
    }

    companion object {
        private val ALLOWED: Map<DeviceState, Set<DeviceState>> = mapOf(
            DeviceState.UNPAIRED to setOf(
                DeviceState.PAIRING,
                DeviceState.CONNECTED,
                DeviceState.NEEDS_REPAIRING,
            ),
            DeviceState.PAIRING to setOf(
                DeviceState.WAITING_FOR_CONFIRMATION,
                DeviceState.UNPAIRED,
                DeviceState.NETWORK_UNAVAILABLE,
                DeviceState.NEEDS_REPAIRING,
            ),
            DeviceState.WAITING_FOR_CONFIRMATION to setOf(
                DeviceState.CONNECTED,
                DeviceState.NETWORK_UNAVAILABLE,
                DeviceState.NEEDS_REPAIRING,
                DeviceState.UNPAIRED,
            ),
            DeviceState.CONNECTED to setOf(
                DeviceState.REFRESHING,
                DeviceState.NETWORK_UNAVAILABLE,
                DeviceState.CREDENTIAL_EXPIRED,
                DeviceState.REVOKED,
                DeviceState.NEEDS_REPAIRING,
                DeviceState.UNPAIRED,
            ),
            DeviceState.REFRESHING to setOf(
                DeviceState.CONNECTED,
                DeviceState.NETWORK_UNAVAILABLE,
                DeviceState.CREDENTIAL_EXPIRED,
                DeviceState.REVOKED,
                DeviceState.NEEDS_REPAIRING,
            ),
            DeviceState.NETWORK_UNAVAILABLE to setOf(
                DeviceState.CONNECTED,
                DeviceState.REFRESHING,
                DeviceState.PAIRING,
                DeviceState.NEEDS_REPAIRING,
                DeviceState.UNPAIRED,
            ),
            DeviceState.CREDENTIAL_EXPIRED to setOf(
                DeviceState.REFRESHING,
                DeviceState.REVOKED,
                DeviceState.NEEDS_REPAIRING,
            ),
            DeviceState.REVOKED to setOf(
                DeviceState.NEEDS_REPAIRING,
                DeviceState.UNPAIRED,
            ),
            DeviceState.NEEDS_REPAIRING to setOf(
                DeviceState.PAIRING,
                DeviceState.UNPAIRED,
            ),
        )
    }
}
