@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class, kotlin.experimental.ExperimentalNativeApi::class)

package cafe

import kotlinx.cinterop.*
import platform.ArkTS.ArkTS_Napi_NativeModule.*
import platform.posix.memcpy
import platform.posix.memset

// The ArkTS side mirrors these IDs in NativeHost.ets. Only the UI thread invokes the host.
private enum class Operation(val code: Int) {
    Request(1), Refresh(2), Show(3), Clear(4), Choose(5), Export(6), Digest(7),
    ReadSession(8), SaveSession(9), ClearSession(10)
}
private enum class Event(val code: Int) {
    Granted(1), Denied(2), Unknown(3), Unavailable(4), Tap(5), Photo(6), Canceled(7), Saved(8), Failed(9), Resume(10)
}

private var installed: ArkHost? = null
private const val DigestBytes = 32
private const val MaxSecretBytes = 1024

// Always use the live page's reference, including after ArkUI recreates the host.
private object ArkSessionVault : SessionVault {
    override fun read(origin: String): String? {
        val bytes = installed?.invoke(Operation.ReadSession, key = origin) ?: return null
        return try {
            if (bytes.isEmpty()) null else bytes.decodeToString()
        } finally {
            bytes.fill(0)
        }
    }

    override fun save(origin: String, value: String) {
        val bytes = value.encodeToByteArray()
        try {
            installed?.invoke(Operation.SaveSession, key = origin, bytes = bytes)
        } finally {
            bytes.fill(0)
        }
    }

    override fun clear(origin: String) {
        installed?.invoke(Operation.ClearSession, key = origin)
    }
}

@CName("CafeInstallHost")
fun installArkHost(env: napi_env, function: napi_value) = memScoped {
    val holder = alloc<napi_refVar>()
    check(napi_create_reference(env, function, 1u, holder.ptr) == napi_ok)
    val host = ArkHost(env, checkNotNull(holder.value))
    installed?.release()
    installed = host
    StaffFiles.host = host
    deviceSessionVault = ArkSessionVault
    NotificationBridge.attach(host)
}

@CName("CafeHostEvent")
fun arkHostEvent(code: Int, pointer: COpaquePointer?, count: Int) {
    val event = Event.entries.firstOrNull { it.code == code } ?: return
    if (count !in 0..MaxImageBytes) return
    val data = if (count > 0 && pointer != null) pointer.readBytes(count) else byteArrayOf()
    when (event) {
        Event.Granted -> NotificationBridge.authorize(NotificationPermission.GRANTED)
        Event.Denied -> NotificationBridge.authorize(NotificationPermission.DENIED)
        Event.Unknown -> NotificationBridge.authorize(NotificationPermission.UNKNOWN)
        Event.Unavailable -> NotificationBridge.authorize(NotificationPermission.UNAVAILABLE)
        Event.Tap -> NotificationBridge.tap(data.decodeToString())
        Event.Photo -> installed?.selected(data)
        Event.Canceled -> installed?.selected(null)
        Event.Saved, Event.Failed -> installed?.saved(event == Event.Saved)
        Event.Resume -> NotificationBridge.resume()
    }
}

private class ArkHost(private val env: napi_env, private val reference: napi_ref) : NotificationHost, StaffFileHost {
    private var picker: ((ByteArray?) -> Unit)? = null
    private var exporter: ((Boolean) -> Unit)? = null

    fun invoke(action: Operation, key: String = "", title: String = "", body: String = "",
               bytes: ByteArray = byteArrayOf()): ByteArray = memScoped {
        val scope = alloc<napi_handle_scopeVar>()
        check(napi_open_handle_scope(env, scope.ptr) == napi_ok)
        try {
            val receiver = alloc<napi_valueVar>()
            val method = alloc<napi_valueVar>()
            val result = alloc<napi_valueVar>()
            check(napi_get_undefined(env, receiver.ptr) == napi_ok)
            check(napi_get_reference_value(env, reference, method.ptr) == napi_ok)
            val labels = listOf(key, title, body)
            val argc = labels.size + 2
            val args = allocArray<napi_valueVar>(argc)
            check(napi_create_int32(env, action.code, args) == napi_ok)
            labels.forEachIndexed { i, value ->
                check(napi_create_string_utf8(env, value, value.encodeToByteArray().size.toULong(), args + i + 1) == napi_ok)
            }
            val buffer = alloc<COpaquePointerVar>()
            val size = bytes.size.toULong()
            check(napi_create_arraybuffer(env, size, buffer.ptr, args + (argc - 1)) == napi_ok)
            if (bytes.isNotEmpty()) bytes.usePinned { memcpy(buffer.value, it.addressOf(0), size) }
            check(napi_call_function(env, receiver.value, method.value, argc.toULong(), args, result.ptr) == napi_ok)
            if (action != Operation.Digest && action != Operation.ReadSession) return@memScoped byteArrayOf()
            val length = alloc<ULongVar>()
            check(napi_get_arraybuffer_info(env, result.value, buffer.ptr, length.ptr) == napi_ok)
            if (action == Operation.ReadSession) {
                if (length.value == 0uL || length.value > MaxSecretBytes.toULong()) return@memScoped byteArrayOf()
                val source = checkNotNull(buffer.value)
                return@memScoped try {
                    source.readBytes(length.value.toInt())
                } finally {
                    memset(source, 0, length.value)
                }
            }
            check(length.value == DigestBytes.toULong())
            checkNotNull(buffer.value).readBytes(DigestBytes)
        } finally {
            napi_close_handle_scope(env, scope.value)
        }
    }

    override fun request() { invoke(Operation.Request) }
    override fun refresh() { invoke(Operation.Refresh) }
    override fun show(messageId: String, title: String, body: String) { invoke(Operation.Show, messageId, title, body) }
    override fun clear() { invoke(Operation.Clear) }

    override fun choose(done: (ByteArray?) -> Unit) {
        if (picker != null) return done(null)
        picker = done
        runCatching { invoke(Operation.Choose) }.onFailure { selected(null) }
    }

    override fun export(name: String, data: ByteArray, done: (Boolean) -> Unit) {
        if (exporter != null) return done(false)
        exporter = done
        runCatching { invoke(Operation.Export, key = name, bytes = data) }.onFailure { saved(false) }
    }

    override fun sha256(data: ByteArray) = invoke(Operation.Digest, bytes = data).toHexString()

    fun selected(data: ByteArray?) {
        val done = picker
        picker = null
        done?.invoke(data)
    }

    fun saved(success: Boolean) {
        val done = exporter
        exporter = null
        done?.invoke(success)
    }

    fun release() {
        napi_delete_reference(env, reference)
        selected(null)
        saved(false)
    }
}
