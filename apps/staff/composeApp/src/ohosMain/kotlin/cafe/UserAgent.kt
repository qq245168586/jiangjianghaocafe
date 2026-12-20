package cafe

internal actual fun platformUserAgent(): String? = StaffPlatform.HARMONY.userAgent(HARMONY_VERSION)
