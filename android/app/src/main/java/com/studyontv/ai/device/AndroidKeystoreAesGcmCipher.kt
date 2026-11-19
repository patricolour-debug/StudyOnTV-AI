package com.studyontv.ai.device

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey

/**
 * AES-256-GCM key managed by Android Keystore. The key is non-exportable.
 * Decryption never creates a replacement key: a missing key is a safe failure.
 */
class AndroidKeystoreAesGcmCipher(
    private val alias: String = DEFAULT_ALIAS,
) : CredentialCipher {
    override fun encrypt(plaintext: ByteArray): AesGcmPayload =
        AesGcmCodec.encrypt(plaintext, getOrCreateKey())

    override fun decrypt(payload: AesGcmPayload): ByteArray {
        val key = existingKey() ?: throw CredentialCipherException("credential key unavailable")
        return AesGcmCodec.decrypt(payload, key)
    }

    private fun existingKey(): SecretKey? = runCatching {
        val store = keyStore()
        if (!store.containsAlias(alias)) return@runCatching null
        store.getKey(alias, null) as? SecretKey
    }.getOrNull()

    private fun getOrCreateKey(): SecretKey {
        existingKey()?.let { return it }
        try {
            val generator =
                KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, ANDROID_KEYSTORE)
            generator.init(
                KeyGenParameterSpec.Builder(
                    alias,
                    KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT,
                )
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .setRandomizedEncryptionRequired(true)
                    .build(),
            )
            return generator.generateKey()
        } catch (error: Exception) {
            throw CredentialCipherException("credential key generation failed", error)
        }
    }

    private fun keyStore(): KeyStore =
        KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

    companion object {
        const val DEFAULT_ALIAS = "studyontv_device_credentials_aes_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    }
}
