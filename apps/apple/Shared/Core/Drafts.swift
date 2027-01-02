import Foundation
import CryptoKit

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

    var isEmpty: Bool { text.isEmpty && replyTo == nil && attachments.isEmpty }

    /// Match the chat list's server preview while this change is still on the device.
    var preview: String? {
        let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        if !line.isEmpty { return line.count > 160 ? String(line.prefix(159)) + "…" : line }
        if attachments.contains(where: \.voice) { return "Voice note" }
        if attachments.contains(where: { $0.gif != nil }) { return "GIF" }
        if let first = attachments.first { return first.name.nilIfBlank ?? "Attachment" }
        return replyTo == nil ? nil : "Reply"
    }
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
    /// There was no connection: it goes by itself once the device is online (Outbox).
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
             "attachments": JSON.array(attachments.map { a in a.sticker != nil ? JSON.of(["sticker": JSON.of(["id": a.sticker?.id])]) : a.gif != nil ? JSON.of(["gif": a.gif?.json]) : JSON.of(["ref": a.ref]) }),
             "reply_to": replyTo, "nonce": nonce, "model": model])
    }
}

struct DraftState: Equatable, Sendable {
    var draft: Draft?
    var version = ""
    var change: String?
    /// Only a write that actually started can explain a newer DM version after a lost reply.
    var attempted = false
    var previousChange: String?
    var other: Draft?
    var otherVersion = ""

    init(draft: Draft? = nil, version: String = "") { self.draft = draft; self.version = version }

    init(_ j: JSON) {
        draft = j.opt("draft", Draft.init); version = j.s("version"); change = j.so("change")
        attempted = j.b("attempted"); previousChange = j.so("previousChange")
        other = j.opt("other", Draft.init); otherVersion = j.s("otherVersion")
    }

    var json: JSON {
        .of(["draft": draft?.json, "version": version, "change": change, "attempted": attempted,
             "previousChange": previousChange, "other": other?.json, "otherVersion": otherVersion])
    }

    var request: JSON {
        let safe = draft.map { value in
            let files = value.attachments.map { file in
                file.gif.map { JSON.of(["gif": $0.json]) } ?? JSON.of(["ref": file.ref])
            }
            return JSON.of(["text": value.text, "replyTo": value.replyTo, "replyFrom": value.replyFrom,
                            "replyText": value.replyText, "attachments": JSON.array(files)])
        }
        return .of(["draft": safe ?? JSON.null, "version": version, "change": change, "previousChange": previousChange])
    }

    /// A preview signals a change. Only the full draft can replace the composer.
    func needsRead(for item: RailItem) -> Bool {
        other == nil && (item.draftVersion != version || (item.draftPreview != nil && draft == nil && change == nil))
    }

    /// nil means use the server preview. An empty string masks it during an unsynced clear.
    var pendingPreview: String? {
        change == nil ? nil : (draft?.preview ?? "")
    }

    mutating func edit(_ value: Draft) {
        if attempted { previousChange = change }
        attempted = false
        draft = value.isEmpty ? nil : value
        change = UUID().uuidString
    }

    mutating func answered(_ sent: DraftState, remote: Draft?, rev: String, conflict: Bool, editing: Bool = false) {
        if self != sent {
            if sent.change != nil && !conflict && version == sent.version { version = rev; previousChange = nil }
        } else if conflict && draft != nil {
            attempted = false
            previousChange = nil
            other = remote; otherVersion = rev
        } else if change != nil && !conflict {
            self = DraftState(draft: draft, version: rev)
        } else if !editing && (version != rev || change != nil) {
            // During a message edit the previous composer is held separately. Wait until it
            // is restored before adopting a new cloud revision, or it can overwrite that revision.
            self = DraftState(draft: remote, version: rev)
        }
    }

    mutating func answered(_ sent: DraftState, response: JSON, editing: Bool = false) throws {
        guard case let .string(revision) = response["version"], let value = response.object?["draft"],
              value.isNull || value.isObject else { throw CocoaError(.coderReadCorrupt) }
        let remote = response.opt("draft", Draft.init)
        guard remote?.attachments.allSatisfy({ $0.local == nil && ($0.ref != nil || $0.gif != nil) }) != false else {
            throw CocoaError(.coderReadCorrupt)
        }
        answered(sent, remote: remote, rev: revision, conflict: response.b("conflict"), editing: editing)
    }
}

/// A whole record is replaced atomically among the app's own files (`Config.support`), which nothing purges.
/// Session expiry keeps the account's records isolated until it signs in again.
final class Drafts: @unchecked Sendable {
    /// Of the account in use, or of whom something is done for (`Acting`).
    static let shared: Drafts = { let d = Drafts(of: nil); d.takeOver(); return d }()
    private static let writing = NSLock()
    private var lock: NSLock { Self.writing }
    private static let root = Config.support.appendingPathComponent("ChatDrafts", isDirectory: true)
    private let who: Owner?

    private static func hash(_ key: String) -> String { SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined() }
    private func hash(_ key: String) -> String { Self.hash(key) }
    private var root: URL { Self.root }
    private static func folder(_ who: Owner) -> URL { root.appendingPathComponent(hash(who.base + "|" + who.accountId), isDirectory: true) }

    private var folder: URL? {
        guard let s = who ?? SessionStore.shared.owner, SessionStore.shared.has(s) else { return nil }
        return Self.folder(s)
    }

