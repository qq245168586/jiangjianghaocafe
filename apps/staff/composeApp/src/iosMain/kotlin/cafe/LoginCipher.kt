@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)

package cafe

import kotlinx.cinterop.addressOf
import kotlinx.cinterop.usePinned
import platform.Foundation.NSData
import platform.Foundation.create
import platform.posix.memcpy

// The host provides Security and CryptoKit. Missing/failed setup aborts before the POST.
private var seal: ((NSData, NSData, NSData) -> List<NSData>?)? = null

fun installLoginSealer(handler: (NSData, NSData, NSData) -> List<NSData>?) {
    seal = handler
}

private fun ByteArray.data() = usePinned {
    NSData.create(bytes = it.addressOf(0), length = size.toULong())
}
private fun NSData.array() = ByteArray(length.toInt()).also { bytesOut ->
    bytesOut.usePinned { memcpy(it.addressOf(0), bytes, length) }
}

internal actual fun encryptLogin(spki: ByteArray, aad: ByteArray, plaintext: ByteArray): LoginCiphertext {
    val parts = checkNotNull(seal?.invoke(spki.data(), aad.data(), plaintext.data()))
    return LoginCiphertext(parts[0].array(), parts[1].array(), parts[2].array())
}
