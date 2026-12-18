import CafeStaff
import CryptoKit
import UniformTypeIdentifiers
import UIKit

func installStaffFiles() {
    StaffFilesKt.installAppleFiles(host: StaffDocuments.shared)
}

private final class StaffDocuments: NSObject, AppleFileHost, UIDocumentPickerDelegate {
    static let shared = StaffDocuments()
    private let limit = 2 * 1024 * 1024
    private var pendingDirectory: URL?
    private var root: UIViewController? {
        let window = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }.first(where: { $0.isKeyWindow })
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController { controller = presented }
        return controller
    }
    func choose() {
        guard let presenter = root else { StaffFilesKt.finishImage(data: nil); return }
        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.png, .jpeg], asCopy: false)
        picker.delegate = self
        presenter.present(picker, animated: true)
    }
    func digest(data: Data) -> String {
        SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }
    func exportCsv(name: String, data: Data) {
        guard let presenter = root, name == (name as NSString).lastPathComponent else {
            StaffFilesKt.finishExport(success: false)
            return
        }
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        pendingDirectory = directory
        do {
            try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent(name)
            try data.write(to: file, options: [.atomic, .completeFileProtection])
            let picker = UIDocumentPickerViewController(forExporting: [file], asCopy: true)
            picker.delegate = self
            presenter.present(picker, animated: true)
        } catch { finishSave(false) }
    }
    private func finishSave(_ accepted: Bool) {
        if let directory = pendingDirectory { try? FileManager.default.removeItem(at: directory) }
        pendingDirectory = nil
        StaffFilesKt.finishExport(success: accepted)
    }
    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if pendingDirectory != nil { finishSave(false) }
        else { StaffFilesKt.finishImage(data: nil) }
    }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if pendingDirectory != nil { finishSave(!urls.isEmpty); return }
        guard let url = urls.first else { StaffFilesKt.finishImage(data: nil); return }
        let authorized = url.startAccessingSecurityScopedResource()
        defer { if authorized { url.stopAccessingSecurityScopedResource() } }
        do {
            let handle = try FileHandle(forReadingFrom: url)
            defer { try? handle.close() }
            let image = try handle.read(upToCount: limit + 1) ?? Data()
            StaffFilesKt.finishImage(data: image.count <= limit ? image : Data())
        } catch { StaffFilesKt.finishImage(data: Data()) }
    }
}
