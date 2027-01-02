import Foundation
import Network

/// Messages written with no connection (in a chat, or replied from a notification) wait on the device
/// and go by themselves once it is online again (on a phone also with Beetle closed). Each keeps its nonce, so one that
/// went after all arrives only once. What waits in an account that isn't the one in use goes too, as that account.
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

    /// Once, as the app starts (before it has finished launching: on a phone the system's background work is named there).
    static func start() {
        guard !started else { return }
        started = true
        asleep()
        // The moment the device is online again, what waits goes.
        monitor.pathUpdateHandler = { path in
            let ok = path.status == .satisfied
            Task { @MainActor in
                let was = online
                online = ok
                if ok && !was { tries = 0; later(); ChatModel.resumeDrafts() }
            }
        }
        monitor.start(queue: DispatchQueue(label: "com.teamofsilicons.beetle.outbox.path", qos: .utility))
        // Signed out everywhere: nothing waits any more.
        NotificationCenter.default.addObserver(forName: SessionStore.changed, object: nil, queue: .main) { _ in
            Task { @MainActor in if SessionStore.shared.all.isEmpty { again?.cancel() } }
        }
        ChatFiles.sweep()
        ChatCache.start()
        // What was still on its way when Beetle last closed waits like the rest, and goes now (its nonce
        // keeps it from arriving twice). No chat is open yet that could hold an older copy.
        for who in owners {
            let drafts = Drafts(of: who)
            for key in drafts.outboxKeys() {
                for o in drafts.outbox(key) where !o.waiting && !o.failed { drafts.update(key, o.nonce) { var x = $0; x.waiting = true; return x } }
            }
        }
        if waiting { later() }
    }

    private static var owners: [Owner] { SessionStore.shared.all.map(\.owner) }

    /// Whether anything waits for a connection, in any chat of any account here.
    static var waiting: Bool {
        owners.contains { let d = Drafts(of: $0); return d.outboxKeys().contains { key in d.outbox(key).contains { $0.waiting } } }
    }

    /// Sends what waits as soon as there is a connection (now, if there is one).
    static func later() {
        guard waiting else { return }
        again?.cancel()
        again = Task {
            var waits = await flush()
            // One more came to wait while those went.
            if !waits, waiting, !Task.isCancelled { waits = await flush() }
            guard waits, !Task.isCancelled else { tries = 0; return }
            // Still no way through: a phone wakes Beetle for it once there is a network, and while
            // the app is open it is tried again, a little later each time.
            wakeLater()
            tries += 1
            try? await Task.sleep(nanoseconds: UInt64(min(300.0, 15.0 * pow(2.0, Double(min(tries, 5) - 1))) * 1_000_000_000))
            if !Task.isCancelled { later() }
        }
    }

    /// Changes a kept message, also in its chat if that is held in memory.
    private static func change(_ who: Owner, _ key: String, _ nonce: String, _ to: (Outgoing) -> Outgoing?) {
        Drafts(of: who).update(key, nonce, to)
        ChatModel.outboxChanged(key, of: who)
    }

    /// Tries each waiting message once, a chat's in the order they were written: where one has to wait on, so
    /// do those after it. True when something still waits for a better moment (no connection after all, or
    /// Beetle busy); a message Beetle refuses is marked not sent instead, and the next one goes.
    @discardableResult
    static func flush() async -> Bool {
        if let flushing { return await flushing.value }
        let run = Task { @MainActor () -> Bool in
            var again = false
            for who in owners { if await flush(who) { again = true } }
            return again
        }
        flushing = run
        let out = await run.value
        flushing = nil
        return out
    }

    private static func flush(_ who: Owner) async -> Bool {
        let drafts = Drafts(of: who), api = Api.of(who), store = SessionStore.shared
        var again = false
        for key in drafts.outboxKeys() {
            chat: for o in drafts.outbox(key) where o.waiting {
                guard store.has(who) else { return false }
                // With files that never reached Beetle: its chat sends those first, then it.
                if !ChatModel.ready(o) {
                    if await ChatModel.of(key, of: who).resend(o.nonce) { again = true; break chat }
                    continue
                }
                do {
                    try await api.post("\(chatPath(key))/chat?account=\(who.accountId.enc)", o.body)
                    guard store.has(who) else { return false }
                    change(who, key, o.nonce) { _ in nil }
                    went(who, key, o.nonce)
                } catch {
                    guard store.has(who) else { return false }
                    let e = error as? ApiError ?? .unreachable
                    if e.offline || e.status >= 500 { again = true; break chat }
                    change(who, key, o.nonce) { var x = $0; x.waiting = false; x.failed = true; return x }
                }
            }
        }
        return again
    }

    private static func went(_ who: Owner, _ key: String, _ nonce: String) {
        NotificationCenter.default.post(name: sent, object: nil, userInfo: ["key": key, "nonce": nonce, "for": who])
    }

    /// Sends `text` to the chat `key` from outside its page (a notification's reply, Siri, a widget):
    /// through the outbox like any other message, so it waits if there is no connection. True once
    /// Beetle has it. As the account in use, or the one this is done for (`Acting`), to the end.
    @discardableResult
    static func send(key: String, text: String, replyTo: String? = nil) async -> Bool {
        let words = text.trimmingCharacters(in: .whitespacesAndNewlines), store = SessionStore.shared
        guard !words.isEmpty, words.utf16.count <= 40_000, let who = store.owner, store.has(who) else { return false }
        let api = Api.of(who)
        let o = Outgoing(nonce: ChatModel.nonce(), text: words, replyTo: replyTo)
        guard Drafts(of: who).add(key, o) else { return false }
        ChatModel.outboxChanged(key, of: who)
        if let item = Beetle.repos.of(who).item(key) {
            Beetle.notifier.sent(key: key, title: item.name, who: item.who, group: item.isGroup, of: who)
            if item.isSilicon { Working.expect(key: key, title: item.name, who: item.who, of: who) }
        }
        var tries = 0
        while true {
            do {
                guard store.has(who) else { return false }
                try await api.post("\(chatPath(key))/chat?account=\(who.accountId.enc)", o.body)
                guard store.has(who) else { return false }
                change(who, key, o.nonce) { _ in nil }
                went(who, key, o.nonce)
                return true
            } catch {
                guard store.has(who) else { return false }
                let e = error as? ApiError ?? .unreachable
                let soft = e.offline || e.status >= 500
                tries += 1
                if soft && tries < 3 {
                    try? await Task.sleep(nanoseconds: UInt64(1_000_000_000 * tries))
                    continue
                }
                // No connection: it waits and goes by itself. Refused: it stays in its chat as not sent.
                change(who, key, o.nonce) { var x = $0; x.waiting = soft; x.failed = !soft; return x }
                if soft { later() }
                return false
            }
        }
    }
}
