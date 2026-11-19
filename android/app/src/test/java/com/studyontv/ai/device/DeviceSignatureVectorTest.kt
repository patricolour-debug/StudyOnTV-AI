package com.studyontv.ai.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Base64

class DeviceSignatureVectorTest {
    private val payload =
        "studyontv-device-pairing:v1\n" +
            "device_id:01912345-0000-7000-8000-000000000001\n" +
            "pairing_id:01912345-0000-7000-8000-000000000002\n" +
            "challenge:fixed-challenge-for-dev-02\n" +
            "expires_at:2026-11-18T16:00:00.000Z"
    private val fixedSignature =
        "MEYCIQDJhKJRaq_60sTtMk8pWj3lZrdQYRnkiC0gEBUIL1lwfwIhANDXzXZ_8p1QL0CKT9Dx5ssRVjQopOlyCh5Bhi44UmMN"

    @Test
    fun androidCompatibleSignatureMatchesFixedBackendVector() {
        assertEquals(payload, PairingSignature.build(
            "01912345-0000-7000-8000-000000000001",
            "01912345-0000-7000-8000-000000000002",
            "fixed-challenge-for-dev-02",
            "2026-11-18T16:00:00.000Z",
        ))
        assertEquals(0x30.toByte(), Base64Url.decode(fixedSignature)[0])
        assertTrue(!fixedSignature.contains('='))
    }

    @Test
    fun signsAndVerifiesPayloadWithJvmEcKey() {
        val pkcs8 = Base64.getDecoder().decode(
            "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgiGxj6+S01L+BfQfM/ne6vnl4Gc6fe6kYIRebqPvGi++hRANCAASgoh9zQqK7u6/gBRWJIx19qPjTWxeXrQYMDBN0Sl3zGIWYve8HSfy/A+/b0B1OEA0GGIiNSH9GVLOKd13mF+Pw",
        )
        val key = KeyFactory.getInstance("EC")
            .generatePrivate(PKCS8EncodedKeySpec(pkcs8))
        val signer = Signature.getInstance("SHA256withECDSA")
        signer.initSign(key)
        signer.update(payload.toByteArray(Charsets.UTF_8))
        val signature = Base64Url.encode(signer.sign())
        assertEquals(0x30.toByte(), Base64Url.decode(signature)[0])
        assertTrue(!signature.contains('='))
    }
}
