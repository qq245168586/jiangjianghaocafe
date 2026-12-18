package cafe

private const val ApplePlatform = "IOS"

fun attachNotifications(host: NotificationHost) = NotificationBridge.attach(host)
fun resumeNotifications() = NotificationBridge.resume()
fun updatePermission(granted: Boolean, requested: Boolean) =
    NotificationBridge.authorize(when {
        granted -> NotificationPermission.GRANTED
        requested -> NotificationPermission.DENIED
        else -> NotificationPermission.UNKNOWN
    })

fun updateAppleDevice(installation: String, token: String) =
    NotificationBridge.register(if (token.isBlank()) null else PushDevice(installation, ApplePlatform, token))

fun openNotification(messageId: String) = NotificationBridge.tap(messageId)
fun receivedNotification(messageId: String): Boolean = NotificationBridge.receive(messageId)
