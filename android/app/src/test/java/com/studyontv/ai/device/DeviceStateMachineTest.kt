package com.studyontv.ai.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

class DeviceStateMachineTest {
    @Test
    fun allowsPairingAndConnectedFlow() {
        val machine = DeviceStateMachine()
        machine.transition(DeviceState.PAIRING)
        machine.transition(DeviceState.WAITING_FOR_CONFIRMATION)
        machine.transition(DeviceState.CONNECTED)
        machine.transition(DeviceState.REFRESHING)
        machine.transition(DeviceState.CONNECTED)
        assertEquals(DeviceState.CONNECTED, machine.state.value)
    }

    @Test
    fun rejectsIllegalTransitions() {
        val machine = DeviceStateMachine()
        assertThrows(IllegalStateException::class.java) {
            machine.transition(DeviceState.REFRESHING)
        }
        machine.transition(DeviceState.PAIRING)
        assertThrows(IllegalStateException::class.java) {
            machine.transition(DeviceState.REFRESHING)
        }
    }

    @Test
    fun revokedDeviceCannotBecomeConnected() {
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        machine.transition(DeviceState.REVOKED)
        assertThrows(IllegalStateException::class.java) {
            machine.transition(DeviceState.CONNECTED)
        }
    }
}
