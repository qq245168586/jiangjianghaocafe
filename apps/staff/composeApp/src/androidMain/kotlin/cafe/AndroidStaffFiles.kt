package cafe

import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.ByteArrayOutputStream

internal fun installStaffFiles(activity: ComponentActivity) {
    val bridge = object : StaffFileHost, DefaultLifecycleObserver {
        private var chooseResult: ((ByteArray?) -> Unit)? = null
        private var saveResult: ((Boolean) -> Unit)? = null
        private var pending: ByteArray? = null
        private val getFile = activity.registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            val done = chooseResult
            chooseResult = null
            activity.lifecycleScope.launch {
                val data = uri?.let { withContext(Dispatchers.IO) {
                    runCatching {
                        activity.contentResolver.openInputStream(it)?.use { input ->
                            val output = ByteArrayOutputStream()
                            val chunk = ByteArray(DEFAULT_BUFFER_SIZE)
                            while (output.size() <= MaxImageBytes) {
                                val size = input.read(chunk)
                                if (size < 0) break
                                output.write(chunk, 0, size)
                            }
                            output.toByteArray()
                        }
                    }.getOrNull() ?: byteArrayOf()
                } }
                done?.invoke(data)
            }
        }
        private val saveFile = activity.registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri: Uri? ->
            val bytes = pending
            val done = saveResult
            pending = null
            saveResult = null
            activity.lifecycleScope.launch {
                val saved = uri != null && bytes != null && withContext(Dispatchers.IO) {
                    runCatching { checkNotNull(activity.contentResolver.openOutputStream(uri)).use { it.write(bytes) } }.isSuccess
                }
                done?.invoke(saved)
            }
        }
        override fun choose(done: (ByteArray?) -> Unit) {
            if (chooseResult != null) return
            chooseResult = done
            getFile.launch(arrayOf("image/png","image/jpeg"))
        }
        override fun export(name: String, data: ByteArray, done: (Boolean) -> Unit) {
            if (saveResult != null) return done(false)
            pending = data
            saveResult = done
            saveFile.launch(name)
        }
        override fun sha256(data: ByteArray) = staffDigest(data)
        override fun onDestroy(owner: LifecycleOwner) {
            if (StaffFiles.host === this) StaffFiles.host = null
            pending = null
            chooseResult = null
            saveResult = null
        }
    }
    StaffFiles.host = bridge
    activity.lifecycle.addObserver(bridge)
}
