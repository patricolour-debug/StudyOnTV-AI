package com.studyontv.ai.device

import java.math.BigInteger
import java.security.PublicKey
import java.security.interfaces.ECPublicKey

/** Converts an EC P-256 public key to the JWK shape required by DEV-01. */
object EcPublicKeyCodec {
    fun toJwk(publicKey: PublicKey): DevicePublicKeyJwk {
        require(publicKey is ECPublicKey) { "device key must be EC" }
        require(publicKey.params.curve.field.fieldSize == 256) {
            "device key must be P-256"
        }
        return DevicePublicKeyJwk(
            x = Base64Url.encode(unsigned32(publicKey.w.affineX)),
            y = Base64Url.encode(unsigned32(publicKey.w.affineY)),
        )
    }

    internal fun unsigned32(value: BigInteger): ByteArray {
        val raw = value.toByteArray()
        val withoutSign =
            if (raw.size > 32 && raw[0] == 0.toByte()) {
                raw.copyOfRange(1, raw.size)
            } else {
                raw
            }
        require(withoutSign.size <= 32) { "coordinate is larger than 32 bytes" }
        val output = ByteArray(32)
        withoutSign.copyInto(output, 32 - withoutSign.size)
        return output
    }
}
