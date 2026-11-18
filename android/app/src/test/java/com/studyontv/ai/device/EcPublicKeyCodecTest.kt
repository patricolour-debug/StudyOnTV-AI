package com.studyontv.ai.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyPairGenerator
import java.security.spec.ECGenParameterSpec

class EcPublicKeyCodecTest {
    @Test
    fun convertsP256CoordinatesTo43CharBase64Url() {
        val generator = KeyPairGenerator.getInstance("EC")
        generator.initialize(ECGenParameterSpec("secp256r1"))
        val jwk = EcPublicKeyCodec.toJwk(generator.generateKeyPair().public)

        assertEquals("EC", jwk.kty)
        assertEquals("P-256", jwk.crv)
        assertEquals(43, jwk.x.length)
        assertEquals(43, jwk.y.length)
        assertEquals(32, Base64Url.decode(jwk.x).size)
        assertEquals(32, Base64Url.decode(jwk.y).size)
        assertTrue(!jwk.x.contains('=') && !jwk.y.contains('='))
    }

    @Test
    fun padsLeadingZeroCoordinatesTo32Bytes() {
        val jwk = EcPublicKeyCodec.unsigned32(java.math.BigInteger.ONE)
        assertEquals(32, jwk.size)
        assertEquals(0.toByte(), jwk[0])
        assertEquals(1.toByte(), jwk[31])
    }
}
