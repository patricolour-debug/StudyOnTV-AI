package com.studyontv.ai.device

import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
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
    fun staleCallerObjectIsIgnoredWhenPersistedRecordIsReady() = runTest {
        val persisted = credentials().copy(
            accessToken = "persisted-access",
            refreshToken = "persisted-refresh",
        )
        val stale = credentials().copy(
            accessToken = "stale-access",
            refreshToken = "stale-refresh",
        )
        val store = InMemoryCredentialStore(persisted)
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val updated = repository.refresh(stale)

        assertEquals("persisted-refresh", api.lastRefreshToken)
        assertEquals("new-refresh-token", updated.refreshToken)
        assertEquals("new-refresh-token", store.value?.refreshToken)
    }

    @Test
    fun staleReadyObjectCannotBypassPersistedInFlightState() = runTest {
        val oldReady = credentials()
        val store = InMemoryCredentialStore(oldReady.copy(refreshState = RefreshState.IN_FLIGHT))
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.refresh(oldReady) }.exceptionOrNull()

        assertTrue(error is DeviceRefreshRecoveryRequiredException)
        assertEquals(0, api.refreshCalls)
        assertEquals(RefreshState.IN_FLIGHT, store.value?.refreshState)
    }

    @Test
    fun heartbeatAfterRefreshTimeoutIsRejectedBeforeNetwork() = runTest {
        val oldReady = credentials()
        val store = InMemoryCredentialStore(oldReady)
        val api = FakeDeviceApi().apply {
            refreshFailure = IOException("timeout")
        }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        runCatching { repository.refresh() }
        val error = runCatching { repository.heartbeat(oldReady, "0.1.0") }.exceptionOrNull()

        assertTrue(error is DeviceRefreshRecoveryRequiredException)
        assertEquals(1, api.refreshCalls)
        assertEquals(0, api.heartbeatCalls)
        assertEquals(RefreshState.IN_FLIGHT, store.value?.refreshState)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun newRepositoryCannotReplayPersistedInFlightToken() = runTest {
        val store = InMemoryCredentialStore(
            credentials().copy(refreshState = RefreshState.IN_FLIGHT),
        )
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val error = runCatching { repository.refresh() }.exceptionOrNull()

        assertTrue(error is DeviceRefreshRecoveryRequiredException)
        assertEquals(0, api.refreshCalls)
        assertEquals(RefreshState.IN_FLIGHT, store.value?.refreshState)
    }

    @Test
    fun refreshAndHeartbeatAreSerializedWithoutOverwritingNewToken() = runTest {
        val store = InMemoryCredentialStore(credentials())
        val gate = CompletableDeferred<Unit>()
        val api = FakeDeviceApi().apply { refreshGate = gate }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val refreshJob = async { repository.refresh() }
        api.refreshStarted.await()
        val heartbeatJob = async { repository.heartbeat("0.1.0") }
        delay(10)
        assertEquals(0, api.heartbeatCalls)

        gate.complete(Unit)
        refreshJob.await()
        val heartbeat = heartbeatJob.await()

        assertEquals(1, api.heartbeatCalls)
        assertEquals("new-access-token", api.lastHeartbeatAccessToken)
        assertEquals(RefreshState.READY, store.value?.refreshState)
        assertEquals(heartbeat.accessToken, store.value?.accessToken)
    }

    @Test
    fun lateHeartbeatSuccessCannotOverwriteInFlightState() = runTest {
        val store = InMemoryCredentialStore(credentials())
        val gate = CompletableDeferred<Unit>()
        val api = FakeDeviceApi().apply { heartbeatGate = gate }
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val heartbeatJob = async {
            runCatching { repository.heartbeat("0.1.0") }.exceptionOrNull()
        }
        api.heartbeatStarted.await()
        // Simulate a different operation persisting IN_FLIGHT while the old
        // heartbeat response is still in transit.
        store.value = store.value!!.copy(refreshState = RefreshState.IN_FLIGHT)
        gate.complete(Unit)

        val error = heartbeatJob.await()

        assertTrue(error is DeviceRefreshRecoveryRequiredException)
        assertEquals(RefreshState.IN_FLIGHT, store.value?.refreshState)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun absentOrUnreadableStoreFailsWithoutNetworkOrFallback() = runTest {
        val absentApi = FakeDeviceApi()
        val absentMachine = DeviceStateMachine(DeviceState.CONNECTED)
        val absent = DeviceAuthRepository(
            InMemoryCredentialStore(),
            absentApi,
            absentMachine,
        )
        assertTrue(runCatching { absent.refresh() }.exceptionOrNull() is DeviceCredentialUnavailableException)
        assertTrue(runCatching { absent.heartbeat("0.1.0") }.exceptionOrNull() is DeviceCredentialUnavailableException)
        assertEquals(0, absentApi.refreshCalls)
        assertEquals(0, absentApi.heartbeatCalls)

        val unreadableApi = FakeDeviceApi()
        val unreadableMachine = DeviceStateMachine(DeviceState.CONNECTED)
        val unreadable = DeviceAuthRepository(
            InMemoryCredentialStore().apply { failLoad = true },
            unreadableApi,
            unreadableMachine,
        )
        assertTrue(runCatching { unreadable.refresh() }.exceptionOrNull() is DeviceCredentialUnavailableException)
        assertTrue(runCatching { unreadable.heartbeat("0.1.0") }.exceptionOrNull() is DeviceCredentialUnavailableException)
        assertEquals(0, unreadableApi.refreshCalls)
        assertEquals(0, unreadableApi.heartbeatCalls)
    }

    @Test
    fun corruptStoreFailsBothOperationsWithoutNetwork() = runTest {
        val store = InMemoryCredentialStore().apply { corrupt = true }
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine(DeviceState.CONNECTED)
        val repository = DeviceAuthRepository(store, api, machine)

        val refreshError = runCatching { repository.refresh() }.exceptionOrNull()
        val heartbeatError = runCatching { repository.heartbeat("0.1.0") }.exceptionOrNull()

        assertTrue(refreshError is DeviceCredentialUnavailableException)
        assertTrue(heartbeatError is DeviceCredentialUnavailableException)
        assertEquals(0, api.refreshCalls)
        assertEquals(0, api.heartbeatCalls)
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
