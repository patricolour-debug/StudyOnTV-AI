package com.studyontv.ai.device

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class Base64UrlTest {
    @Test
    fun encodesWithoutPadding() {
        val encoded = Base64Url.encode(ByteArray(32) { 1 })
        assertEquals(43, encoded.length)
        assertFalse(encoded.contains('='))
        assertFalse(encoded.contains('+'))
        assertFalse(encoded.contains('/'))
        assertEquals(32, Base64Url.decode(encoded).size)
    }
}
