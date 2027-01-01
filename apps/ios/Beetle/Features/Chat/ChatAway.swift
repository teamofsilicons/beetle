import BackgroundTasks
import UIKit

// What a chat does on a phone while Beetle is not in front.

/// A little more time from iOS, to finish something as Beetle leaves the screen.
@MainActor
final class StayAwake {
    private let name: String
    private var id: UIBackgroundTaskIdentifier = .invalid
    nonisolated init(_ name: String) { self.name = name }

    func take() {
        guard id == .invalid else { return }
        id = UIApplication.shared.beginBackgroundTask(withName: name) { [weak self] in MainActor.assumeIsolated { self?.release() } }
    }

    func release() {
        guard id != .invalid else { return }
        UIApplication.shared.endBackgroundTask(id)
        id = .invalid
    }
}

extension Outbox {
    private static let work = "com.teamofsilicons.beetle.outbox"

    /// What waits goes also with Beetle closed: iOS wakes it for that. Named before the app has finished launching.
    static func asleep() {
        BGTaskScheduler.shared.register(forTaskWithIdentifier: work, using: nil) { task in
            let run = Task { @MainActor in
                let waits = Beetle.repo.signedIn ? await flush() : false
                if waits { wakeLater() }
                task.setTaskCompleted(success: !waits)
            }
            task.expirationHandler = { run.cancel() }
        }
    }

    static func wakeLater() {
        let req = BGProcessingTaskRequest(identifier: work)
        req.requiresNetworkConnectivity = true
        req.requiresExternalPower = false
        try? BGTaskScheduler.shared.submit(req)
    }
}

extension ChatCache {
    /// "-2": the first kept threads could hold a silicon's other sessions as messages; they are left behind.
    static func place() -> URL {
        try? FileManager.default.removeItem(at: Config.caches.appendingPathComponent("chat-threads", isDirectory: true))
        return Config.caches.appendingPathComponent("chat-threads-2", isDirectory: true)
    }
}

extension ChatModel {
    /// What the share sheet handed over.
    func takeShared(_ s: SharedItems) { take(s.text, files: s.files.map { ($0.url, $0.name, $0.mime) }) }
}
