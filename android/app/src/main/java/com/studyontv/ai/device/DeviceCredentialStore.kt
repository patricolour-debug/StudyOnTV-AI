package com.studyontv.ai.device

enum class RefreshState {
    READY,
    IN_FLIGHT,
    RECOVERY_REQUIRED,
}

data class DeviceCredentials(
    val deviceId: String,
    val accessToken: String,
    val refreshToken: String,
    val accessExpiresAtEpochSeconds: Long,
    val credentialExpiresAtEpochSeconds: Long,
    val keyFingerprint: String,
    val lastHeartbeatAtEpochSeconds: Long?,
    val refreshState: RefreshState = RefreshState.READY,
)

sealed interface CredentialLoadResult {
    data object Absent : CredentialLoadResult
    data class Loaded(val credentials: DeviceCredentials) : CredentialLoadResult
    data object Corrupt : CredentialLoadResult
}

interface DeviceCredentialStore {
    fun load(): CredentialLoadResult
    fun save(credentials: DeviceCredentials)
    fun clear()
}

/**
 * Encrypts the complete credential record, including RefreshState, with
 * AES-256-GCM and writes it as one SharedPreferences commit. Legacy plaintext
 * keys are migrated only after the encrypted record has been read back and
 * authenticated.
 */
class EncryptedCredentialStore(
    private val keyValueStore: KeyValueStore,
    private val cipher: CredentialCipher,
) : DeviceCredentialStore {
    override fun load(): CredentialLoadResult {
        val encoded = keyValueStore.getString(KEY_RECORD)
        if (encoded != null) {
            val credentials = try {
                decryptRecord(encoded)
            } catch (_: Exception) {
                return CredentialLoadResult.Corrupt
            }
            // A previous migration may have written the encrypted record but
            // failed to remove the legacy plaintext keys. Never return usable
            // credentials while plaintext remains.
            if (hasLegacyKeys() &&
                !keyValueStore.commit(puts = emptyMap(), removes = LEGACY_KEYS)
            ) {
                return CredentialLoadResult.Corrupt
            }
            return CredentialLoadResult.Loaded(credentials)
        }

        val legacy = readLegacy() ?: return if (hasLegacyKeys()) {
            CredentialLoadResult.Corrupt
        } else {
            CredentialLoadResult.Absent
        }

        return try {
            val encrypted = encryptRecord(legacy)
            check(
                keyValueStore.commit(
                    puts = mapOf(KEY_RECORD to encrypted),
                    removes = emptySet(),
                ),
            ) { "encrypted credential migration write failed" }
            val verified = keyValueStore.getString(KEY_RECORD)?.let(::decryptRecord)
                ?: throw IllegalStateException("migrated credential record missing")
            check(verified == legacy) { "migrated credential record mismatch" }
            check(
                keyValueStore.commit(
                    puts = emptyMap(),
                    removes = LEGACY_KEYS,
                ),
            ) { "legacy credential cleanup failed" }
            CredentialLoadResult.Loaded(legacy)
        } catch (_: Exception) {
            CredentialLoadResult.Corrupt
        }
    }

    override fun save(credentials: DeviceCredentials) {
        val encoded = encryptRecord(credentials)
        check(
            keyValueStore.commit(
                puts = mapOf(KEY_RECORD to encoded),
                removes = LEGACY_KEYS,
            ),
        ) { "encrypted credential save failed" }
    }

    override fun clear() {
        check(
            keyValueStore.commit(
                puts = emptyMap(),
                removes = LEGACY_KEYS + KEY_RECORD,
            ),
        ) { "encrypted credential clear failed" }
    }

    private fun encryptRecord(credentials: DeviceCredentials): String {
        val payload = cipher.encrypt(CredentialRecordCodec.serialize(credentials))
        return EncryptedRecordCodec.encode(payload)
    }

    private fun decryptRecord(encoded: String): DeviceCredentials {
        val payload = EncryptedRecordCodec.decode(encoded)
        return CredentialRecordCodec.deserialize(cipher.decrypt(payload))
    }

    private fun readLegacy(): DeviceCredentials? {
        if (!hasLegacyKeys()) return null
        val deviceId = keyValueStore.getString(KEY_LEGACY_DEVICE_ID) ?: return null
        val accessToken = keyValueStore.getString(KEY_LEGACY_ACCESS_TOKEN) ?: return null
        val refreshToken = keyValueStore.getString(KEY_LEGACY_REFRESH_TOKEN) ?: return null
        val fingerprint = keyValueStore.getString(KEY_LEGACY_FINGERPRINT) ?: return null
        val accessExpiry = keyValueStore.getString(KEY_LEGACY_ACCESS_EXPIRY)?.toLongOrNull()
            ?: return null
        val credentialExpiry =
            keyValueStore.getString(KEY_LEGACY_CREDENTIAL_EXPIRY)?.toLongOrNull() ?: return null
        if (accessExpiry <= 0L || credentialExpiry <= 0L) return null
        val heartbeat =
            keyValueStore.getString(KEY_LEGACY_LAST_HEARTBEAT)?.toLongOrNull()
        return DeviceCredentials(
            deviceId = deviceId,
            accessToken = accessToken,
            refreshToken = refreshToken,
            accessExpiresAtEpochSeconds = accessExpiry,
            credentialExpiresAtEpochSeconds = credentialExpiry,
            keyFingerprint = fingerprint,
            lastHeartbeatAtEpochSeconds = heartbeat,
            // The old store had no persisted RefreshState. A still-valid access
            // token can be heartbeated safely; an expired one is ambiguous.
            refreshState = if (accessExpiry <= java.time.Instant.now().epochSecond) {
                RefreshState.RECOVERY_REQUIRED
            } else {
                RefreshState.READY
            },
        )
    }

    private fun hasLegacyKeys(): Boolean = LEGACY_KEYS.any(keyValueStore::contains)

    companion object {
        private const val KEY_RECORD = "encrypted_credential_record"
        private val LEGACY_KEYS = setOf(
            "device_id",
            "access_token",
            "refresh_token",
            "access_expires_at",
            "credential_expires_at",
            "key_fingerprint",
            "last_heartbeat_at",
        )
        private const val KEY_LEGACY_DEVICE_ID = "device_id"
        private const val KEY_LEGACY_ACCESS_TOKEN = "access_token"
        private const val KEY_LEGACY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_LEGACY_ACCESS_EXPIRY = "access_expires_at"
        private const val KEY_LEGACY_CREDENTIAL_EXPIRY = "credential_expires_at"
        private const val KEY_LEGACY_FINGERPRINT = "key_fingerprint"
        private const val KEY_LEGACY_LAST_HEARTBEAT = "last_heartbeat_at"
    }
}
