package com.studyontv.ai.device

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.IOException

class DeviceAuthRepositoryTest {
    @Test
    fun heartbeatUpdatesLastHeartbeatAndState() = runTest {
        val store = InMemoryCredentialStore(credentials())
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val updated = repository.heartbeat(store.value!!, "0.1.0")

        assertEquals(DeviceState.CONNECTED, machine.state.value)
        assertEquals(1, api.heartbeatCalls)
        assertTrue(updated.lastHeartbeatAtEpochSeconds != null)
        assertTrue(store.value!!.lastHeartbeatAtEpochSeconds != null)
    }

    @Test
    fun networkFailureKeepsExistingCredentials() = runTest {
        val store = InMemoryCredentialStore(credentials())
        val api = FakeDeviceApi().apply {
            heartbeatFailures.addLast(IOException("offline"))
        }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.heartbeat(store.value!!, "0.1.0") }.exceptionOrNull()

        assertTrue(error is IOException)
        assertEquals(DeviceState.NETWORK_UNAVAILABLE, machine.state.value)
        assertEquals(credentials().accessToken, store.value?.accessToken)
    }

    @Test
    fun accessExpiryRefreshesBeforeHeartbeat() = runTest {
        val store = InMemoryCredentialStore(credentials(expiresOffsetSeconds = -1))
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val updated = repository.heartbeat(store.value!!, "0.1.0")

        assertEquals(1, api.refreshCalls)
        assertEquals("new-access-token", updated.accessToken)
        assertEquals("new-refresh-token", updated.refreshToken)
        assertTrue(updated.accessExpiresAtEpochSeconds > 0)
        assertEquals(DeviceState.CONNECTED, machine.state.value)
    }

    @Test
    fun heartbeat401RefreshesThenRetries() = runTest {
        val store = InMemoryCredentialStore(credentials())
        val api = FakeDeviceApi().apply {
            heartbeatFailures.addLast(DeviceHttpException(401, 40100, "unauthorized"))
        }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val updated = repository.heartbeat(store.value!!, "0.1.0")

        assertEquals(1, api.refreshCalls)
        assertEquals(2, api.heartbeatCalls)
        assertEquals("new-access-token", updated.accessToken)
        assertEquals(DeviceState.CONNECTED, machine.state.value)
    }

    @Test
    fun refresh401ClearsCredentialsAndNeedsRepairing() = runTest {
        val store = InMemoryCredentialStore(credentials())
        val api = FakeDeviceApi().apply {
            refreshFailure = DeviceHttpException(401, 40100, "unauthorized")
        }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.refresh(store.value!!) }.exceptionOrNull()

        assertTrue(error is DeviceHttpException)
        assertNull(store.value)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun inFlightIsPersistedBeforeRequest() = runTest {
        val original = credentials()
        val store = InMemoryCredentialStore(original)
        var observed: RefreshState? = null
        val api = FakeDeviceApi().apply {
            onRefresh = { observed = store.value?.refreshState }
        }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        repository.refresh(original)

        assertEquals(RefreshState.IN_FLIGHT, observed)
        assertEquals(RefreshState.READY, store.value?.refreshState)
    }

    @Test
    fun inFlightSaveFailureDoesNotCallApi() = runTest {
        val original = credentials()
        val store = InMemoryCredentialStore(original).apply { failSave = true }
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.refresh(original) }.exceptionOrNull()

        assertTrue(error is CredentialPersistenceException)
        assertEquals(0, api.refreshCalls)
        assertEquals(original, store.value)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun newTokenSaveFailureLeavesInFlightAndDoesNotReportSuccess() = runTest {
        val original = credentials()
        val store = InMemoryCredentialStore(original).apply { failSaveAt = 2 }
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.refresh(original) }.exceptionOrNull()

        assertTrue(error is CredentialPersistenceException)
        assertEquals(1, api.refreshCalls)
        assertEquals(RefreshState.IN_FLIGHT, store.value?.refreshState)
        assertEquals("access-token", store.value?.accessToken)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun timeoutKeepsInFlightAndSecondAttemptIsBlocked() = runTest {
        val original = credentials()
        val store = InMemoryCredentialStore(original)
        val api = FakeDeviceApi().apply {
            refreshFailure = IOException("timeout")
        }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val first = runCatching { repository.refresh(original) }.exceptionOrNull()
        val second = runCatching { repository.refresh(store.value!!) }.exceptionOrNull()

        assertTrue(first is IOException)
        assertTrue(second is DeviceRefreshRecoveryRequiredException)
        assertEquals(1, api.refreshCalls)
        assertEquals(RefreshState.IN_FLIGHT, store.value?.refreshState)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun inFlightHeartbeatDoesNotCallNetwork() = runTest {
        val inFlight = credentials().copy(refreshState = RefreshState.IN_FLIGHT)
        val store = InMemoryCredentialStore(inFlight)
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.heartbeat(inFlight, "0.1.0") }.exceptionOrNull()

        assertTrue(error is DeviceRefreshRecoveryRequiredException)
        assertEquals(0, api.heartbeatCalls)
        assertEquals(0, api.refreshCalls)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun recoveryRequiredStateBlocksRefresh() = runTest {
        val recovery = credentials().copy(refreshState = RefreshState.RECOVERY_REQUIRED)
        val store = InMemoryCredentialStore(recovery)
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.NEEDS_REPAIRING)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.refresh(recovery) }.exceptionOrNull()

        assertTrue(error is DeviceRefreshRecoveryRequiredException)
        assertEquals(0, api.refreshCalls)
    }
}
