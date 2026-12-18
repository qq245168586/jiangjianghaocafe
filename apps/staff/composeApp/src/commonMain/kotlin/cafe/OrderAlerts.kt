package cafe

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

// Only an authenticated, complete first inbox is a baseline. A refresh of an existing
// order or a late read receipt must never generate a second system notification.
internal class InboxDelta {
    private var initialized = false
    private val known = mutableSetOf<String>()
    fun observe(rows: List<Message>): List<String> {
        val fresh = rows.filter { known.add(it.id) && !it.read && initialized }
        initialized = true
        return fresh.map { it.id }
    }
}
private enum class Delivery { Local, Connecting, Ready, Retry }
private const val RetryMs = 30_000L
private val LocalDelivery = compositionLocalOf { Delivery.Local }

@Composable internal fun OrderAlerts(state: WorkspaceController, content: @Composable () -> Unit) {
    val permission by NotificationBridge.permission.collectAsState()
    val device by NotificationBridge.device.collectAsState()
    val tapped by NotificationBridge.tappedMessage.collectAsState()
    val received by NotificationBridge.receivedMessage.collectAsState()
    val delta = remember { InboxDelta() }
    var delivery by remember { mutableStateOf(Delivery.Local) }
    var registered by remember { mutableStateOf<String?>(null) }
    val api = state.management
    LaunchedEffect(api) { NotificationBridge.refreshPermission() }
    LaunchedEffect(api, device, permission) {
        val target = device
        if (api == null) return@LaunchedEffect
        if (target == null || permission != NotificationPermission.GRANTED) {
            delivery = Delivery.Local
            val previous = registered ?: return@LaunchedEffect
            while (true) {
                try {
                    api.unbind(previous)
                    registered = null
                    break
                } catch (e: CancellationException) { throw e }
                catch (e: ApiException) {
                    if (e.code == Errors.Missing || e.code == Errors.Auth) { registered = null; break }
                } catch (_: Exception) { }
                delay(RetryMs)
            }
            return@LaunchedEffect
        }
        delivery = Delivery.Connecting
        registered = target.id
        while (true) {
            try {
                delivery = if (api.bind(target)) Delivery.Ready else Delivery.Local
                break
            } catch (e: CancellationException) { throw e }
            catch (_: Exception) { delivery = Delivery.Retry }
            delay(RetryMs)
        }
    }
    LaunchedEffect(state.loaded,state.data.messages) {
        if (!state.loaded) return@LaunchedEffect
        for (id in delta.observe(state.data.messages)) {
            if (delivery != Delivery.Ready && id != tapped)
                NotificationBridge.show(id,Copy.alertTitle,Copy.alertBody)
        }
    }
    LaunchedEffect(tapped,received,state.loaded,state.busy,state.data.messages) {
        if (!state.loaded || state.busy || (tapped == null && received == null)) return@LaunchedEffect
        val id = tapped ?: received ?: return@LaunchedEffect
        if (state.data.messages.none { it.id == id }) state.poll()
        if (!state.loaded || state.busy) return@LaunchedEffect
        if (tapped != null) {
            if (state.openNotification(id) || state.error == null) NotificationBridge.consumeTap(id)
        }
        if (received == id) NotificationBridge.consumeReceived(id)
    }
    CompositionLocalProvider(LocalDelivery provides delivery, content = content)
}

@Composable internal fun NotificationStatus(compact: Boolean) {
    val permission by NotificationBridge.permission.collectAsState()
    if (permission == NotificationPermission.UNAVAILABLE || (compact && permission != NotificationPermission.UNKNOWN)) return
    val summary = when (permission) {
        NotificationPermission.DENIED -> Copy.permissionHint
        NotificationPermission.UNKNOWN -> Copy.alertBody
        NotificationPermission.GRANTED -> when(LocalDelivery.current) {
            Delivery.Ready -> Copy.alertsRemote
            Delivery.Connecting -> Copy.alertConnecting
            Delivery.Local -> Copy.alertsLocal
            Delivery.Retry -> Copy.alertRetry
        }
        else -> Copy.alertsUnavailable
    }
    Panel {
        Row(Modifier.fillMaxWidth().testTag(A11y.Alerts),horizontalArrangement=Arrangement.spacedBy(10.dp),verticalAlignment=Alignment.CenterVertically) {
            Symbol(Glyph.Bell,Brand.caramel,20)
            Column(Modifier.weight(1f)) {
                Text(Copy.alertTitle,fontWeight=FontWeight.SemiBold)
                Caption(summary)
            }
            if (permission == NotificationPermission.UNKNOWN || permission == NotificationPermission.DENIED) {
                TextButton(onClick=NotificationBridge::requestPermission,modifier=Modifier.testTag(A11y.RequestAlerts)) { Text(Copy.allowAlerts) }
            }
        }
    }
}