    /// An account's id changed: what was written there goes on under the new one.
    static func rename(_ old: Owner, _ new: Owner) {
        writing.withLock {
            let fm = FileManager.default, to = folder(new)
            guard fm.fileExists(atPath: folder(old).path), !fm.fileExists(atPath: to.path) else { return }
            try? fm.moveItem(at: folder(old), to: to)
        }
    }

    init(of who: Owner?) { self.who = who }

    private func takeOver() {
        #if os(iOS)
        // From when they were among the preferences.
        let d = Config.defaults
        for (key, raw) in d.dictionaryRepresentation() where key.hasPrefix("o:") || key.hasPrefix("d:") {
            guard let s = raw as? String, let json = JSON.parse(s) else { continue }
            var data = json
            if key.hasPrefix("d:") { var state = DraftState(); state.edit(Draft(json)); data = state.json }
            if write(key, data) { d.removeObject(forKey: key) }
        }
        #endif
    }

    private func read(_ key: String) -> JSON? {
        guard let url = folder?.appendingPathComponent(hash(key)), let data = try? Data(contentsOf: url) else { return nil }
        return JSON.parse(data)?["value"]
    }

    private func write(_ key: String, _ value: JSON?) -> Bool {
        guard var dir = folder else { return false }
        let url = dir.appendingPathComponent(hash(key))
        do {
            if let value {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                var flags = URLResourceValues()
                flags.isExcludedFromBackup = true
                try dir.setResourceValues(flags)
                try JSON.of(["key": key, "value": value]).data.write(to: url, options: Config.writing)
            } else if FileManager.default.fileExists(atPath: url.path) { try FileManager.default.removeItem(at: url) }
            return true
        } catch { return false }
    }

    func state(_ key: String) -> DraftState { read("d:" + key).map(DraftState.init) ?? DraftState() }
    func save(_ key: String, _ state: DraftState) -> Bool { write("d:" + key, state.json) }
    func recording(_ key: String) -> String? { read("r:" + key)?.string }
    @discardableResult func recording(_ key: String, _ file: URL?) -> Bool { write("r:" + key, file.map { .string($0.absoluteString) }) }

    func outbox(_ key: String) -> [Outgoing] {
        read("o:" + key)?.array.map(Outgoing.init) ?? []
    }

    @discardableResult func saveOutbox(_ key: String, _ items: [Outgoing]) -> Bool {
        write("o:" + key, items.isEmpty ? nil : JSON.array(items.map(\.json)))
    }

    func update(_ key: String, _ nonce: String, _ change: (Outgoing) -> Outgoing?) {
        lock.lock(); defer { lock.unlock() }
        saveOutbox(key, outbox(key).compactMap { $0.nonce == nonce ? change($0) : $0 })
    }

    func add(_ key: String, _ o: Outgoing) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return saveOutbox(key, outbox(key).filter { $0.nonce != o.nonce } + [o])
    }

    private func records(_ dir: URL) -> [JSON] {
        let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        return files.compactMap { url in (try? Data(contentsOf: url)).flatMap(JSON.parse) }
    }

    func outboxKeys() -> [String] {
        guard let folder else { return [] }
        return records(folder).compactMap { $0.s("key").hasPrefix("o:") ? String($0.s("key").dropFirst(2)) : nil }
    }

    func pending() -> [String] {
        guard let folder else { return [] }
        return records(folder).compactMap {
            let key = $0.s("key")
            return key.hasPrefix("r:") || (key.hasPrefix("d:") && $0["value"].so("change") != nil) ? String(key.dropFirst(2)) : nil
        }
    }

    /// Restore this account's known drafts into the offline list before the first network read.
    func restoringPreviews(in rail: Rail) -> Rail {
        guard let folder else { return rail }
        var saved = [String: DraftState]()
        for record in records(folder) where record.s("key").hasPrefix("d:") && record["value"]["draft"].isObject {
            saved[String(record.s("key").dropFirst(2))] = DraftState(record["value"])
        }
        func restore(_ item: RailItem) -> RailItem {
            var row = item
            let state = saved[item.key]
            row.draftPreview = state?.draft?.preview
            row.draftVersion = state?.version ?? ""
            return row
        }
        var result = rail
        result.items = rail.items.map(restore)
        result.hidden = rail.hidden.map(restore)
        return result
    }

    // If any record is unreadable, postpone cleanup rather than guessing which files are safe.
    func keptFolders() -> Set<String>? {
        let fm = FileManager.default
        guard let dirs = try? fm.contentsOfDirectory(at: root, includingPropertiesForKeys: nil) else { return nil }
        var kept = Set<String>()
        for dir in dirs {
            guard let files = try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil) else { return nil }
            for file in files {
                guard let data = try? Data(contentsOf: file), let item = JSON.parse(data) else { return nil }
                let value = item["value"]
                let paths = ([value["draft"], value["other"]] + value.array).flatMap { $0["attachments"].array.compactMap { $0.so("local") } }
                for path in paths + [value.string].compactMap({ $0 }) {
                    if let url = URL(string: path) { kept.insert(url.deletingLastPathComponent().lastPathComponent) }
                }
            }
        }
        return kept
    }

    func clearAll() { if let folder { try? FileManager.default.removeItem(at: folder) } }
}

/// Where a chat's routes are: a silicon's on this Beetle, or a conversation's.
func chatPath(_ key: String) -> String {
    if key.hasPrefix("s:") { return "/api/silicons/\(String(key.dropFirst(2)).enc)" }
    return "/api/chats/\(String(key.dropFirst(2)).enc)"
}
