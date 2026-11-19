package com.studyontv.ai.device

import org.json.JSONObject

object CredentialRecordCodec {
    fun serialize(credentials: DeviceCredentials): ByteArray =
        JSONObject().apply {
            put("device_id", credentials.deviceId)
            put("access_token", credentials.accessToken)
            put("refresh_token", credentials.refreshToken)
            put("access_expires_at", credentials.accessExpiresAtEpochSeconds)
            put("credential_expires_at", credentials.credentialExpiresAtEpochSeconds)
            put("key_fingerprint", credentials.keyFingerprint)
            put("refresh_state", credentials.refreshState.name)
            if (credentials.lastHeartbeatAtEpochSeconds != null) {
                put("last_heartbeat_at", credentials.lastHeartbeatAtEpochSeconds)
            }
        }.toString().toByteArray(Charsets.UTF_8)

    fun deserialize(bytes: ByteArray): DeviceCredentials {
        val json = JSONObject(String(bytes, Charsets.UTF_8))
        return DeviceCredentials(
            deviceId = json.getString("device_id"),
            accessToken = json.getString("access_token"),
            refreshToken = json.getString("refresh_token"),
            accessExpiresAtEpochSeconds = json.getLong("access_expires_at"),
            credentialExpiresAtEpochSeconds = json.getLong("credential_expires_at"),
            keyFingerprint = json.getString("key_fingerprint"),
            refreshState = RefreshState.valueOf(json.getString("refresh_state")),
            lastHeartbeatAtEpochSeconds =
                if (json.has("last_heartbeat_at")) json.getLong("last_heartbeat_at") else null,
        )
    }
}

object EncryptedRecordCodec {
    const val VERSION = 1

    fun encode(payload: AesGcmPayload): String =
        JSONObject().apply {
            put("version", VERSION)
            put("iv", Base64Url.encode(payload.iv))
            put("ciphertext", Base64Url.encode(payload.ciphertext))
        }.toString()

    fun decode(encoded: String): AesGcmPayload {
        val json = JSONObject(encoded)
        require(json.getInt("version") == VERSION) { "unsupported credential record version" }
        return AesGcmPayload(
            iv = Base64Url.decode(json.getString("iv")),
            ciphertext = Base64Url.decode(json.getString("ciphertext")),
        )
    }
}
