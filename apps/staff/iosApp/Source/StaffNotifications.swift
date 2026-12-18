import CafeStaff
import UIKit
import UserNotifications

private enum NoticeKey {
    static let message = "messageId"
    static let installation = "notifications.installationID"
    static let hexByte = "%02x"
}

final class StaffNotifications: NSObject, UIApplicationDelegate, UNUserNotificationCenterDelegate, NotificationHost {
    private let center = UNUserNotificationCenter.current()
    private var registrationEnabled = false
    private var session = UUID()

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Installed before launch returns so a tap can be retained through a cold start.
        center.delegate = self
        AppleNotificationsKt.attachNotifications(host: self)
        return true
    }

    func request() {
        let expected = session
        center.getNotificationSettings { [weak self] settings in
            DispatchQueue.main.async {
                guard let self, self.session == expected else { return }
                if settings.authorizationStatus == .denied,
                   let link = URL(string: UIApplication.openNotificationSettingsURLString) {
                    UIApplication.shared.open(link)
                    return
                }
                self.center.requestAuthorization(options: [.alert, .sound]) { [weak self] _, _ in
                    DispatchQueue.main.async {
                        guard let self, self.session == expected else { return }
                        self.refresh()
                    }
                }
            }
        }
    }

    func refresh() {
        let expected = session
        center.getNotificationSettings { [weak self] settings in
            DispatchQueue.main.async {
                guard let self, self.session == expected else { return }
                let status = settings.authorizationStatus
                let allowed = status == .authorized || status == .provisional || status == .ephemeral
                AppleNotificationsKt.updatePermission(granted: allowed, requested: status != .notDetermined)
                self.registrationEnabled = allowed
                #if !targetEnvironment(simulator)
                if allowed { UIApplication.shared.registerForRemoteNotifications() }
                #endif
            }
        }
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken token: Data) {
        guard registrationEnabled, !token.isEmpty else { return }
        // Only a random installation identifier is persisted. APNs tokens stay in memory.
        let preferences = UserDefaults.standard
        let installation = preferences.string(forKey: NoticeKey.installation) ?? UUID().uuidString
        preferences.set(installation, forKey: NoticeKey.installation)
        let hex = token.map { String(format: NoticeKey.hexByte, $0) }.joined()
        AppleNotificationsKt.updateAppleDevice(installation: installation, token: hex)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        guard registrationEnabled else { return }
        AppleNotificationsKt.updateAppleDevice(installation: "", token: "")
    }

    func show(messageId: String, title: String, body: String) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.userInfo = [NoticeKey.message: messageId]
        content.sound = .default
        let request = UNNotificationRequest(identifier: messageId, content: content, trigger: nil)
        center.add(request, withCompletionHandler: nil)
    }

    func clear() {
        session = UUID()
        registrationEnabled = false
        #if !targetEnvironment(simulator)
        UIApplication.shared.unregisterForRemoteNotifications()
        #endif
        center.removeAllPendingNotificationRequests()
        center.removeAllDeliveredNotifications()
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler complete: @escaping (UNNotificationPresentationOptions) -> Void) {
        guard let messageId = notification.request.content.userInfo[NoticeKey.message] as? String else {
            complete([])
            return
        }
        let remote = notification.request.trigger is UNPushNotificationTrigger
        DispatchQueue.main.async { [weak self] in
            guard self?.registrationEnabled == true else { complete([]); return }
            let present = !remote || AppleNotificationsKt.receivedNotification(messageId: messageId)
            complete(present ? [.banner, .list, .sound] : [])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler complete: @escaping () -> Void) {
        guard response.actionIdentifier == UNNotificationDefaultActionIdentifier,
              let messageId = response.notification.request.content.userInfo[NoticeKey.message] as? String else {
            complete()
            return
        }
        DispatchQueue.main.async {
            AppleNotificationsKt.openNotification(messageId: messageId)
            complete()
        }
    }
}
