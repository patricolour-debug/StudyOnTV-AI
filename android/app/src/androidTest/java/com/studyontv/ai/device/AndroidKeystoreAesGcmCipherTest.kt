package com.studyontv.ai.device

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Test
import org.junit.runner.RunWith
import java.security.KeyStore
import java.util.UUID

@RunWith(AndroidJUnit4::class)
class AndroidKeystoreAesGcmCipherTest {
    private val alias = "dev02-aes-${UUID.randomUUID()}"

    @Test
    fun encryptsDecryptsUsesFreshIvAndFailsAfterKeyRemoval() {
        val cipher = AndroidKeystoreAesGcmCipher(alias)
        val plaintext = "credential-record".toByteArray()
        try {
            val first = cipher.encrypt(plaintext)
            val second = cipher.encrypt(plaintext)
            assertArrayEquals(plaintext, cipher.decrypt(first))
            assertFalse(first.iv.contentEquals(second.iv))

            val tampered = first.ciphertext.copyOf().apply {
                this[0] = (this[0] + 1).toByte()
            }
            assertThrows(CredentialCipherException::class.java) {
                cipher.decrypt(AesGcmPayload(first.iv, tampered))
            }

            val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            keyStore.deleteEntry(alias)
            assertThrows(CredentialCipherException::class.java) {
                cipher.decrypt(first)
            }
        } finally {
            val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            if (keyStore.containsAlias(alias)) keyStore.deleteEntry(alias)
        }
    }
}
