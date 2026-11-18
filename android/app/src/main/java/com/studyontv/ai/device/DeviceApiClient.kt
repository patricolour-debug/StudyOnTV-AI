package com.studyontv.ai.device

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

data class PairingInitRequest(
    val displayName: String,
    val deviceType: String,
    val model: String?,
    val appVersion: String,
    val publicKey: DevicePublicKeyJwk,
)

data class PairingInitResponse(
    val deviceId: String,
    val pairingId: String,
    val pairingCode: String,
    val challenge: String,
    val expiresAt: String,
)

data class PairingExchangeResponse(
    val deviceId: String,
    val accessToken: String,
    val tokenType: String,
    val expiresIn: Long,
    val refreshToken: String,
    val credentialExpiresAt: String,
)

data class HeartbeatResponse(
    val deviceId: String,
    val lastSeenAt: String,
)

data class RefreshResponse(
    val accessToken: String,
    val tokenType: String,
    val expiresIn: Long,
    val refreshToken: String,
)

class DeviceHttpException(
    val status: Int,
    val code: Int,
    message: String,
) : Exception(message)

interface DeviceApiClient {
    suspend fun init(request: PairingInitRequest): PairingInitResponse
    suspend fun exchange(pairingCode: String, signature: String): PairingExchangeResponse
    suspend fun heartbeat(accessToken: String, appVersion: String): HeartbeatResponse
    suspend fun refresh(refreshToken: String): RefreshResponse
}

class HttpDeviceApiClient(
    private val baseUrl: String,
) : DeviceApiClient {
    override suspend fun init(request: PairingInitRequest): PairingInitResponse {
        val data = post(
            path = "devices/pairing/init",
            body = JSONObject().apply {
                put("display_name", request.displayName)
                put("device_type", request.deviceType)
                put("platform", "android")
                request.model?.takeIf { it.isNotBlank() }?.let { put("model", it) }
                put("app_version", request.appVersion)
                put("public_key", request.publicKey.toJson())
            },
        )
        return PairingInitResponse(
            deviceId = data.getString("device_id"),
            pairingId = data.getString("pairing_id"),
            pairingCode = data.getString("pairing_code"),
            challenge = data.getString("challenge"),
            expiresAt = data.getString("expires_at"),
        )
    }

    override suspend fun exchange(
        pairingCode: String,
        signature: String,
    ): PairingExchangeResponse {
        val data = post(
            path = "devices/pairing/exchange",
            body = JSONObject()
                .put("pairing_code", pairingCode)
                .put("signature", signature),
        )
        return PairingExchangeResponse(
            deviceId = data.getString("device_id"),
            accessToken = data.getString("access_token"),
            tokenType = data.getString("token_type"),
            expiresIn = data.getLong("expires_in"),
            refreshToken = data.getString("refresh_token"),
            credentialExpiresAt = data.getString("credential_expires_at"),
        )
    }

    override suspend fun heartbeat(
        accessToken: String,
        appVersion: String,
    ): HeartbeatResponse {
        val data = post(
            path = "devices/me/heartbeat",
            body = JSONObject().put("app_version", appVersion),
            bearer = accessToken,
        )
        return HeartbeatResponse(
            deviceId = data.getString("device_id"),
            lastSeenAt = data.getString("last_seen_at"),
        )
    }

    override suspend fun refresh(refreshToken: String): RefreshResponse {
        val data = post(
            path = "devices/me/refresh",
            body = JSONObject().put("refresh_token", refreshToken),
        )
        return RefreshResponse(
            accessToken = data.getString("access_token"),
            tokenType = data.getString("token_type"),
            expiresIn = data.getLong("expires_in"),
            refreshToken = data.getString("refresh_token"),
        )
    }

    private suspend fun post(
        path: String,
        body: JSONObject,
        bearer: String? = null,
    ): JSONObject = withContext(Dispatchers.IO) {
        val connection =
            (URL("${baseUrl.trimEnd('/')}/$path").openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 10_000
                readTimeout = 10_000
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
                setRequestProperty("Accept", "application/json")
                if (bearer != null) {
                    setRequestProperty("Authorization", "Bearer $bearer")
                }
            }

        try {
            connection.outputStream.use { output ->
                output.write(body.toString().toByteArray(Charsets.UTF_8))
            }
            val status = connection.responseCode
            val stream =
                if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
            val root = runCatching { JSONObject(text) }.getOrNull()
            val code = root?.optInt("code", -1) ?: -1
            if (status !in 200..299 || code != 0) {
                val message = root?.optString("message").orEmpty()
                throw DeviceHttpException(
                    status = status,
                    code = code,
                    message = message.ifBlank { "device API request failed" },
                )
            }
            root?.optJSONObject("data")
                ?: throw DeviceHttpException(status, code, "device API response is invalid")
        } finally {
            connection.disconnect()
        }
    }
}
