package com.studyontv.ai.device

import java.security.GeneralSecurityException
import javax.crypto.Cipher
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class AesGcmPayload(
    val iv: ByteArray,
    val ciphertext: ByteArray,
)

class CredentialCipherException(
    message: String,
    cause: Throwable? = null,
) : Exception(message, cause)

interface CredentialCipher {
    fun encrypt(plaintext: ByteArray): AesGcmPayload
    fun decrypt(payload: AesGcmPayload): ByteArray
}

/** AES-GCM/NoPadding helper shared by Android Keystore and JVM tests. */
object AesGcmCodec {
    private const val TRANSFORMATION = "AES/GCM/NoPadding"
    private const val TAG_BITS = 128
    const val IV_BYTES = 12

    fun encrypt(plaintext: ByteArray, key: SecretKey): AesGcmPayload {
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, key)
            val ciphertext = cipher.doFinal(plaintext)
            val iv = cipher.iv
            require(iv.size == IV_BYTES) { "unexpected GCM IV length" }
            return AesGcmPayload(iv = iv, ciphertext = ciphertext)
        } catch (error: GeneralSecurityException) {
            throw CredentialCipherException("credential encryption failed", error)
        }
    }

    fun decrypt(payload: AesGcmPayload, key: SecretKey): ByteArray {
        if (payload.iv.size != IV_BYTES) {
            throw CredentialCipherException("invalid GCM IV")
        }
        try {
            val cipher = Cipher.getInstance(TRANSFORMATION)
            cipher.init(
                Cipher.DECRYPT_MODE,
                key,
                GCMParameterSpec(TAG_BITS, payload.iv),
            )
            return cipher.doFinal(payload.ciphertext)
        } catch (error: GeneralSecurityException) {
            throw CredentialCipherException("credential authentication failed", error)
        }
    }
}
