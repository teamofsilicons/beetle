import Foundation

// What a message's menu offers and what each choice needs, as the web does it (web/tab/tab.js
// messageItems, infoCard; web/tabhost.js inspectDialog; web/app.js forwardDialog). Nothing here
// draws: it is the part that can be tried without a phone.

/// What a message's menu offers, in its order.
enum ChatAct: Hashable { case reply, copy, forward, edit, select, info, inspect, delete }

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

    static func acts(for e: Entry, dm: Bool) -> [ChatAct] {
        guard e.bubbly else { return [] }
        var out: [ChatAct] = [.reply]
        if !copyable(e).isEmpty { out.append(.copy) }
        if held(e, dm: dm) { out.append(.forward) }
        if held(e, dm: dm) && e.mine && !e.text.isBlank { out.append(.edit) }
        out.append(contentsOf: [.select, .info, .inspect])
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

    /// How big a picture is drawn (points) when its size is known before it loads, so nothing under it
    /// moves when it arrives: its own size, made smaller to fit. Nil when the size is not known.
    static func fitMedia(_ width: Int?, _ height: Int?, maxWidth: Double = 240, maxHeight: Double = 320) -> CGSize? {
        guard let w = width, let h = height, w > 0, h > 0 else { return nil }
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
        case "gif": return "GIF"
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
            "error": error.isNull ? nil : error,
            "deletable": deletable ? true : nil,
            "forwarded": forwarded ? JSON.of(["silicon": forwardedSilicon]) : nil,
            "edited_at": editedAt, "delivered_at": deliveredAt, "read_at": readAt,
        ])
    }
}
