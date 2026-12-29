import Foundation

/// What a silicon sent for its person to see or answer where they are (`beetle-interface phone notify`, `ask`). Beetle keeps them in one list for all their devices (GET /api/phone/inbox).
struct SentItem: Hashable, Sendable, Identifiable {
    var seq = 0
    var id = ""
    var kind = ""
    var silicon: Who?
    var handle: String?
    var title = ""
    var text = ""
    var link: String?
    var chat: String?
    var options: [String] = []
    var at: Date?
    var answered = false
    /// Of a `permit`: the part it is about, and the device that is asked.
    var part = ""
    var target: String?

    init(_ j: JSON) {
        seq = j.i("seq"); id = j.s("id"); kind = j.s("kind"); silicon = j.opt("silicon", Who.init); handle = j.so("handle")
        title = j.s("title"); text = j.s("text"); link = j.so("link")?.nilIfBlank; chat = j.so("chat")?.nilIfBlank
        options = j.strings("options"); at = j.so("at").flatMap(When.parse); answered = j["answered"].isObject
        part = j.s("part"); target = j.so("target")
    }

    /// The answers of a question: what the silicon gave, else yes or no.
    var choices: [String] { Array((options.isEmpty ? ["Yes", "No"] : options).prefix(3)) }
}

/// How far that list was read here, and which of it are up as notifications.
struct InboxRead: Equatable {
    var last: Int
    /// By id, with the place in the list.
    var up: [String: Int]

    init(last: Int = 0, up: [String: Int] = [:]) { self.last = last; self.up = up }
    init(_ j: JSON) { last = j.i("last"); up = (j["up"].object ?? [:]).compactMapValues { $0.double.map { Int($0) } } }
    var json: JSON { .of(["last": last, "up": JSON.object(up.mapValues { .number(Double($0)) })]) }

    /// The kinds a Mac shows here: an alarm, a photo or a widget is for a phone, and who asks to use this Mac is told by itself (ThisMac).
    static let kinds: Set<String> = ["notify", "ask", "permit"]
    /// One from longer ago is not news any more (Beetle was closed; a phone had it).
    static let fresh: TimeInterval = 600
    /// Beetle asks about a permit for as long as this.
    static let waits: TimeInterval = 12 * 3600

    /// From where to read: what is up is looked at again, since it may have been answered.
    var after: Int { min(last, (up.values.min() ?? .max) - 1) }

    /// Takes a page of the list, read after `from` up to `seq`. What is new is to be told of; what is up and was answered, or is gone, not any more.
    mutating func take(_ page: [SentItem], from: Int, seq: Int, now: Date = Date()) -> (new: [SentItem], over: [String]) {
        let by = Dictionary(page.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        let over = up.filter { id, at in at > from && at <= seq && by[id].map(\.answered) ?? true }.map(\.key)
        for id in over { up[id] = nil }
        let new = page.filter { i in
            i.seq > last && !i.answered && Self.kinds.contains(i.kind) && i.at.map { now.timeIntervalSince($0) < (i.kind == "permit" ? Self.waits : Self.fresh) } ?? false
        }
        for i in new { up[i.id] = i.seq }
        last = max(last, seq)
        return (new, over.sorted())
    }
}

/// What a silicon is doing, in a few words anyone who can see it may read ("Using git"). It counts only while the silicon runs.
struct Doing: Hashable, Sendable {
    var say = ""
    var since: String?
    init?(_ j: JSON) { guard j.isObject, let s = j.so("say")?.nilIfBlank else { return nil }; say = s; since = j.so("since") }
}
