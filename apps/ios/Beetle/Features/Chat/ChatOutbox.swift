import Foundation
import BackgroundTasks
import Network

/// Messages written with no connection (in a chat, or replied from a notification) wait on the phone
/// and go by themselves once it is online again, app open or not. Each keeps its nonce, so one that
/// went after all arrives only once.
@MainActor
enum Outbox {
    /// A waiting message went (`key`, `nonce` in userInfo): a chat on screen stops showing it as waiting.
    static let sent = Notification.Name("beetle.outbox.sent")

    private static let work = "com.teamofsilicons.beetle.outbox"
    private static var started = false
    private static var flushing: Task<Bool, Never>?
    private static var again: Task<Void, Never>?
    private static var tries = 0
    private static let monitor = NWPathMonitor()
    private static var online = true

    /// Once, as the app starts (before it has finished launching: the system's background work is named here).
    static func start() {
        guard !started else { return }
        started = true
        BGTaskScheduler.shared.register(forTaskWithIdentifier: work, using: nil) { task in
            let run = Task { @MainActor in
                let waits = Beetle.repo.signedIn ? await flush() : false
                if waits { schedule() }
                task.setTaskCompleted(success: !waits)
            }
            task.expirationHandler = { run.cancel() }
        }
        // The moment the phone is online again, what waits goes.
        monitor.pathUpdateHandler = { path in
            let ok = path.status == .satisfied
            Task { @MainActor in
                let was = online
                online = ok
                if ok && !was { tries = 0; later(); ChatModel.resumeDrafts() }
            }
        }
        monitor.start(queue: DispatchQueue(label: "com.teamofsilicons.beetle.outbox.path", qos: .utility))
        // Signed out: the chats kept on the phone go with the sign-in.
        NotificationCenter.default.addObserver(forName: SessionStore.changed, object: nil, queue: .main) { _ in
            Task { @MainActor in
                if SessionStore.shared.current == nil {
                    again?.cancel()
                    ChatModel.forgetAll()
                    ChatFiles.clearCache()
                }
            }
        }
        ChatFiles.sweep()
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
            let waits = await flush()
            guard waits, !Task.isCancelled else { tries = 0; return }
            // Still no way through: the system wakes Beetle for it once there is a network, and while
            // the app is open it is tried again, a little later each time.
            schedule()
            tries += 1
            try? await Task.sleep(nanoseconds: UInt64(min(300.0, 15.0 * pow(2.0, Double(min(tries, 5) - 1))) * 1_000_000_000))
            if !Task.isCancelled { later() }
        }
    }

    private static func schedule() {
        let req = BGProcessingTaskRequest(identifier: work)
        req.requiresNetworkConnectivity = true
        req.requiresExternalPower = false
        try? BGTaskScheduler.shared.submit(req)
    }

    /// Changes a kept message, also in its chat if that is held in memory.
    private static func change(_ key: String, _ nonce: String, _ to: (Outgoing) -> Outgoing?) {
        Beetle.drafts.update(key, nonce, to)
        ChatModel.outboxChanged(key)
    }

    /// Tries each waiting message once, a chat's in the order they were written: where one has to wait on, so
    /// do those after it. True when something still waits for a better moment (no connection after all, or
    /// Beetle busy); a message Beetle refuses is marked not sent instead, and the next one goes.
    @discardableResult
    static func flush() async -> Bool {
        if let flushing { return await flushing.value }
        let run = Task { @MainActor () -> Bool in
            guard let owner = SessionStore.shared.owner else { return false }
            var again = false
            for key in Beetle.drafts.outboxKeys() {
                chat: for o in Beetle.drafts.outbox(key) where o.waiting {
                    guard owner == SessionStore.shared.owner else { return false }
                    // With files that never reached Beetle: its chat sends those first, then it.
                    if !ChatModel.ready(o) {
                        if await ChatModel.of(key).resend(o.nonce) { again = true; break chat }
                        continue
                    }
                    do {
                        try await Beetle.api.post("\(chatPath(key))/chat?account=\(owner.accountId.enc)", o.body)
                        guard owner == SessionStore.shared.owner else { return false }
                        change(key, o.nonce) { _ in nil }
                        NotificationCenter.default.post(name: sent, object: nil, userInfo: ["key": key, "nonce": o.nonce])
                    } catch {
                        guard owner == SessionStore.shared.owner else { return false }
                        let e = error as? ApiError ?? .unreachable
                        if e.offline || e.status >= 500 { again = true; break chat }
                        change(key, o.nonce) { var x = $0; x.waiting = false; x.failed = true; return x }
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

    /// Sends `text` to the chat `key` from outside its page (a notification's reply, Siri, a widget):
    /// through the outbox like any other message, so it waits if the phone is offline. True once
    /// Beetle has it.
    @discardableResult
    static func send(key: String, text: String, replyTo: String? = nil) async -> Bool {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !words.isEmpty, words.utf16.count <= 40_000, Beetle.repo.signedIn, let owner = SessionStore.shared.owner else { return false }
        let o = Outgoing(nonce: ChatModel.nonce(), text: words, replyTo: replyTo)
        guard Beetle.drafts.add(key, o) else { return false }
        ChatModel.outboxChanged(key)
        if let item = Beetle.repo.item(key) {
            Beetle.notifier.sent(key: key, title: item.name, who: item.who, group: item.isGroup)
            if item.isSilicon { Working.expect(key: key, title: item.name, who: item.who) }
        }
        var tries = 0
        while true {
            do {
                guard owner == SessionStore.shared.owner else { return false }
                try await Beetle.api.post("\(chatPath(key))/chat?account=\(owner.accountId.enc)", o.body)
                guard owner == SessionStore.shared.owner else { return false }
                change(key, o.nonce) { _ in nil }
                NotificationCenter.default.post(name: sent, object: nil, userInfo: ["key": key, "nonce": o.nonce])
                return true
            } catch {
                guard owner == SessionStore.shared.owner else { return false }
                let e = error as? ApiError ?? .unreachable
                let soft = e.offline || e.status >= 500
                tries += 1
                if soft && tries < 3 {
                    try? await Task.sleep(nanoseconds: UInt64(1_000_000_000 * tries))
                    continue
                }
                // No connection: it waits and goes by itself. Refused: it stays in its chat as not sent.
                change(key, o.nonce) { var x = $0; x.waiting = soft; x.failed = !soft; return x }
                if soft { later() }
                return false
            }
        }
    }
}
