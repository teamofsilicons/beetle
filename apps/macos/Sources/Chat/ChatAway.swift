import SwiftUI

// What a chat does on the Mac while Beetle is not in front, and what it takes from other apps.

/// Keeps the Mac from putting Beetle to rest (App Nap) until something is finished.
@MainActor
final class StayAwake {
    private let name: String
    private var on: NSObjectProtocol?
    nonisolated init(_ name: String) { self.name = name }

    func take() { if on == nil { on = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: name) } }
    func release() { if let on { ProcessInfo.processInfo.endActivity(on) }; on = nil }
}

extension Outbox {
    /// A closed Beetle sends nothing on a Mac: what waits goes as it is opened.
    static func asleep() {}
    static func wakeLater() {}
}

extension ChatCache {
    /// They were once kept outside Beetle's own folder, which is what is closed to silicons (ThisMac.closed).
    static func place() -> URL {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
        for old in ["chat-threads", "chat-threads-2"] { try? FileManager.default.removeItem(at: base.appendingPathComponent(old, isDirectory: true)) }
        return Config.caches.appendingPathComponent("chat-threads", isDirectory: true)
    }
}

/// The Mac has no Live Activities: the chat and its window show a silicon at work.
@MainActor
enum Working {
    static func expect(key: String, title: String, who: Who, of owner: Owner?) {}
    static func answered(key: String, of owner: Owner?) {}
}

extension ChatModel {
    /// A file of the Mac's (dropped, picked, handed over by another app): copied first, so what is
    /// sent is what was there then.
    func attachFile(_ url: URL) {
        var folder: ObjCBool = false
        if FileManager.default.fileExists(atPath: url.path, isDirectory: &folder), folder.boolValue, !NSWorkspace.shared.isFilePackage(atPath: url.path) {
            // A folder goes as a .zip of it, as it does in Mail and Messages.
            Task {
                guard let zip = await ChatFiles.zip(url) else { Toast.show("“\(url.lastPathComponent)” can’t be read."); return }
                attach(file: zip)
            }
            return
        }
        guard let file = ChatFiles.copy(url) else { Toast.show("“\(url.lastPathComponent)” can’t be read."); return }
        attach(file: file, name: url.lastPathComponent)
    }
}

extension ChatFiles {
    /// A folder as one .zip, made by the system's own file coordinator.
    static func zip(_ folder: URL) async -> URL? {
        await Task.detached(priority: .userInitiated) {
            var out: URL?
            NSFileCoordinator().coordinate(readingItemAt: folder, options: .forUploading, error: nil) { made in
                let to = place(named: folder.lastPathComponent + ".zip")
                if (try? FileManager.default.copyItem(at: made, to: to)) != nil { out = to }
            }
            return out
        }.value
    }
}

extension ChatShareItem {
    @MainActor
    /// Saves a message's file where the person says, starting in Downloads.
    static func save(_ a: Attachment) async {
        guard let got = await of(a) else { return }
        let p = NSSavePanel()
        p.nameFieldStringValue = a.name.isBlank ? got.url.lastPathComponent : a.name
        p.directoryURL = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first
        guard await p.begin() == .OK, let to = p.url else { return }
        do {
            try? FileManager.default.removeItem(at: to)
            try FileManager.default.copyItem(at: got.url, to: to)
        } catch { Toast.show("That couldn’t be saved there.") }
    }
}

extension View {
    /// (A file goes out of Beetle with Save, and with the glance's own button.)
    func dragsOut(_ a: Attachment?) -> some View { self }
}
