package com.studyontv.ai.device

import android.content.Context

interface KeyValueStore {
    fun getString(key: String): String?
    fun contains(key: String): Boolean

    /** One atomic commit; returns false when the underlying write failed. */
    fun commit(puts: Map<String, String>, removes: Set<String>): Boolean
}

class SharedPreferencesKeyValueStore(
    context: Context,
    name: String = PREFERENCES_NAME,
) : KeyValueStore {
    private val preferences = context.getSharedPreferences(name, Context.MODE_PRIVATE)

    override fun getString(key: String): String? =
        when (val value = preferences.all[key]) {
            is String -> value
            // Legacy DEV-02 stored expiry/heartbeat values with putLong().
            is Long -> value.toString()
            else -> null
        }

    override fun contains(key: String): Boolean = preferences.contains(key)

    override fun commit(puts: Map<String, String>, removes: Set<String>): Boolean {
        val editor = preferences.edit()
        puts.forEach { (key, value) -> editor.putString(key, value) }
        removes.forEach { key -> editor.remove(key) }
        return editor.commit()
    }

    companion object {
        const val PREFERENCES_NAME = "studyontv_device_credentials"
    }
}
