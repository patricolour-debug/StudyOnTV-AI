package com.studyontv.ai.device

import android.content.Context

data class DeviceCredentials(
    val deviceId: String,
    val accessToken: String,
    val refreshToken: String,
    val accessExpiresAtEpochSeconds: Long,
    val credentialExpiresAtEpochSeconds: Long,
    val keyFingerprint: String,
    val lastHeartbeatAtEpochSeconds: Long?,
)

interface DeviceCredentialStore {
    fun load(): DeviceCredentials?
    fun save(credentials: DeviceCredentials)
    fun clear()
}

/**
 * Stores only device tokens/metadata in private SharedPreferences. The private
 * key is never stored here; it lives in Android Keystore.
 */
class SharedPreferencesDeviceCredentialStore(context: Context) : DeviceCredentialStore {
    private val preferences =
        context.getSharedPreferences(PREFERENCES_NAME, Context.MODE_PRIVATE)

    override fun load(): DeviceCredentials? {
        val deviceId = preferences.getString(KEY_DEVICE_ID, null) ?: return null
        val accessToken = preferences.getString(KEY_ACCESS_TOKEN, null) ?: return null
        val refreshToken = preferences.getString(KEY_REFRESH_TOKEN, null) ?: return null
        val fingerprint = preferences.getString(KEY_FINGERPRINT, null) ?: return null
        val accessExpiry = preferences.getLong(KEY_ACCESS_EXPIRY, 0L)
        val credentialExpiry = preferences.getLong(KEY_CREDENTIAL_EXPIRY, 0L)
        if (accessExpiry <= 0L || credentialExpiry <= 0L) return null
        val heartbeat =
            if (preferences.contains(KEY_LAST_HEARTBEAT)) {
                preferences.getLong(KEY_LAST_HEARTBEAT, 0L)
            } else {
                null
            }
        return DeviceCredentials(
            deviceId = deviceId,
            accessToken = accessToken,
            refreshToken = refreshToken,
            accessExpiresAtEpochSeconds = accessExpiry,
            credentialExpiresAtEpochSeconds = credentialExpiry,
            keyFingerprint = fingerprint,
            lastHeartbeatAtEpochSeconds = heartbeat,
        )
    }

    override fun save(credentials: DeviceCredentials) {
        val editor = preferences.edit()
            .putString(KEY_DEVICE_ID, credentials.deviceId)
            .putString(KEY_ACCESS_TOKEN, credentials.accessToken)
            .putString(KEY_REFRESH_TOKEN, credentials.refreshToken)
            .putLong(KEY_ACCESS_EXPIRY, credentials.accessExpiresAtEpochSeconds)
            .putLong(KEY_CREDENTIAL_EXPIRY, credentials.credentialExpiresAtEpochSeconds)
            .putString(KEY_FINGERPRINT, credentials.keyFingerprint)
        if (credentials.lastHeartbeatAtEpochSeconds != null) {
            editor.putLong(KEY_LAST_HEARTBEAT, credentials.lastHeartbeatAtEpochSeconds)
        } else {
            editor.remove(KEY_LAST_HEARTBEAT)
        }
        check(editor.commit()) { "device credential save failed" }
    }

    override fun clear() {
        check(preferences.edit().clear().commit()) { "device credential clear failed" }
    }

    companion object {
        private const val PREFERENCES_NAME = "studyontv_device_credentials"
        private const val KEY_DEVICE_ID = "device_id"
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_ACCESS_EXPIRY = "access_expires_at"
        private const val KEY_CREDENTIAL_EXPIRY = "credential_expires_at"
        private const val KEY_FINGERPRINT = "key_fingerprint"
        private const val KEY_LAST_HEARTBEAT = "last_heartbeat_at"
    }
}
