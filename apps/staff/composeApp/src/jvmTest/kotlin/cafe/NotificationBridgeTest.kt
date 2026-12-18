package cafe

import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class NotificationBridgeTest {
    private class Host : NotificationHost {
        var requested = 0
        var checked = 0
        var cleared = 0
        val notices = mutableListOf<String>()
        override fun request() { requested++ }
        override fun refresh() { checked++ }
        override fun show(messageId: String, title: String, body: String) { notices += messageId }
        override fun clear() { cleared++ }
    }

    private val bridge = NotificationBridge
    private val host = Host()
    private val first = "a".repeat(32)
    private val second = "b".repeat(32)

    @AfterTest fun reset() {
        bridge.clear()
        bridge.detach(host)
    }

    @Test fun coldStartOpensOnlyAnOpaqueMessageAndDoesNotLoseNewerTaps() {
        bridge.tap("../orders/other")
        assertNull(bridge.tappedMessage.value)
        bridge.tap(first)
        bridge.attach(host)
        assertEquals(first, bridge.tappedMessage.value)
        bridge.tap(second)
        bridge.consumeTap(first)
        assertEquals(second, bridge.tappedMessage.value)
        bridge.consumeTap(second)
        assertNull(bridge.tappedMessage.value)
    }

    @Test fun alreadyTappedRemoteNoticeIsNotRepeatedByInboxSync() {
        bridge.attach(host)
        bridge.refreshPermission()
        bridge.authorize(NotificationPermission.GRANTED)
        bridge.tap(first)
        bridge.consumeTap(first)
        bridge.show(first, "title", "body")
        assertTrue(host.notices.isEmpty())
    }

    @Test fun permissionAndRegistrationAreDistinctAndLogoutDropsLateTokens() {
        bridge.attach(host)
        assertEquals(0, host.requested)
        bridge.refreshPermission()
        assertEquals(1, host.checked)
        assertEquals(0, host.requested)
        bridge.requestPermission()
        assertEquals(1, host.requested)
        val device = PushDevice("anonymous-install", "IOS", "a".repeat(64))
        assertFalse(device.toString().contains(device.token))
        bridge.register(device)
        assertNull(bridge.device.value)
        bridge.authorize(NotificationPermission.GRANTED)
        assertNull(bridge.device.value)
        bridge.register(device)
        assertEquals(device, bridge.device.value)
        bridge.clear()
        assertEquals(1, host.cleared)
        bridge.authorize(NotificationPermission.GRANTED)
        bridge.register(device)
        assertNull(bridge.device.value)
    }

    @Test fun systemNoticeRequiresPermissionAndEachMessageIsShownAtMostOnce() {
        bridge.attach(host)
        bridge.requestPermission()
        bridge.authorize(NotificationPermission.DENIED)
        bridge.show(first, "title", "body")
        assertTrue(host.notices.isEmpty())
        bridge.authorize(NotificationPermission.GRANTED)
        bridge.show(first, "title", "body")
        bridge.show(first, "title", "body")
        assertEquals(listOf(first), host.notices)
        assertFalse(bridge.receive(first))
        assertTrue(bridge.receive(second))
        assertEquals(second, bridge.receivedMessage.value)
        bridge.show(second, "title", "body")
        assertEquals(listOf(first), host.notices)
        bridge.consumeReceived(second)
        assertNull(bridge.receivedMessage.value)
    }
}
