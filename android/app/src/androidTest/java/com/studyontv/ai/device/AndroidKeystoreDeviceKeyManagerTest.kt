package com.studyontv.ai.device

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.security.Signature
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class AndroidKeystoreDeviceKeyManagerTest {
    private val alias = "dev02-test-${UUID.randomUUID()}"

    @Test
    fun createsPersistentNonExportableP256KeyAndDerSignature() {
        val manager = AndroidKeystoreDeviceKeyManager(alias)
        try {
            assertFalse(manager.hasKey())
            val jwk = manager.createFreshKey()
            assertEquals(43, jwk.x.length)
            assertEquals(43, jwk.y.length)
            assertEquals(32, Base64Url.decode(jwk.x).size)
            assertEquals(32, Base64Url.decode(jwk.y).size)
            assertTrue(manager.hasKey())

            val restarted = AndroidKeystoreDeviceKeyManager(alias)
            assertEquals(jwk, restarted.ensureKey())

            val payload = PairingSignature.build(
                deviceId = "device",
                pairingId = "pairing",
                challenge = "challenge",
                expiresAtIso = "2026-11-18T16:00:00.000Z",
            )
            val signature = manager.sign(payload)
            val der = Base64Url.decode(signature)
            assertEquals(0x30.toByte(), der[0])
            assertFalse(signature.contains('='))

            val keyStore = java.security.KeyStore.getInstance("AndroidKeyStore").apply {
                load(null)
            }
            val publicKey = keyStore.getCertificate(alias).publicKey
            val verifier = Signature.getInstance("SHA256withECDSA")
            verifier.initVerify(publicKey)
            verifier.update(payload.toByteArray(Charsets.UTF_8))
            assertTrue(verifier.verify(der))
        } finally {
            val keyStore = java.security.KeyStore.getInstance("AndroidKeyStore").apply {
                load(null)
            }
            if (keyStore.containsAlias(alias)) keyStore.deleteEntry(alias)
        }
    }
}
