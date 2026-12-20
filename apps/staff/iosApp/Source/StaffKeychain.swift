import CafeStaff
import Foundation
import LocalAuthentication
import Security

/// Session rotation never reads the opt-in password entry, nor requires a Face ID prompt.
final class StaffSessionVault: NSObject, SessionVault {
    private func item(for origin: String) -> [String: Any]? {
        guard let url = URLComponents(string: origin), url.scheme == "https",
              url.host?.isEmpty == false, url.user == nil, url.password == nil,
              url.path.isEmpty, url.query == nil, url.fragment == nil else { return nil }
        return [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "staff.session.v1." + origin,
            kSecAttrAccount as String: "refresh",
            kSecAttrSynchronizable as String: false,
        ]
    }

    func read(origin: String) -> String? {
        guard var query = item(for: origin) else { return nil }
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    func save(origin: String, value: String) {
        guard var query = item(for: origin), !value.isEmpty else { return }
        let data = [kSecValueData as String: Data(value.utf8)]
        let status = SecItemUpdate(query as CFDictionary, data as CFDictionary)
        if status == errSecItemNotFound {
            query[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
            query[kSecValueData as String] = Data(value.utf8)
            SecItemAdd(query as CFDictionary, nil)
        } else if status != errSecSuccess {
            // Never fall back to a file or UserDefaults when the Keychain is unavailable.
            clear(origin: origin)
        }
    }

    func clear(origin: String) {
        guard let query = item(for: origin) else { return }
        SecItemDelete(query as CFDictionary)
    }
}

/// One opt-in login per exact HTTPS origin. Neither account nor password goes in searchable attributes.
struct StaffKeychain {
    struct Login: Codable {
        let account: String
        let password: String
    }

    static let queue = DispatchQueue(label: "staff.login.keychain")
    private let item: [String: Any]

    init?(origin: String) {
        guard let url = URLComponents(string: origin), url.scheme == "https",
              url.host?.isEmpty == false, url.user == nil, url.password == nil,
              url.path.isEmpty, url.query == nil, url.fragment == nil else { return nil }
        item = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: "staff.login.v1." + origin,
            kSecAttrAccount as String: "last-login",
            kSecAttrSynchronizable as String: false,
        ]
    }

    func hasLogin() -> Bool {
        let context = LAContext()
        context.interactionNotAllowed = true
        var query = item
        query[kSecUseAuthenticationContext as String] = context
        let status = SecItemCopyMatching(query as CFDictionary, nil)
        return status == errSecSuccess || status == errSecInteractionNotAllowed
    }

    func save(_ login: Login) -> OSStatus {
        guard !login.account.isEmpty, !login.password.isEmpty,
              let data = try? JSONEncoder().encode(login),
              let protection = SecAccessControlCreateWithFlags(nil,
                  kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly, .userPresence, nil)
        else { return errSecParam }
        var create = item
        create[kSecAttrAccessControl as String] = protection
        create[kSecValueData as String] = data
        let status = SecItemAdd(create as CFDictionary, nil)
        guard status == errSecDuplicateItem else { return status }
        return SecItemUpdate(item as CFDictionary, [kSecValueData as String: data] as CFDictionary)
    }

    func read(reason: String) -> (OSStatus, Login?) {
        let context = LAContext()
        context.localizedReason = reason
        defer { context.invalidate() }
        var query = item
        query[kSecUseAuthenticationContext as String] = context
        query[kSecReturnData as String] = true
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return (status, nil) }
        return (status, try? JSONDecoder().decode(Login.self, from: data))
    }

    func forget() -> OSStatus { SecItemDelete(item as CFDictionary) }
}
