@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)
package cafe

import kotlinx.cinterop.*
import platform.Foundation.NSData
import platform.Foundation.create
import platform.posix.memcpy

interface AppleFileHost {
    fun choose()
    fun exportCsv(name: String, data: NSData)
    fun digest(data: NSData): String
}

private fun ByteArray.asData() = if (isEmpty()) NSData() else usePinned {
    NSData.create(bytes = it.addressOf(0), length = size.toULong())
}
private var selected: ((ByteArray?) -> Unit)? = null
private var saved: ((Boolean) -> Unit)? = null
internal actual fun staffDigest(data: ByteArray) = checkNotNull(StaffFiles.host).sha256(data)
fun installAppleFiles(host: AppleFileHost) {
    StaffFiles.host = object : StaffFileHost {
        override fun choose(done: (ByteArray?) -> Unit) {
            if (selected != null) return
            selected = done
            host.choose()
        }
        override fun export(name: String, data: ByteArray, done: (Boolean) -> Unit) {
            if (saved != null) return done(false)
            saved = done
            host.exportCsv(name, data.asData())
        }
        override fun sha256(data: ByteArray) = host.digest(data.asData())
    }
}
fun finishImage(data: NSData?) {
    val consume = selected
    selected = null
    val result = data?.takeIf { it.length in 1uL..MaxImageBytes.toULong() }?.let { source ->
        ByteArray(source.length.toInt()).also { buffer ->
            buffer.usePinned { memcpy(it.addressOf(0), source.bytes, source.length) }
        }
    }
    consume?.invoke(if (data == null) null else result ?: byteArrayOf())
}
fun finishExport(success: Boolean) {
    val done = saved
    saved = null
    done?.invoke(success)
}
