@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)

package cafe

import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.toComposeImageBitmap
import androidx.compose.ui.window.ComposeUIViewController
import kotlinx.cinterop.addressOf
import kotlinx.cinterop.usePinned
import org.jetbrains.skia.Image
import platform.Foundation.NSBundle
import platform.Foundation.NSData
import platform.Foundation.dataWithContentsOfFile
import platform.UIKit.UIViewController
import platform.posix.memcpy

private fun bundleImage(key: String): ImageBitmap? {
    val file = NSBundle.mainBundle.pathForResource(key, "png") ?: return null
    val data = NSData.dataWithContentsOfFile(file) ?: return null
    val bytes = ByteArray(data.length.toInt())
    bytes.usePinned { memcpy(it.addressOf(0), data.bytes, data.length) }
    return Image.makeFromEncoded(bytes).toComposeImageBitmap()
}

fun MainViewController(): UIViewController {
    val cache = mutableMapOf<String, ImageBitmap?>()
    artworkLoader = { key -> cache.getOrPut(key) { bundleImage(key) } }
    return ComposeUIViewController { App() }
}
