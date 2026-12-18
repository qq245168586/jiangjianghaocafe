import CafeStaff
import CryptoKit
import Security
import SwiftUI
import UIKit

@main
struct CafeStaffHost: App {
    @UIApplicationDelegateAdaptor(StaffNotifications.self) private var notifications
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            StaffRoot()
                .ignoresSafeArea()
                .onChange(of: phase) { state in
                    if state == .active { AppleNotificationsKt.resumeNotifications() }
                }
        }
    }
}

private struct StaffRoot: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> UIViewController {
        installStaffFiles()
        LoginCipherKt.installLoginSealer(handler: sealLogin)
        return MainViewControllerKt.MainViewController()
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}
}

// SPKI comes from the server over the same authenticated transport as the session.
private func sealLogin(_ spki: Data, _ aad: Data, _ plaintext: Data) -> [Data]? {
    let attributes = [
        kSecAttrKeyType: kSecAttrKeyTypeRSA,
        kSecAttrKeyClass: kSecAttrKeyClassPublic
    ] as CFDictionary
    let algorithm = SecKeyAlgorithm.rsaEncryptionOAEPSHA256
    let minKeyBytes = 256
    guard let receiver = SecKeyCreateWithData(spki as CFData, attributes, nil),
          SecKeyGetBlockSize(receiver) >= minKeyBytes,
          SecKeyIsAlgorithmSupported(receiver, .encrypt, algorithm) else { return nil }
    let key = SymmetricKey(size: .bits256)
    let wrapped = key.withUnsafeBytes { bytes in
        SecKeyCreateEncryptedData(receiver, algorithm, Data(bytes) as CFData, nil)
    }
    guard let encryptedKey = wrapped,
          let box = try? AES.GCM.seal(plaintext, using: key, authenticating: aad) else { return nil }
    return [encryptedKey as Data, Data(box.nonce), box.ciphertext + box.tag]
}
