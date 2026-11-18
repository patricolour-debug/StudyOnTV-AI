package com.studyontv.ai.device

/** Must match backend `buildDeviceSignaturePayload` byte-for-byte. */
object PairingSignature {
    private const val VERSION = "studyontv-device-pairing:v1"

    fun build(
        deviceId: String,
        pairingId: String,
        challenge: String,
        expiresAtIso: String,
    ): String = listOf(
        VERSION,
        "device_id:$deviceId",
        "pairing_id:$pairingId",
        "challenge:$challenge",
        "expires_at:$expiresAtIso",
    ).joinToString("\n")
}
