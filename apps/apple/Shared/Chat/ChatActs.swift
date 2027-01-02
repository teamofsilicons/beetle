import Foundation

// What a message's menu offers and what each choice needs, as the web does it (web/tab/tab.js
// messageItems, infoCard; web/tabhost.js inspectDialog; web/app.js forwardDialog). Nothing here
// draws: it is the part that can be tried without a phone.

/// What a message's menu offers, in its order.
enum ChatAct: Hashable { case reply, copy, forward, edit, pin, unpin, select, info, inspect, delete, reactions, react, edits, pack }

/// An emoji given to a message, beside any the carbon gave it before, or (`remove`) that one taken
/// back. `image`: a custom emoji's picture, sent with it so it is given as that picture.
struct ChatReact: Hashable {
    var emoji: String
    var image: String?
    var remove = false
}

/// One thing a held message offers: something done with it (`act`), or a file of it saved (`save`).
struct ChatActItem: Identifiable, Hashable {
    var id: String
    var title: String
    var icon: String
    var act: ChatAct?
    var save: Attachment?
    var danger = false
    /// One a silicon added (its action's id).
    var iface: String?
}

enum ChatActs {
    /// Whose words are Markdown: a silicon's, and a silicon's passed on by someone (a forwarded message).
    static func marked(_ e: Entry) -> Bool { e.role == "silicon" || e.from?.isSilicon == true || e.forwardedSilicon }

    /// Silicon DM holds it, so it can be forwarded, edited and deleted there (`dm`: this sign-in carries Silicon DM).
    static func held(_ e: Entry, dm: Bool) -> Bool { dm && !(e.code ?? "").isBlank }

