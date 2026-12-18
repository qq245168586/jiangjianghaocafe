package cafe

import java.security.MessageDigest

internal actual fun staffDigest(data: ByteArray) = MessageDigest.getInstance("SHA-256").digest(data).toHexString()
