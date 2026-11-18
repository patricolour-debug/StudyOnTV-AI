package com.studyontv.ai.device

import java.util.Base64

/** URL-safe Base64 without padding, matching the DEV-01 backend format. */
object Base64Url {
    fun encode(bytes: ByteArray): String =
        Base64.getUrlEncoder().withoutPadding().encodeToString(bytes)

    fun decode(value: String): ByteArray = Base64.getUrlDecoder().decode(value)
}
