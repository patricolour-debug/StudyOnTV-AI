package com.studyontv.ai.device

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import javax.crypto.SecretKey
import javax.crypto.spec.SecretKeySpec

class InMemoryKeyValueStore : KeyValueStore {
    val values = mutableMapOf<String, String>()
    var failCommit = false

    override fun getString(key: String): String? = values[key]

    override fun contains(key: String): Boolean = values.containsKey(key)

    override fun commit(puts: Map<String, String>, removes: Set<String>): Boolean {
        if (failCommit) return false
        puts.forEach { (key, value) -> values[key] = value }
        removes.forEach(values::remove)
        return true
    }
}

class TestAesGcmCipher(
    private val key: SecretKey = SecretKeySpec(ByteArray(32) { (it + 3).toByte() }, "AES"),
) : CredentialCipher {
    override fun encrypt(plaintext: ByteArray): AesGcmPayload =
        AesGcmCodec.encrypt(plaintext, key)

    override fun decrypt(payload: AesGcmPayload): ByteArray =
        AesGcmCodec.decrypt(payload, key)
}

class EncryptedCredentialStoreTest {
    private val keyValueStore = InMemoryKeyValueStore()
    private val store = EncryptedCredentialStore(keyValueStore, TestAesGcmCipher())
    private val credentials = credentials().copy(refreshState = RefreshState.IN_FLIGHT)

    @Test
    fun savesAndLoadsCompleteEncryptedRecord() {
        store.save(credentials)

        val loaded = store.load()
        assertTrue(loaded is CredentialLoadResult.Loaded)
        assertEquals(credentials, (loaded as CredentialLoadResult.Loaded).credentials)
        assertTrue(keyValueStore.values.containsKey(KEY_RECORD))
        assertFalse(keyValueStore.values[KEY_RECORD]!!.contains("access-token"))
    }

    @Test
    fun everySaveUsesFreshIv() {
        store.save(credentials)
        val first = JSONObject(keyValueStore.values[KEY_RECORD]!!).getString("iv")
        store.save(credentials)
        val second = JSONObject(keyValueStore.values[KEY_RECORD]!!).getString("iv")
        assertFalse(first == second)
    }

    @Test
    fun tamperedCiphertextFailsClosed() {
        store.save(credentials)
        val json = JSONObject(keyValueStore.values[KEY_RECORD]!!)
        val ciphertext = Base64Url.decode(json.getString("ciphertext"))
        ciphertext[0] = (ciphertext[0] + 1).toByte()
        json.put("ciphertext", Base64Url.encode(ciphertext))
        keyValueStore.values[KEY_RECORD] = json.toString()

        assertTrue(store.load() is CredentialLoadResult.Corrupt)
    }

    @Test
    fun tamperedIvFailsClosed() {
        store.save(credentials)
        val json = JSONObject(keyValueStore.values[KEY_RECORD]!!)
        val iv = Base64Url.decode(json.getString("iv"))
        iv[0] = (iv[0] + 1).toByte()
        json.put("iv", Base64Url.encode(iv))
        keyValueStore.values[KEY_RECORD] = json.toString()

        assertTrue(store.load() is CredentialLoadResult.Corrupt)
    }

    @Test
    fun missingCipherKeyFailsClosed() {
        val noKeyCipher = object : CredentialCipher {
            override fun encrypt(plaintext: ByteArray): AesGcmPayload =
                throw CredentialCipherException("key unavailable")

            override fun decrypt(payload: AesGcmPayload): ByteArray =
                throw CredentialCipherException("key unavailable")
        }
        store.save(credentials)
        val noKeyStore = EncryptedCredentialStore(keyValueStore, noKeyCipher)
        assertTrue(noKeyStore.load() is CredentialLoadResult.Corrupt)
    }

    @Test
    fun failedSaveKeepsPreviousCompleteRecord() {
        store.save(credentials)
        val old = keyValueStore.values[KEY_RECORD]
        keyValueStore.failCommit = true

        assertThrows(IllegalStateException::class.java) {
            store.save(credentials.copy(accessToken = "new-token"))
        }

        assertEquals(old, keyValueStore.values[KEY_RECORD])
        val loaded = store.load()
        assertEquals(credentials, (loaded as CredentialLoadResult.Loaded).credentials)
    }

    @Test
    fun legacyPlaintextIsEncryptedThenRemoved() {
        keyValueStore.values.putAll(legacyValues())

        val loaded = store.load()

        assertTrue(loaded is CredentialLoadResult.Loaded)
        assertEquals(RefreshState.READY, (loaded as CredentialLoadResult.Loaded).credentials.refreshState)
        assertTrue(keyValueStore.values.containsKey(KEY_RECORD))
        assertTrue(legacyValues().keys.none(keyValueStore.values::containsKey))
    }

    @Test
    fun migrationWriteFailureKeepsLegacyData() {
        keyValueStore.values.putAll(legacyValues())
        keyValueStore.failCommit = true

        assertTrue(store.load() is CredentialLoadResult.Corrupt)
        assertTrue(legacyValues().keys.all(keyValueStore.values::containsKey))
        assertNull(keyValueStore.values[KEY_RECORD])
    }

    @Test
    fun encryptedRecordCleansStaleLegacyKeys() {
        store.save(credentials)
        keyValueStore.values.putAll(legacyValues())

        assertTrue(store.load() is CredentialLoadResult.Loaded)
        assertTrue(legacyValues().keys.none(keyValueStore.values::containsKey))
    }

    @Test
    fun staleLegacyKeysThatCannotBeRemovedFailClosed() {
        store.save(credentials)
        keyValueStore.values.putAll(legacyValues())
        keyValueStore.failCommit = true

        assertTrue(store.load() is CredentialLoadResult.Corrupt)
    }

    @Test
    fun expiredLegacyAccessTokenMigratesToRecoveryRequired() {
        val expired = legacyValues().toMutableMap().apply {
            put("access_expires_at", "1")
        }
        keyValueStore.values.putAll(expired)

        val loaded = store.load() as CredentialLoadResult.Loaded

        assertEquals(RefreshState.RECOVERY_REQUIRED, loaded.credentials.refreshState)
    }

    @Test
    fun clearRemovesEncryptedAndLegacyData() {
        store.save(credentials)
        keyValueStore.values.putAll(legacyValues())
        store.clear()
        assertTrue(keyValueStore.values.isEmpty())
    }

    private fun legacyValues(): Map<String, String> = mapOf(
        "device_id" to "legacy-device",
        "access_token" to "legacy-access",
        "refresh_token" to "legacy-refresh",
        "access_expires_at" to (java.time.Instant.now().epochSecond + 3600).toString(),
        "credential_expires_at" to (java.time.Instant.now().epochSecond + 86_400).toString(),
        "key_fingerprint" to "legacy-fingerprint",
    )


    companion object {
        private const val KEY_RECORD = "encrypted_credential_record"
    }
}
