package cafe

// JVM tests have no device platform unless a fixture supplies one.
internal actual fun platformUserAgent(): String? = null
