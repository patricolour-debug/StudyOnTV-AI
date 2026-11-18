package com.studyontv.ai.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class EcdsaSignatureTest {
    @Test
    fun signsCanonicalPayloadAsDerBase64Url() {
        val keyPair = KeyPairGenerator.getInstance("EC").apply {
            initialize(ECGenParameterSpec("secp256r1"))
        }.generateKeyPair()
        val payload = PairingSignature.build(
            deviceId = "device",
            pairingId = "pairing",
            challenge = "challenge",
            expiresAtIso = "2026-11-18T16:00:00.000Z",
        )
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(keyPair.private)
        signer.update(payload.toByteArray(Charsets.UTF_8))
        val der = signer.sign()
        val encoded = Base64Url.encode(der)

        assertEquals(0x30.toByte(), der[0])
        assertTrue(encoded.length > 60)
        assertTrue(!encoded.contains('='))
        assertTrue(!encoded.contains('+'))
        assertTrue(!encoded.contains('/'))

        val verifier = Signature.getInstance("SHA256withECDSA")
        verifier.initVerify(keyPair.public)
        verifier.update(payload.toByteArray(Charsets.UTF_8))
        assertTrue(verifier.verify(Base64Url.decode(encoded)))
    }
}
