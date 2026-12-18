package cafe

import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow

internal enum class NotificationPermission { UNKNOWN, DENIED, GRANTED, UNAVAILABLE }

internal data class PushDevice(val id: String, val platform: String, val token: String) {
    override fun toString() = Copy.masked
}

// Hosts invoke the bridge on their UI thread. No account data crosses this boundary.
interface NotificationHost {
    fun request()
    fun refresh()
    fun show(messageId: String, title: String, body: String)
    fun clear()
}

internal object NotificationBridge {
    private const val RecentLimit = 128
    private val messageKey = Regex("[0-9a-f]{32}")
    private var host: NotificationHost? = null
    private var active = false
    private val shown = linkedSetOf<String>()
    private val access = MutableStateFlow(NotificationPermission.UNAVAILABLE)
    private val endpoint = MutableStateFlow<PushDevice?>(null)
    private val tapped = MutableStateFlow<String?>(null)
    private val received = MutableStateFlow<String?>(null)
    val permission = access.asStateFlow()
    val device = endpoint.asStateFlow()
    val tappedMessage = tapped.asStateFlow()
    val receivedMessage = received.asStateFlow()

    fun attach(value: NotificationHost) {
        host = value
        if (access.value == NotificationPermission.UNAVAILABLE) access.value = NotificationPermission.UNKNOWN
    }

    fun detach(value: NotificationHost) {
        if (host === value) host = null
    }

    fun refreshPermission() {
        active = true
        host?.refresh() ?: authorize(NotificationPermission.UNAVAILABLE)
    }

    fun requestPermission() {
        active = true
        host?.request() ?: authorize(NotificationPermission.UNAVAILABLE)
    }

    fun resume() {
        if (active) host?.refresh()
    }

    fun authorize(status: NotificationPermission) {
        if (!active) return
        if (status != NotificationPermission.GRANTED) endpoint.value = null
        access.value = status
    }

    fun register(value: PushDevice?) {
        if (active && access.value == NotificationPermission.GRANTED) endpoint.value = value
    }

    private fun mark(messageId: String): Boolean {
        if (!active || !messageKey.matches(messageId) || !shown.add(messageId)) return false
        if (shown.size > RecentLimit) shown.remove(shown.first())
        return true
    }

    fun show(messageId: String, title: String, body: String) {
        val current = host ?: return
        if (access.value == NotificationPermission.GRANTED && mark(messageId)) current.show(messageId, title, body)
    }

    // A tap can arrive before the user signs in. Resolve it only against that user's inbox.
    fun tap(messageId: String) {
        if (!messageKey.matches(messageId)) return
        mark(messageId)
        tapped.value = messageId
    }

    fun receive(messageId: String): Boolean {
        if (!mark(messageId)) return false
        received.value = messageId
        return true
    }

    fun consumeTap(messageId: String) {
        if (tapped.compareAndSet(messageId, null)) mark(messageId)
    }
    fun consumeReceived(messageId: String) { received.compareAndSet(messageId, null) }

    fun clear() {
        active = false
        endpoint.value = null
        tapped.value = null
        received.value = null
        shown.clear()
        access.value = if (host == null) NotificationPermission.UNAVAILABLE else NotificationPermission.UNKNOWN
        host?.clear()
    }
}
