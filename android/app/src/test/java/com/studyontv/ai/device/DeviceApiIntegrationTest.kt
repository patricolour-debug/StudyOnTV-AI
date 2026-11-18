package com.studyontv.ai.device

import kotlinx.coroutines.runBlocking
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume.assumeTrue
import org.junit.Test
import java.net.HttpURLConnection
import java.net.URL

/**
 * Real DEV-01 backend integration. Skipped unless the host provides a running
 * backend, a parent token and an owned family ID:
 *
 * DEVICE_API_BASE_URL, DEVICE_PARENT_TOKEN, DEVICE_FAMILY_ID
 */
class DeviceApiIntegrationTest {
    @Test
    fun completePairingRefreshAndRevokeFlowAgainstDev01() = runBlocking {
        val baseUrl = System.getenv("DEVICE_API_BASE_URL")
        val parentToken = System.getenv("DEVICE_PARENT_TOKEN")
        val familyId = System.getenv("DEVICE_FAMILY_ID")
        assumeTrue(
            "real backend fixture not provided",
            !baseUrl.isNullOrBlank() && !parentToken.isNullOrBlank() && !familyId.isNullOrBlank(),
        )

        val api = HttpDeviceApiClient(baseUrl!!)
        val keyProvider = FakeKeyProvider()
        val init = api.init(
            PairingInitRequest(
                displayName = "DEV-02 Integration TV",
                deviceType = "tv",
                model = "JVM",
                appVersion = "0.1.0",
                publicKey = keyProvider.publicJwk(),
            ),
        )
        confirm(baseUrl, parentToken!!, familyId!!, init.pairingCode)
        val payload = PairingSignature.build(
            init.deviceId,
            init.pairingId,
            init.challenge,
            init.expiresAt,
        )
        val exchanged = api.exchange(init.pairingCode, keyProvider.sign(payload))
        assertEquals(init.deviceId, exchanged.deviceId)
        assertTrue(exchanged.accessToken.isNotBlank())
        assertTrue(exchanged.refreshToken.isNotBlank())

        api.heartbeat(exchanged.accessToken, "0.1.0")
        val refreshed = api.refresh(exchanged.refreshToken)
        assertTrue(refreshed.accessToken.isNotBlank())
        assertTrue(refreshed.refreshToken.isNotBlank())
        assertTrue(refreshed.refreshToken != exchanged.refreshToken)

        revoke(baseUrl, parentToken, familyId, init.deviceId)
        val error = runCatching {
            api.heartbeat(refreshed.accessToken, "0.1.0")
        }.exceptionOrNull()
        assertTrue(error is DeviceHttpException)
        assertEquals(401, (error as DeviceHttpException).status)
    }

    private fun confirm(
        baseUrl: String,
        parentToken: String,
        familyId: String,
        pairingCode: String,
    ) {
        post(
            "$baseUrl/devices/pairing/confirm?family_id=$familyId",
            JSONObject().put("pairing_code", pairingCode).toString(),
            parentToken,
        )
    }

    private fun revoke(
        baseUrl: String,
        parentToken: String,
        familyId: String,
        deviceId: String,
    ) {
        post(
            "$baseUrl/devices/$deviceId/revoke?family_id=$familyId",
            "{}",
            parentToken,
        )
    }

    private fun post(url: String, body: String, token: String) {
        val connection = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 10_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Authorization", "Bearer $token")
        }
        try {
            connection.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val text = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            val json = runCatching { JSONObject(text) }.getOrNull()
            check(status in 200..299 && json?.optInt("code", -1) == 0) {
                "DEV-01 fixture request failed: status=$status code=${json?.optInt("code")}"
            }
        } finally {
            connection.disconnect()
        }
    }
}
