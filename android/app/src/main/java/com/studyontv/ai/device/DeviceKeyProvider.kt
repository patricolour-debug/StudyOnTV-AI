package com.studyontv.ai.device

interface DeviceKeyProvider {
    fun hasKey(): Boolean
    fun ensureKey(): DevicePublicKeyJwk
    fun createFreshKey(): DevicePublicKeyJwk
    fun publicJwk(): DevicePublicKeyJwk
    fun sign(payloadUtf8: String): String
}
