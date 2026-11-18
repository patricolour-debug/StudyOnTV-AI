package com.studyontv.ai.device

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/**
 * Stable, non-exportable P-256 device identity in Android Keystore.
 *
 * The private key never leaves the Keystore. If the key entry is missing, the
 * caller must clear old credentials and re-pair rather than silently generating
 * a key that no longer matches the server's stored public key.
 */
class AndroidKeystoreDeviceKeyManager(
    private val alias: String = DEFAULT_ALIAS,
) : DeviceKeyProvider {
    override fun hasKey(): Boolean = runCatching {
        keyStore().containsAlias(alias) && keyStore().getKey(alias, null) is PrivateKey
    }.getOrDefault(false)

    override fun ensureKey(): DevicePublicKeyJwk =
        if (hasKey()) publicJwk() else createFreshKey()

    override fun createFreshKey(): DevicePublicKeyJwk {
        val store = keyStore()
        if (store.containsAlias(alias)) {
            store.deleteEntry(alias)
        }
        val generator =
            KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, ANDROID_KEYSTORE)
        generator.initialize(
            KeyGenParameterSpec.Builder(
                alias,
                KeyProperties.PURPOSE_SIGN,
            )
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .build(),
        )
        generator.generateKeyPair()
        return publicJwk()
    }

    override fun publicJwk(): DevicePublicKeyJwk {
        val certificate =
            keyStore().getCertificate(alias)
                ?: error("device identity key is unavailable")
        return EcPublicKeyCodec.toJwk(certificate.publicKey)
    }

    override fun sign(payloadUtf8: String): String {
        val privateKey =
            keyStore().getKey(alias, null) as? PrivateKey
                ?: error("device identity key is unavailable")
        val signature = Signature.getInstance("SHA256withECDSA")
        signature.initSign(privateKey)
        signature.update(payloadUtf8.toByteArray(Charsets.UTF_8))
        return Base64Url.encode(signature.sign())
    }

    private fun keyStore(): KeyStore =
        KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }

    companion object {
        const val DEFAULT_ALIAS = "studyontv_device_identity_v1"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
    }
}
