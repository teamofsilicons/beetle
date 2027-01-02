import Foundation

/// A chat as a file: every message of it, oldest first, as text to read or as JSON for another program. (The same file as
/// the web's, web/chat-save.js.)
enum ChatSave {
    enum Kind: String { case text = "txt", json }

    private struct Line { var at: Date?, iso: String?, id: String, name: String, text: String, parts: [(what: String, name: String, says: String)], reply: (from: String, text: String)?, edited: Bool }

    private static func what(_ a: Attachment) -> String {
        a.voice ? "Voice note" : a.sticker != nil ? "Sticker" : ["image": "Photo", "gif": "GIF", "video": "Video", "audio": "Audio", "link": "Link"][a.kind] ?? "File"
    }
    private static func line(_ e: Entry, me: String) -> Line {
        Line(at: When.parse(e.at), iso: e.at, id: e.from?.id ?? "", name: e.mine ? me : e.from?.label ?? "", text: e.text, parts: e.attachments.map { (what($0), $0.name, $0.transcript) },
             reply: e.reply.flatMap { $0.text.isBlank ? nil : ($0.from.label, $0.text) }, edited: e.edited)
    }

    static func text(_ all: [Entry], title: String, me: String, now: Date = Date(), locale: Locale = .current, zone: TimeZone = .current) -> String {
        let day = DateFormatter(), time = DateFormatter()
        for f in [day, time] { f.locale = locale; f.timeZone = zone }
        day.setLocalizedDateFormatFromTemplate("EEEE d MMMM yyyy")
        time.dateStyle = .none; time.timeStyle = .short
        var out = [title, "Saved from Beetle on \(day.string(from: now)). \(all.count) \(all.count == 1 ? "message" : "messages")."], last = ""
        for l in all.map({ line($0, me: me) }) {
            let d = l.at.map(day.string) ?? ""
            if d != last { last = d; out += ["", "--- \(d) ---"] }
            out += ["", [l.name, l.at.map(time.string) ?? ""].filter { !$0.isEmpty }.joined(separator: " · ")]
            if let r = l.reply { out.append("> \(r.from.isEmpty ? "" : r.from + ": ")\(r.text.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(200))") }
            if !l.text.isEmpty { out.append(l.text) }
            for p in l.parts { out.append("[\(p.what)\(p.name.isEmpty ? "" : ": " + p.name)]\(p.says.isEmpty ? "" : " " + p.says)") }
        }
        return out.joined(separator: "\n") + "\n"
    }

    static func json(_ all: [Entry], title: String, me: String, now: Date = Date()) -> Data {
        let list = all.map { line($0, me: me) }.map { l -> [String: Any] in
            var m: [String: Any] = ["at": l.iso ?? "", "from": ["id": l.id, "name": l.name], "text": l.text]
            if !l.parts.isEmpty { m["attachments"] = l.parts.map { p in p.says.isEmpty ? ["what": p.what, "name": p.name] : ["what": p.what, "name": p.name, "transcript": p.says] } }
            if let r = l.reply { m["reply_to"] = ["from": r.from, "text": r.text] }
            if l.edited { m["edited"] = true }
            return m
        }
        return (try? JSONSerialization.data(withJSONObject: ["chat": title, "saved_at": When.iso(now), "messages": list], options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes])) ?? Data()
    }

    /// A file's name from a chat's: nothing a disk minds.
    static func name(_ title: String, now: Date = Date()) -> String {
        let clean = String(title.map { "/\\:*?\"<>|".contains($0) || $0.isNewline ? " " : $0 }).split(separator: " ").joined(separator: " ").prefix(80)
        let c = Calendar.current.dateComponents([.year, .month, .day], from: now)
        return String(format: "%@ %04d-%02d-%02d", clean.isEmpty ? "Chat" : String(clean), c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }
}
