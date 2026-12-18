import CafeStaff
import SwiftUI
import UIKit

@main
struct CafeStaffHost: App {
    var body: some Scene {
        WindowGroup {
            StaffRoot()
                .ignoresSafeArea(.keyboard)
        }
    }
}

private struct StaffRoot: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> UIViewController {
        MainViewControllerKt.MainViewController()
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {}
}
