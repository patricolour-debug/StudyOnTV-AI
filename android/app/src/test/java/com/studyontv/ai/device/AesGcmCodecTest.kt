package com.studyontv.ai.device

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import javax.crypto.spec.SecretKeySpec

class AesGcmCodecTest {
    private val key = SecretKeySpec(ByteArray(32) { (it + 1).toByte() }, "AES")
    private val plaintext = "device-token-record".toByteArray()

    @Test
    fun encryptsAndDecrypts() {
        val payload = AesGcmCodec.encrypt(plaintext, key)
        assertArrayEquals(plaintext, AesGcmCodec.decrypt(payload, key))
        assertEqualsIv(payload.iv)
    }

    @Test
    fun usesFreshRandomIvForEveryEncryption() {
        val first = AesGcmCodec.encrypt(plaintext, key)
        val second = AesGcmCodec.encrypt(plaintext, key)
        assertFalse(first.iv.contentEquals(second.iv))
        assertFalse(first.ciphertext.contentEquals(second.ciphertext))
    }

    @Test
    fun tamperedCiphertextFailsAuthentication() {
        val payload = AesGcmCodec.encrypt(plaintext, key)
        val tampered = payload.ciphertext.copyOf().apply { this[0] = (this[0] + 1).toByte() }
        assertThrows(CredentialCipherException::class.java) {
            AesGcmCodec.decrypt(AesGcmPayload(payload.iv, tampered), key)
        }
    }

    @Test
    fun tamperedIvFailsAuthentication() {
        val payload = AesGcmCodec.encrypt(plaintext, key)
        val tampered = payload.iv.copyOf().apply { this[0] = (this[0] + 1).toByte() }
        assertThrows(CredentialCipherException::class.java) {
            AesGcmCodec.decrypt(AesGcmPayload(tampered, payload.ciphertext), key)
        }
    }

    @Test
    fun wrongKeyFailsAuthentication() {
        val payload = AesGcmCodec.encrypt(plaintext, key)
        val wrong = SecretKeySpec(ByteArray(32) { 7 }, "AES")
        assertThrows(CredentialCipherException::class.java) {
            AesGcmCodec.decrypt(payload, wrong)
        }
    }

    private fun assertEqualsIv(iv: ByteArray) {
        assertTrue(iv.size == AesGcmCodec.IV_BYTES)
    }
}