    /// What Copy copies: the words as they read in the bubble, so they read the same pasted anywhere.
    static func copyable(_ e: Entry) -> String {
        guard e.bubbly else { return "" }
        return (marked(e) ? ChatWords.unmark(e.text, copy: true) : e.text).trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// The emoji a message's menu offers at once (web/tab/tab.js QUICK).
    static let quick = ["👍", "❤️", "😂", "😮", "😢", "🙏"]

    /// What can be reacted to: a message Beetle holds (one still on its way is not in the thread yet).
    static func reactable(_ e: Entry) -> Bool { e.bubbly && !e.id.isEmpty && !e.id.hasPrefix("local-") }

    /// The same emoji, however it was written (with or without the mark that asks for its colour).
    static func same(_ a: String, _ b: String) -> Bool { a.replacingOccurrences(of: "\u{FE0F}", with: "") == b.replacingOccurrences(of: "\u{FE0F}", with: "") }

    /// Which of the quick emoji the carbon gave a message (more than one, when given from Silicon DM's own app).
    static func given(_ e: Entry) -> [String] { quick.filter { q in e.reactions.contains { $0.mine && same($0.emoji, q) } } }

    /// What a tap on a quick emoji sends: that emoji given, or taken back when it is one they gave
    /// (as the message has it written, so it is the same one that goes).
    static func tapped(_ emoji: String, on e: Entry) -> ChatReact {
        if let r = e.reactions.first(where: { $0.mine && same($0.emoji, emoji) }) { return ChatReact(emoji: r.emoji, remove: true) }
        return ChatReact(emoji: emoji)
    }

    /// What a tap on a chip under a message sends: the carbon's own taken back, anyone else's given too.
    static func tapped(_ r: Reaction) -> ChatReact { r.mine ? ChatReact(emoji: r.emoji, remove: true) : ChatReact(emoji: r.emoji, image: r.image) }

    /// A message's reactions as they will be once Beetle has done `r`: what is shown the moment
    /// the carbon reacts, until Beetle's own answer replaces it.
    static func reacted(_ list: [Reaction], _ r: ChatReact) -> [Reaction] {
        var out = list
        let at = out.firstIndex { same($0.emoji, r.emoji) }
        if r.remove {
            guard let at, out[at].mine else { return list }
            if out[at].count <= 1 { out.remove(at: at); return out }
            out[at].count -= 1
            out[at].mine = false
            out[at].names.removeAll { $0 == "You" }
            out[at].who.removeAll { $0.me }
            return out
        }
        if let at {
            guard !out[at].mine else { return list }
            out[at].count += 1
            out[at].mine = true
            out[at].names.append("You")
            return out
        }
        out.append(Reaction(.of(["emoji": r.emoji, "count": 1, "mine": true, "names": JSON.array([.string("You")]), "image": r.image])))
        return out
    }

    /// What is sent to Beetle for it.
    static func body(_ r: ChatReact) -> JSON {
        .of(["emoji": r.emoji, "remove": r.remove ? true : nil, "image": r.remove ? nil : r.image])
    }

    /// What a held message offers, in the order it is listed (web/tab/tab.js messageItems): what
    /// Silicon DM does (forward, edit, delete) only for a message it holds, saving a file where
    /// there is one, and deleting last.
    static func items(for e: Entry, acts: [ChatAct], extra: [ChatActItem] = []) -> [ChatActItem] {
        var out: [ChatActItem] = []
        func add(_ act: ChatAct, _ title: String, _ icon: String, danger: Bool = false) {
            if acts.contains(act) { out.append(ChatActItem(id: title, title: title, icon: icon, act: act, danger: danger)) }
        }
        add(.reply, "Reply", Ph.arrowBendUpLeft)
        add(.copy, "Copy", Ph.copy)
        add(.forward, "Forward", Ph.arrowBendUpRight)
        add(.edit, "Edit", Ph.pencilSimple)
        add(.pin, "Pin", Ph.pushPin)
        add(.unpin, "Unpin", Ph.pushPinSlash)
        add(.select, "Select", Ph.checkCircle)
        if !acts.isEmpty, let a = e.attachments.first(where: { $0.kind == "file" || $0.kind == "image" || $0.kind == "video" || ($0.kind == "audio" && !$0.voice) }) {
            out.append(ChatActItem(id: "Save", title: "Save \(a.name.isBlank ? "file" : a.name)", icon: Ph.downloadSimple, save: a))
        }
        if !acts.isEmpty, !e.reactions.isEmpty { out.append(ChatActItem(id: "Reactions", title: "Reactions", icon: Ph.smiley, act: .reactions)) }
        add(.pack, "Sticker pack", Ph.sticker)
        if !acts.isEmpty { out += extra }
        add(.info, "Info", Ph.info)
        add(.inspect, "Inspect", Ph.code)
        add(.delete, "Delete", Ph.trash, danger: true)
        return out
    }

    /// The same in groups, as a menu on a desktop has them: what is done with the message; what else there is, with what a
    /// silicon added; what is known of it; and deleting, by itself. (web/tab/tab.js messageItems, Talk/Bubble.cs on Windows)
    static func groups(_ items: [ChatActItem]) -> [[ChatActItem]] {
        var out: [[ChatActItem]] = [[], [], [], []]
        for i in items {
            switch i.act {
            case .reply, .copy, .forward, .edit, .pin, .unpin: out[0].append(i)
            case .info, .edits, .inspect: out[2].append(i)
            case .delete: out[3].append(i)
            default: out[1].append(i)
            }
        }
        return out.filter { !$0.isEmpty }
    }

    static func acts(for e: Entry, dm: Bool, pins: Bool = false, packs: Bool = false) -> [ChatAct] {
        guard e.bubbly else { return [] }
        var out: [ChatAct] = [.reply]
        // (Asked of every message each time the thread is drawn: whether there are words, not what they are.)
        if !e.text.isBlank { out.append(.copy) }
        if held(e, dm: dm) { out.append(.forward) }
        if held(e, dm: dm) && e.mine && !e.text.isBlank { out.append(.edit) }
        // Anyone in the chat pins, for everyone in it.
        if pins && held(e, dm: dm) { out.append(e.pinned == nil ? .pin : .unpin) }
        out.append(contentsOf: [.select, .info, .inspect])
        // A sticker brings its pack.
        if packs, e.attachments.first?.sticker?.pack.isEmpty == false { out.append(.pack) }
        if held(e, dm: dm) && e.deletable { out.append(.delete) }
        return out
    }

    /// The bar under picked messages: which of its buttons are there (`forwards`, `deletes`) and which can be pressed.
    struct Picked: Hashable {
        var copy: Bool
        var forwards: Bool
        var forward: Bool
        var deletes: Bool
        var delete: Bool
    }

    static func picked(_ list: [Entry], dm: Bool) -> Picked {
        Picked(
            copy: list.contains { !copyable($0).isEmpty },
            forwards: dm,
            forward: !list.isEmpty && list.allSatisfy { held($0, dm: dm) },
            deletes: dm,
            delete: !list.isEmpty && list.allSatisfy { held($0, dm: dm) && $0.deletable }
        )
    }

    /// Several messages copied at once: each one's words, a blank line between them.
    static func copyAll(_ list: [Entry]) -> String { list.map(copyable).filter { !$0.isEmpty }.joined(separator: "\n\n") }

    /// "Info": when it was sent, and for one of the carbon's own whether it has arrived and been read.
    /// `from` is who sent it, `exact` writes a time out (nil when there is none).
    static func infoRows(_ e: Entry, from: String, exact: (String?) -> String? = When.exact) -> [(String, String)] {
        var out: [(String, String)] = []
        if !e.mine && !from.isBlank { out.append(("From", from)) }
        if let at = exact(e.at) { out.append(("Sent", at)) }
        if e.mine {
            out.append(("Delivered", exact(e.deliveredAt) ?? (e.status == "read" || e.status == "delivered" ? "Yes" : "Not yet")))
            out.append(("Read", exact(e.readAt) ?? (e.status == "read" ? "Yes" : "Not yet")))
        }
        if e.edited { out.append(("Edited", exact(e.editedAt) ?? "Yes")) }
        return out
    }

    // ---------- forward ----------

    /// The chats a message can be passed on to: silicons that are deployed, and every Silicon DM chat. `q`: what was typed to find one.
    static func forwardTargets(_ items: [RailItem], q: String = "") -> [RailItem] {
        let all = items.filter { $0.handle != nil ? ($0.stage == nil || $0.stage == "deployed") : $0.cid != nil }
        let words = q.trimmingCharacters(in: .whitespaces).lowercased()
        return words.isEmpty ? all : all.filter { "\($0.title) \($0.accountId ?? "")".lowercased().contains(words) }
    }

    private static func place(of it: RailItem) -> JSON { it.handle != nil ? .of(["handle": it.handle]) : .of(["cid": it.cid]) }

    /// What POST /api/chat/forward takes: the messages `codes` of one chat (`handle` or `cid`), on to each of `to`.
    static func forwardBody(handle: String?, cid: String?, codes: [String], to: [RailItem], stamp: String) -> JSON {
        var seen = Set<String>()
        let distinct = codes.filter { seen.insert($0).inserted }.prefix(30)
        return .of([
            "from": handle != nil ? JSON.of(["handle": handle]) : JSON.of(["cid": cid]),
            "codes": JSON.array(distinct.map { .string($0) }),
            "to": JSON.array(to.prefix(20).map(place(of:))),
            "stamp": stamp,
        ])
    }

    /// How it went, in a line: `sent` of `asked` chats got them; `problem` is why the first of the others did not.
    static func forwardSaying(sent: Int, asked: Int, problem: String?) -> String {
        if sent < asked { return ["Forwarded to \(sent) of \(asked) chats.", problem].compactMap { $0 }.joined(separator: " ") }
        return asked > 1 ? "Forwarded to \(asked) chats" : "Forwarded"
    }

    // ---------- pictures ----------

    /// Choose the frame before fetching. An older picture with missing dimensions fits inside
    /// the same 4:3 frame from first layout through loading and reuse.
    static func fitMedia(_ width: Int?, _ height: Int?, maxWidth: Double = 240, maxHeight: Double = 320) -> CGSize {
        let w: Int, h: Int
        if let width, let height, width > 0, height > 0 { (w, h) = (width, height) }
        else { (w, h) = (240, 180) }
        let fit = min(1.0, min(maxWidth / Double(w), maxHeight / Double(h)))
        return CGSize(width: max(1, (Double(w) * fit).rounded()), height: max(1, (Double(h) * fit).rounded()))
    }

    /// What an upload says about a video: how big it is as it plays (a phone's video is stored on its
    /// side and turned by `rotation`) and how long it lasts. Silicon DM takes the sender's word for it,
    /// and every chat keeps the video's place with it. Empty when the phone could not read the file.
    static func videoQuery(width: Int?, height: Int?, rotation: Int?, durationMs: Int?) -> String {
        guard let w = width, let h = height, w > 0, h > 0, w < 100_000, h < 100_000 else { return "" }
        let turned = rotation == 90 || rotation == 270
        let size = "w=\(turned ? h : w)&h=\(turned ? w : h)"
        if let d = durationMs, (1...172_800_000).contains(d) { return "?\(size)&duration=\(d)" }
        return "?\(size)"
    }

    /// How an upload stands, in words: "2.1 of 8.4 MB · 25%", with the time left once that is worth
    /// saying (a second and a half in, five seconds or more to go), "Starting…" before its first
    /// byte and "Finishing…" between the last byte going and Beetle having put the file away
    /// (web/tab/tab.js uploadWords).
    static func uploadWords(sent: Int, size: Int, took: Double) -> String {
        if sent <= 0 || size <= 0 { return "Starting…" }
        if sent >= size { return "Finishing…" }
        let small = size < 1_000_000
        func n(_ v: Int) -> String {
            small ? String(Int((Double(v) / 1000).rounded())) : String(format: size < 10_000_000 ? "%.1f" : "%.0f", Double(v) / 1e6)
        }
        let left = took > 1.5 ? Int((Double(size - sent) / (Double(sent) / took)).rounded()) : 0
        let time = left >= 60 ? " · \(Int((Double(left) / 60).rounded(.up))) min left" : left >= 5 ? " · \(left) s left" : ""
        return "\(n(sent)) of \(n(size)) \(small ? "KB" : "MB") · \(sent * 100 / size)%\(time)"
    }

    /// A file's size as the upload's words count it (thousands, as the web's chips do).
    static func sizeWords(_ n: Int?) -> String {
        guard let n, n > 0 else { return "" }
        if n < 1000 { return "\(n) B" }
        if n < 1_000_000 { return "\(Int((Double(n) / 1000).rounded())) KB" }
        return String(format: n < 10_000_000 ? "%.1f MB" : "%.0f MB", Double(n) / 1e6)
    }

    /// What Send says while files are still going up: how far along they are, taken together.
    static func stillUploading(_ going: [(sent: Int, size: Int)]) -> String {
        let all = going.reduce(0) { $0 + max(0, $1.size) }
        let gone = going.reduce(0) { $0 + min(max(0, $1.sent), max(0, $1.size)) }
        return "Still uploading (\(all > 0 ? gone * 100 / all : 0)%). One moment."
    }

    static func kind(ofMime mime: String) -> String {
        if mime == "image/gif" { return "gif" }
        if mime.hasPrefix("image/") { return "image" }
        if mime.hasPrefix("video/") { return "video" }
        if mime.hasPrefix("audio/") { return "audio" }
        return "file"
    }

    private static let fences = ChatRx("```[^\\n]*\\n?")
    private static let marks = ChatRx("[*_`#>|]+")
    private static let spaces = ChatRx("\\s+")

    /// A message in a line: what a reply quotes, what "Editing" shows.
    static func snippet(_ e: Entry) -> String {
        var t = fences.replace(e.text) { _ in "" }
        t = marks.replace(t) { _ in "" }
        t = spaces.replace(t) { _ in " " }.trimmingCharacters(in: .whitespaces)
        if !t.isEmpty { return t.count > 160 ? String(t.prefix(159)) + "…" : t }
        guard let a = e.attachments.first else { return "" }
        switch a.kind {
        case "audio": return a.voice ? "Voice note" : (a.name.isBlank ? "Audio" : a.name)
        case "image": return "Photo"
        case "gif": return a.sticker?.label ?? "GIF"
        case "video": return "Video"
        case "link": return "Link"
        default: return "File"
        }
    }

    // ---------- inspect ----------

    private static func text(_ j: JSON?, _ key: String) -> String? {
        guard let j else { return nil }
        switch j[key] {
        case .string(let s): return s.isEmpty ? nil : s
        case .number(let n): return n == n.rounded() ? String(Int(n)) : String(n)
        case .bool(let b): return b ? "true" : "false"
        default: return nil
        }
    }

    /// One message with what Beetle and Silicon DM know of it. `shown` is the message as the chat drew
    /// it, `got` what GET …/chat/messages/:code answered (`{ conversation, message }`), `stamp` writes a
    /// time out. Only the facts there are.
    static func inspectFacts(shown: JSON?, got: JSON?, stamp: (String?) -> String = When.stamp) -> [(String, String)] {
        let m: JSON? = got.flatMap { $0["message"].isObject ? $0["message"] : nil }
        let files = (m?["attachment_details"].arrayOrNil ?? m?["attachments"].arrayOrNil ?? shown?["attachments"].arrayOrNil)?.count ?? 0
        let words = m?.so("message") ?? shown?.so("text") ?? ""
        let earlier = m?["history"].arrayOrNil?.count ?? 0
        let sender: JSON? = m.flatMap { $0["sender"].isObject ? $0["sender"] : nil }
        let shownFrom: JSON? = shown.flatMap { $0["from"].isObject ? $0["from"] : nil }
        let grouped = NumberFormatter.localizedString(from: NSNumber(value: words.utf16.count), number: .decimal)
        let rows: [(String, String?)] = [
            ("Message", text(m, "message-id") ?? text(shown, "id")),
            ("Conversation", text(got, "conversation")),
            ("From", [text(sender, "id") ?? text(shownFrom, "id"), text(sender, "uuid")].compactMap { $0 }.joined(separator: " · ")),
            ("Sent", stamp(text(m, "created_at") ?? text(shown, "at"))),
            ("Delivered", stamp(text(m, "delivered_at") ?? text(shown, "delivered_at"))),
            ("Read", stamp(text(m, "read_at") ?? text(shown, "read_at"))),
            ("Edited", earlier > 0 ? text(m, "updated_at").map { "\(stamp($0)) · \(earlier) earlier \(earlier == 1 ? "version" : "versions")" } : nil),
            ("Answers", text(m.flatMap { $0["reply"].isObject ? $0["reply"] : nil }, "message-id")),
            ("Routed to", text(m, "routed_to")),
            ("Carries", "\(grouped) characters" + (files > 0 ? ", \(files) \(files == 1 ? "file" : "files")" : "")),
            ("Held by", m != nil ? "Silicon DM" : "This Beetle"),
        ]
        return rows.compactMap { k, v in v.flatMap { $0.isBlank ? nil : (k, $0) } }
    }

    /// Everything, as JSON: the message as shown, and as Silicon DM holds it when it does.
    static func inspectJSON(shown: JSON?, got: JSON?) -> String {
        var all: [String: Any] = ["shown": (shown ?? .null).any]
        if let m = got?["message"], m.isObject { all["dm"] = m.any }
        guard let d = try? JSONSerialization.data(withJSONObject: all, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]) else { return "{}" }
        return String(decoding: d, as: UTF8.self)
    }
}

