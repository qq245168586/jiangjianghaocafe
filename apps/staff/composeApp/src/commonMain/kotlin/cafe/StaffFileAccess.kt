package cafe

import androidx.compose.runtime.*

internal interface StaffFileHost {
    fun choose(done: (ByteArray?) -> Unit)
    fun export(name: String, data: ByteArray, done: (Boolean) -> Unit)
    fun sha256(data: ByteArray): String
}
internal object StaffFiles { var host: StaffFileHost? = null }
internal expect fun staffDigest(data: ByteArray): String

@Composable internal fun rememberProductPicker(onPicked: (ByteArray) -> Unit): () -> Unit {
    val callback by rememberUpdatedState(onPicked)
    val lifetime = rememberCoroutineScope()
    return remember(lifetime) {
        { StaffFiles.host?.choose { bytes ->
            if (bytes != null && lifetime.coroutineContext[kotlinx.coroutines.Job]?.isActive == true) callback(bytes)
        }; Unit }
    }
}
