import Foundation
import Network

/// Messages written with no connection (in a chat, or replied from a notification) wait on the Mac
/// and go by themselves once it is online again. Each keeps its nonce, so one that
/// went after all arrives only once.
@MainActor
enum Outbox {
    /// A waiting message went (`key`, `nonce` in userInfo): a chat on screen stops showing it as waiting.
    static let sent = Notification.Name("beetle.outbox.sent")

    private static var started = false
    private static var flushing: Task<Bool, Never>?
    private static var again: Task<Void, Never>?
    private static var tries = 0
    private static let monitor = NWPathMonitor()
    private static var online = true

    /// Once, as the app starts.
    static func start() {
        guard !started else { return }
        started = true
        // The moment the Mac is online again, what waits goes.
        monitor.pathUpdateHandler = { path in
            let ok = path.status == .satisfied
            Task { @MainActor in
                let was = online
                online = ok
                if ok && !was { tries = 0; later(); ChatModel.resumeDrafts() }
            }
        }
        monitor.start(queue: DispatchQueue(label: "com.teamofsilicons.beetle.outbox.path", qos: .utility))
        // Signed out: the chats kept on this Mac go with the sign-in.
        NotificationCenter.default.addObserver(forName: SessionStore.changed, object: nil, queue: .main) { _ in
            Task { @MainActor in
                if SessionStore.shared.owner == nil {
                    again?.cancel()
                    ChatModel.forgetAll()
                    ChatFiles.clearCache()
                }
            }
        }
        ChatFiles.sweep()
        ChatCache.start()
        // What was still on its way when Beetle last closed waits like the rest, and goes now (its nonce
        // keeps it from arriving twice). No chat is open yet that could hold an older copy.
        for key in Beetle.drafts.outboxKeys() {
            for o in Beetle.drafts.outbox(key) where !o.waiting && !o.failed { Beetle.drafts.update(key, o.nonce) { var x = $0; x.waiting = true; return x } }
        }
        if waiting { later() }
    }

    /// Whether anything waits for a connection, in any chat.
    static var waiting: Bool {
        Beetle.drafts.outboxKeys().contains { key in Beetle.drafts.outbox(key).contains { $0.waiting } }
    }

    /// Sends what waits as soon as there is a connection (now, if there is one).
    static func later() {
        guard Beetle.repo.signedIn, waiting else { return }
        again?.cancel()
        again = Task {
            var waits = await flush()
            // One more came to wait while those went.
            if !waits, waiting, !Task.isCancelled { waits = await flush() }
            guard waits, !Task.isCancelled else { tries = 0; return }
            // Still no way through: tried again, a little later each time.
            tries += 1
            try? await Task.sleep(nanoseconds: UInt64(min(300.0, 15.0 * pow(2.0, Double(min(tries, 5) - 1))) * 1_000_000_000))
            if !Task.isCancelled { later() }
        }
    }

    /// Tries each waiting message once, a chat's in the order they were written: when one can't go, those after
    /// it wait with it. True when something still waits for a better moment (no
    /// connection after all, or Beetle busy); a message Beetle refuses is marked not sent instead.
    @discardableResult
    static func flush() async -> Bool {
        if let flushing { return await flushing.value }
        let run = Task { @MainActor () -> Bool in
            guard let owner = SessionStore.shared.owner else { return false }
            var again = false
            for key in Beetle.drafts.outboxKeys() {
                for o in Beetle.drafts.outbox(key) where o.waiting {
                    guard owner == SessionStore.shared.owner else { return false }
                    // With files that never reached Beetle: its chat sends those first, then it.
                    if !ChatModel.ready(o) {
                        if await ChatModel.of(key).resend(o.nonce) { again = true; break }
                        continue
                    }
                    do {
                        try await Beetle.api.post("\(chatPath(key))/chat?account=\(owner.accountId.enc)", o.body)
                        guard owner == SessionStore.shared.owner else { return false }
                        Beetle.drafts.update(key, o.nonce) { _ in nil }
                        ChatModel.changed(key, o.nonce)
                        Beetle.notifier.take(back: "waiting:\(key)")
                        NotificationCenter.default.post(name: sent, object: nil, userInfo: ["key": key, "nonce": o.nonce])
                    } catch {
                        guard owner == SessionStore.shared.owner else { return false }
                        let e = error as? ApiError ?? .unreachable
                        if e.offline || e.status >= 500 { again = true; break }
                        Beetle.drafts.update(key, o.nonce) { var x = $0; x.waiting = false; x.failed = true; return x }
                        ChatModel.changed(key, o.nonce)
                    }
                }
            }
            return again
        }
        flushing = run
        let out = await run.value
        flushing = nil
        return out
    }

    /// Sends `text` to the chat `key` from outside its page (a notification's reply): its chat does it, as
    /// with any other message, so it waits if the Mac is offline. True once Beetle has it.
    static func send(key: String, text: String) async -> Bool {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty, words.utf16.count <= 40_000, Beetle.repo.signedIn else { return false }
        return await ChatModel.of(key).sayAndWait(words)
    }
}
