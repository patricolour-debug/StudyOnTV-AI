package com.studyontv.ai.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PairingSignatureTest {
    @Test
    fun matchesBackendCanonicalPayload() {
        val payload = PairingSignature.build(
            deviceId = "device-1",
            pairingId = "pairing-1",
            challenge = "challenge-1",
            expiresAtIso = "2026-11-18T16:00:00.000Z",
        )
        assertEquals(
            "studyontv-device-pairing:v1\n" +
                "device_id:device-1\n" +
                "pairing_id:pairing-1\n" +
                "challenge:challenge-1\n" +
                "expires_at:2026-11-18T16:00:00.000Z",
            payload,
        )
        assertFalse(payload.endsWith("\n"))
        assertTrue(payload.contains("\n"))
    }
}
