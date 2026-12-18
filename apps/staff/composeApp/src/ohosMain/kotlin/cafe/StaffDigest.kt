package cafe

internal actual fun staffDigest(data: ByteArray): String = checkNotNull(StaffFiles.host).sha256(data)
