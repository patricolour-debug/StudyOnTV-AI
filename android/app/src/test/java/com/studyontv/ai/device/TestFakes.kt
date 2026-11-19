package com.studyontv.ai.device

import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import kotlinx.coroutines.CompletableDeferred
import java.time.Instant

class FakeKeyProvider(
    private val keyPair: KeyPair = KeyPairGenerator.getInstance("EC").apply {
        initialize(ECGenParameterSpec("secp256r1"))
    }.generateKeyPair(),
    var keyPresent: Boolean = true,
) : DeviceKeyProvider {
    var lastPayload: String? = null
    var createdKeys = 0

    override fun hasKey(): Boolean = keyPresent

    override fun ensureKey(): DevicePublicKeyJwk = publicJwk()

    override fun createFreshKey(): DevicePublicKeyJwk {
        createdKeys += 1
        keyPresent = true
        return publicJwk()
    }

    override fun publicJwk(): DevicePublicKeyJwk =
        EcPublicKeyCodec.toJwk(keyPair.public)

    override fun sign(payloadUtf8: String): String {
        lastPayload = payloadUtf8
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(keyPair.private)
        signer.update(payloadUtf8.toByteArray(Charsets.UTF_8))
        return Base64Url.encode(signer.sign())
    }
}

class InMemoryCredentialStore(
    var value: DeviceCredentials? = null,
) : DeviceCredentialStore {
    var corrupt = false
    var failLoad = false
    var failSave = false
    var failSaveAt: Int? = null
    var saveCount = 0
    var saveAttempts = 0

    override fun load(): CredentialLoadResult {
        if (failLoad) throw IllegalStateException("load failed")
        return when {
            corrupt -> CredentialLoadResult.Corrupt
            value == null -> CredentialLoadResult.Absent
            else -> CredentialLoadResult.Loaded(value!!)
        }
    }

    override fun save(credentials: DeviceCredentials) {
        saveAttempts += 1
        if (failSave || failSaveAt == saveAttempts) {
            throw IllegalStateException("save failed")
        }
        saveCount += 1
        value = credentials
    }

    override fun clear() {
        value = null
    }
}

class FakeDeviceApi : DeviceApiClient {
    var initRequest: PairingInitRequest? = null
    var exchangeCalls = 0
    var heartbeatCalls = 0
    var refreshCalls = 0
    var heartbeatFailures = ArrayDeque<Exception?>()
    var refreshFailure: Exception? = null
    var exchangeFailure: Exception? = null
    var onRefresh: (() -> Unit)? = null
    var refreshStarted = CompletableDeferred<Unit>()
    var refreshGate: CompletableDeferred<Unit>? = null
    var heartbeatStarted = CompletableDeferred<Unit>()
    var heartbeatGate: CompletableDeferred<Unit>? = null
    var lastHeartbeatAccessToken: String? = null
    var lastRefreshToken: String? = null

    override suspend fun init(request: PairingInitRequest): PairingInitResponse {
        initRequest = request
        return PairingInitResponse(
            deviceId = DEVICE_ID,
            pairingId = PAIRING_ID,
            pairingCode = "pairing-code",
            challenge = "challenge",
            expiresAt = EXPIRES_AT,
        )
    }

    override suspend fun exchange(
        pairingCode: String,
        signature: String,
    ): PairingExchangeResponse {
        exchangeCalls += 1
        exchangeFailure?.let { throw it }
        return PairingExchangeResponse(
            deviceId = DEVICE_ID,
            accessToken = "access-token",
            tokenType = "Bearer",
            expiresIn = 600,
            refreshToken = "refresh-token",
            credentialExpiresAt = "2026-12-18T16:00:00.000Z",
        )
    }

    override suspend fun heartbeat(
        accessToken: String,
        appVersion: String,
    ): HeartbeatResponse {
        heartbeatCalls += 1
        lastHeartbeatAccessToken = accessToken
        heartbeatStarted.complete(Unit)
        heartbeatGate?.await()
        heartbeatFailures.removeFirstOrNull()?.let { throw it }
        return HeartbeatResponse(DEVICE_ID, Instant.now().toString())
    }

    override suspend fun refresh(refreshToken: String): RefreshResponse {
        refreshCalls += 1
        lastRefreshToken = refreshToken
        onRefresh?.invoke()
        refreshStarted.complete(Unit)
        refreshGate?.await()
        refreshFailure?.let { throw it }
        return RefreshResponse(
            accessToken = "new-access-token",
            tokenType = "Bearer",
            expiresIn = 600,
            refreshToken = "new-refresh-token",
        )
    }

    companion object {
        const val DEVICE_ID = "01912345-0000-7000-8000-000000000001"
        const val PAIRING_ID = "01912345-0000-7000-8000-000000000002"
        const val EXPIRES_AT = "2026-11-18T16:00:00.000Z"
    }
}

fun credentials(expiresOffsetSeconds: Long = 3600): DeviceCredentials =
    DeviceCredentials(
        deviceId = FakeDeviceApi.DEVICE_ID,
        accessToken = "access-token",
        refreshToken = "refresh-token",
        accessExpiresAtEpochSeconds = Instant.now().epochSecond + expiresOffsetSeconds,
        credentialExpiresAtEpochSeconds = Instant.now().epochSecond + 86_400,
        keyFingerprint = "fingerprint",
        lastHeartbeatAtEpochSeconds = null,
    )
