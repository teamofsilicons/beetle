import Foundation

/// What the carbon typed and has not sent: kept per chat, the moment it changes.
struct Draft: Hashable, Sendable {
    var text = ""
    var replyTo: String?
    var replyFrom: String?
    var replyText: String?
    var attachments: [Attachment] = []

    init(text: String = "", replyTo: String? = nil, replyFrom: String? = nil, replyText: String? = nil, attachments: [Attachment] = []) {
        self.text = text; self.replyTo = replyTo; self.replyFrom = replyFrom; self.replyText = replyText; self.attachments = attachments
    }

    init(_ j: JSON) {
        text = j.s("text"); replyTo = j.so("replyTo"); replyFrom = j.so("replyFrom"); replyText = j.so("replyText")
        attachments = j.list("attachments", Attachment.init)
    }

    var json: JSON {
        .of(["text": text, "replyTo": replyTo, "replyFrom": replyFrom, "replyText": replyText, "attachments": JSON.array(attachments.map(\.json))])
    }

    var isEmpty: Bool { text.isBlank && replyTo == nil && attachments.isEmpty }
}

/// A message on its way: kept until Beetle has it, sent again with the same nonce so it arrives once.
struct Outgoing: Hashable, Sendable, Identifiable {
    var nonce: String
    var text: String
    var attachments: [Attachment] = []
    var replyTo: String?
    var model: String?
    var at: String
    var failed = false
    /// There was no connection: it goes by itself once the phone is online (Outbox).
    var waiting = false

    var id: String { nonce }

    init(nonce: String = UUID().uuidString.lowercased(), text: String, attachments: [Attachment] = [], replyTo: String? = nil, model: String? = nil, at: String = When.iso(), failed: Bool = false, waiting: Bool = false) {
        self.nonce = nonce; self.text = text; self.attachments = attachments; self.replyTo = replyTo; self.model = model
        self.at = at; self.failed = failed; self.waiting = waiting
    }

    init(_ j: JSON) {
        nonce = j.s("nonce"); text = j.s("text"); attachments = j.list("attachments", Attachment.init); replyTo = j.so("replyTo")
        model = j.so("model"); at = j.s("at"); failed = j.b("failed"); waiting = j.b("waiting")
    }

    var json: JSON {
        .of(["nonce": nonce, "text": text, "attachments": JSON.array(attachments.map(\.json)), "replyTo": replyTo, "model": model,
             "at": at, "failed": failed, "waiting": waiting])
    }

    /// What Beetle's chat route takes for it (server/routes-chat.js).
    var body: JSON {
        .of(["text": text,
             "attachments": JSON.array(attachments.map { a in a.gif != nil ? JSON.of(["gif": a.gif?.json]) : JSON.of(["ref": a.ref]) }),
             "reply_to": replyTo, "nonce": nonce, "model": model])
    }
}

/// Drafts and messages not sent yet, per chat, written the moment they change: whatever the carbon
/// typed is still there after the app is closed, killed or the phone restarts. In the app group, so a
/// reply from a notification or the share sheet lands in the same place.
final class Drafts: @unchecked Sendable {
    static let shared = Drafts()
    private let d = Config.defaults
    private let lock = NSLock()

    func draft(_ key: String) -> Draft? {
        d.string(forKey: "d:" + key).flatMap(JSON.parse).map(Draft.init)
    }

    func saveDraft(_ key: String, _ draft: Draft?) {
        if let draft, !draft.isEmpty { d.set(draft.json.text, forKey: "d:" + key) } else { d.removeObject(forKey: "d:" + key) }
    }

    func outbox(_ key: String) -> [Outgoing] {
        d.string(forKey: "o:" + key).flatMap(JSON.parse)?.array.map(Outgoing.init) ?? []
    }

    func saveOutbox(_ key: String, _ items: [Outgoing]) {
        if items.isEmpty { d.removeObject(forKey: "o:" + key) } else { d.set(JSON.array(items.map(\.json)).text, forKey: "o:" + key) }
    }

    /// The saved outbox of `key`, with one message changed (or gone, for nil).
    func update(_ key: String, _ nonce: String, _ change: (Outgoing) -> Outgoing?) {
        lock.lock(); defer { lock.unlock() }
        saveOutbox(key, outbox(key).compactMap { $0.nonce == nonce ? change($0) : $0 })
    }

    func add(_ key: String, _ o: Outgoing) {
        lock.lock(); defer { lock.unlock() }
        saveOutbox(key, outbox(key).filter { $0.nonce != o.nonce } + [o])
    }

    /// The chats with messages not sent yet.
    func outboxKeys() -> [String] {
        d.dictionaryRepresentation().keys.filter { $0.hasPrefix("o:") }.map { String($0.dropFirst(2)) }
    }

    func clearAll() {
        for k in d.dictionaryRepresentation().keys where k.hasPrefix("o:") || k.hasPrefix("d:") { d.removeObject(forKey: k) }
    }
}

/// Where a chat's routes are: a silicon's on this Beetle, or a conversation's.
func chatPath(_ key: String) -> String {
    if key.hasPrefix("s:") { return "/api/silicons/\(String(key.dropFirst(2)).enc)" }
    return "/api/chats/\(String(key.dropFirst(2)).enc)"
}
