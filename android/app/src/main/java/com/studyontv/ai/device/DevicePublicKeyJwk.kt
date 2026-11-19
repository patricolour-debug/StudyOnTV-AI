package com.studyontv.ai.device

import org.json.JSONObject

data class DevicePublicKeyJwk(
    val x: String,
    val y: String,
    val kty: String = "EC",
    val crv: String = "P-256",
) {
    init {
        require(x.length == 43 && y.length == 43) {
            "P-256 JWK coordinates must be 43 base64url characters"
        }
        require(kty == "EC" && crv == "P-256")
    }

    fun toJson(): JSONObject = JSONObject()
        .put("kty", kty)
        .put("crv", crv)
        .put("x", x)
        .put("y", y)

    fun fingerprint(): String =
        Base64Url.encode(
            java.security.MessageDigest.getInstance("SHA-256")
                .digest("$x.$y".toByteArray(Charsets.UTF_8)),
        )
}
