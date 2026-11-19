package com.studyontv.ai.device

object DeviceConfig {
    /** Single configurable location for heartbeat cadence. */
    const val HEARTBEAT_INTERVAL_MS = 60_000L
    const val ACCESS_TOKEN_REFRESH_SKEW_SECONDS = 30L
    const val API_TIMEOUT_MS = 10_000

    const val DEFAULT_DISPLAY_NAME = "StudyOnTV Android"
    const val DEFAULT_DEVICE_TYPE = "tv"
}