extension Step {
    var chatJSON: JSON { .of(["id": id, "kind": kind, "label": label, "detail": detail, "status": status]) }
}

extension Reply {
    var chatJSON: JSON { .of(["id": id, "code": code, "from": from.json, "text": text, "gone": gone]) }
}

extension Entry {
    /// The message as the chat holds it: what "Inspect" shows, and what is kept on the phone so the
    /// chat opens at once next time. It reads back as the same message (`Entry(json)`).
    var chatJSON: JSON {
        .of([
            "id": id, "code": code, "role": role, "text": text, "at": at,
            "steps": steps.isEmpty ? nil : JSON.array(steps.map(\.chatJSON)),
            "from": from?.json,
            "attachments": attachments.isEmpty ? nil : JSON.array(attachments.map(\.json)),
            "edited": edited ? true : nil, "reply": reply?.chatJSON, "status": status, "nonce": nonce, "ms": ms,
            "error": error.isNull ? nil : error, "stopReason": stopped ? "cancelled" : nil,
            "deletable": deletable ? true : nil,
            "forwarded": forwarded ? JSON.of(["silicon": forwardedSilicon]) : nil,
            "edited_at": editedAt, "delivered_at": deliveredAt, "read_at": readAt,
            "reactions": reactions.isEmpty ? nil : JSON.array(reactions.map(\.json)),
            "emojis": emojis.isEmpty ? nil : JSON.array(emojis.map(\.json)),
            "pinned": pinned?.json,
        ])
    }
}
