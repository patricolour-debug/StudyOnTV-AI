package com.studyontv.ai.device

import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DevicePairingRepositoryTest {
    @Test
    fun initializesAndExchangesOnceThenSavesCredentialsAtomically() = runTest {
        val keyProvider = FakeKeyProvider()
        val store = InMemoryCredentialStore()
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(keyProvider, store, api, machine)

        val session = repository.startPairing("TV", "tv", "Model", "0.1.0")
        assertEquals(DeviceState.WAITING_FOR_CONFIRMATION, machine.state.value)
        assertEquals(FakeDeviceApi.PAIRING_ID, session.pairingId)
        assertEquals("pairing-code", session.pairingCode)

        val credentials = repository.exchange(session)

        assertEquals(DeviceState.CONNECTED, machine.state.value)
        assertEquals(FakeDeviceApi.DEVICE_ID, credentials.deviceId)
        assertNotNull(store.value)
        assertEquals(1, api.exchangeCalls)
        assertEquals(
            PairingSignature.build(
                FakeDeviceApi.DEVICE_ID,
                FakeDeviceApi.PAIRING_ID,
                "challenge",
                FakeDeviceApi.EXPIRES_AT,
            ),
            keyProvider.lastPayload,
        )
        assertEquals(1, store.saveCount)

        val second = runCatching { repository.exchange(session) }.exceptionOrNull()
        assertTrue(second is IllegalStateException)
    }

    @Test
    fun saveFailureNeverEntersConnectedAndClearsStoredCredentials() = runTest {
        val keyProvider = FakeKeyProvider()
        val store = InMemoryCredentialStore().apply { failSave = true }
        val api = FakeDeviceApi()
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(keyProvider, store, api, machine)

        val session = repository.startPairing("TV", "tv", null, "0.1.0")
        val error = runCatching { repository.exchange(session) }.exceptionOrNull()

        assertTrue(error is IllegalStateException)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
        assertNull(store.value)
        assertEquals(1, api.exchangeCalls)
    }

    @Test
    fun restoreRequiresMatchingKeystoreIdentity() {
        val keyProvider = FakeKeyProvider().apply { keyPresent = false }
        val store = InMemoryCredentialStore(credentials())
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(keyProvider, store, FakeDeviceApi(), machine)

        assertNull(repository.restore())
        assertNull(store.value)
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun restartWithInFlightRefreshRequiresRecoveryWithoutReplay() {
        val keyProvider = FakeKeyProvider()
        val stored = credentials().copy(
            keyFingerprint = keyProvider.publicJwk().fingerprint(),
            refreshState = RefreshState.IN_FLIGHT,
        )
        val store = InMemoryCredentialStore(stored)
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(keyProvider, store, FakeDeviceApi(), machine)

        assertNull(repository.restore())
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
        assertEquals(RefreshState.RECOVERY_REQUIRED, store.value?.refreshState)
    }

    @Test
    fun processRestartDetectsInFlightInEncryptedStore() {
        val keyProvider = FakeKeyProvider()
        val keyValueStore = InMemoryKeyValueStore()
        val pending = credentials().copy(
            keyFingerprint = keyProvider.publicJwk().fingerprint(),
            refreshState = RefreshState.IN_FLIGHT,
        )
        EncryptedCredentialStore(keyValueStore, TestAesGcmCipher()).save(pending)

        // Simulates a new process/repository reading the same persisted store.
        val restartedStore = EncryptedCredentialStore(keyValueStore, TestAesGcmCipher())
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(
            keyProvider,
            restartedStore,
            FakeDeviceApi(),
            machine,
        )

        assertNull(repository.restore())
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
        val persisted = restartedStore.load() as CredentialLoadResult.Loaded
        assertEquals(RefreshState.RECOVERY_REQUIRED, persisted.credentials.refreshState)
    }

    @Test
    fun corruptEncryptedRecordRequiresRepair() {
        val store = InMemoryCredentialStore().apply { corrupt = true }
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(FakeKeyProvider(), store, FakeDeviceApi(), machine)

        assertNull(repository.restore())
        assertEquals(DeviceState.NEEDS_REPAIRING, machine.state.value)
    }

    @Test
    fun restoreUsesExistingIdentityWhenFingerprintMatches() {
        val keyProvider = FakeKeyProvider()
        val stored = credentials().copy(keyFingerprint = keyProvider.publicJwk().fingerprint())
        val store = InMemoryCredentialStore(stored)
        val machine = DeviceStateMachine()
        val repository = DevicePairingRepository(keyProvider, store, FakeDeviceApi(), machine)

        assertEquals(stored, repository.restore())
        assertEquals(DeviceState.CONNECTED, machine.state.value)
    }
}
