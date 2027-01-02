import Foundation

// The calls of a chat, among its messages where they happened, and one of them opened: who was on it, its recording and
// what was said. Beetle's server says what each was, in words, the same for all of its apps (server/calllog.js).

/// A call between the messages of a chat (`GET …/calls`, and `call.log` of the feed as it changes).
struct ChatCall: Hashable, Sendable, Identifiable {
    var ringid = ""
    var at = ""
    var ended: String?
    var state = "ended"
    /// going, answered, missed, declined, or unanswered (one they placed).
    var how = "answered"
    /// They placed it.
    var mine = false
    var video = false
    var group = false
    /// How long it was, when somebody talked.
    var ms: Int?
    /// "Missed call from Ana", "You called the group"; and under it "4 min", "No answer".
    var text = ""
    var note = ""
    /// What calling again is called: "Call back", "Call again", "Call group".
    var back: String?
    var voicemail = false
    /// It goes on, and they can come onto it.
    var join = false

    var id: String { ringid }
    var over: Bool { state == "ended" }
    /// Nobody talked: the card itself offers to call.
    var offers: String? { ["missed", "declined", "unanswered"].contains(how) ? back : nil }
    var words: String { [text, note].filter { !$0.isBlank }.joined(separator: ", ") }

    init() {}
    init(_ j: JSON) {
        ringid = j.s("ringid"); at = j.s("at"); ended = j.so("ended"); state = j.so("state") ?? "ended"; how = j.so("how") ?? "answered"
        mine = j.b("mine"); video = j.b("video"); group = j.b("group"); ms = j.io("ms"); text = j.s("text"); note = j.s("note")
        back = j.so("back")?.nilIfBlank; voicemail = j.b("voicemail"); join = j.b("join")
    }

    var json: JSON {
        .of(["ringid": ringid, "at": at, "ended": ended, "state": state, "how": how, "mine": mine, "video": video, "group": group, "ms": ms,
             "text": text, "note": note, "back": back, "voicemail": voicemail, "join": join ? true : nil])
    }
}

enum CallLog {
    /// Where the calls of a chat go among its messages, of which these are the times, oldest first: the calls right
    /// before each of them by its place, and after the last of them under their count.
    static func among(_ calls: [ChatCall], _ times: [String?]) -> [Int: [ChatCall]] {
        guard !calls.isEmpty else { return [:] }
        var out: [Int: [ChatCall]] = [:]
        var next = 0
        let when = calls.map { When.parse($0.at) ?? .distantPast }
        for (i, t) in times.enumerated() {
            guard next < calls.count else { return out }
            guard let t = When.parse(t) else { continue }
            while next < calls.count, when[next] <= t { out[i, default: []].append(calls[next]); next += 1 }
        }
        if next < calls.count { out[times.count, default: []] += calls[next...] }
        return out
    }

    /// The calls there are of a chat, with `new` put in their place by time. One that was there already is as it is now.
    static func with(_ new: [ChatCall], in list: [ChatCall]) -> [ChatCall] {
        let ids = Set(new.map(\.ringid))
        return (list.filter { !ids.contains($0.ringid) } + new.filter { !$0.ringid.isEmpty }).sorted { ($0.at, $0.ringid) < ($1.at, $1.ringid) }
    }

    /// The same once Beetle has said which there are of a stretch of time: none besides those.
    static func with(_ all: [ChatCall], from: String, until: String?, in list: [ChatCall]) -> [ChatCall] {
        with(all, in: list.filter { c in c.at < from || until.map { c.at >= $0 } ?? false })
    }
}

/// Somebody a call was about.
struct CallPerson: Hashable, Sendable, Identifiable {
    struct Stay: Hashable, Sendable { var from: String; var to: String? }
    var who = Who()
    /// When they came and left, as often as they did.
    var stays: [Stay] = []
    var placed = false
    var removed = false
    /// What became of who never was on it: "No answer", "Declined".
    var note = ""

    var id: String { who.uuid ?? who.id }
    var name: String { who.me ? "You" : who.label }

    init(_ j: JSON) {
        who = Who(j); placed = j.b("placed"); removed = j.b("removed"); note = j.s("note")
        stays = j["stays"].array.compactMap { s in s.so("from").map { Stay(from: $0, to: s.so("to")) } }
    }

    /// "Called · 2:20 AM – 2:45 AM", and again where they came back.
    var words: String {
        let times = stays.map { s -> String in
            let from = When.clock(s.from)
            guard let to = s.to.map(When.clock) else { return "since \(from)" }
            return from == to ? from : "\(from) – \(to)"
        }
        return [placed ? "Called" : "", times.isEmpty ? note : times.joined(separator: ", "), removed ? "Removed" : ""].filter { !$0.isBlank }.joined(separator: " · ")
    }
}

/// How the recording of a call is now.
struct CallRecording: Hashable, Sendable {
    /// ready, making, archived, restoring or failed.
    var state = ""
    var ms: Int?
    var readyBy: String?

    init(_ j: JSON) { state = j.s("state"); ms = j.io("ms"); readyBy = j.so("ready_by") }

    /// What there is to say while it can't be played.
    var words: String? {
        switch state {
        case "ready": return nil
        case "making": return "The recording is being made. It is here in a moment."
        case "archived": return "The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours."
        case "restoring": return "The recording is on its way from Silicon Ring’s archive.\(readyBy.flatMap(CallPast.by).map { " It is here by \($0)." } ?? "")"
        default: return "This call could not be recorded."
        }
    }
}

struct CallVoicemail: Hashable, Sendable {
    var ms: Int?
    var text = ""
    /// Its words are still being written down.
    var waiting = false
    var ready = false
    var from = Who()
    var mine = false

    init(_ j: JSON) { ms = j.io("ms"); text = j.s("text"); waiting = j.b("waiting"); ready = j.b("ready"); from = Who(j["from"]); mine = j.b("mine") }
}

/// Something said on a call, and when from its start.
struct CallLine: Hashable, Sendable, Identifiable {
    var id = 0
    var ms = 0
    var from = Who()
    var text = ""

    init(_ j: JSON) { id = j.i("id"); ms = j.i("ms"); from = Who(j["from"]); text = j.s("text") }
    var name: String { from.me ? "You" : from.label }
}

/// A call, opened (`GET /api/calls/:ringid/past`): what Silicon Ring lets this person have of it.
struct CallPast: Hashable, Sendable {
    var call = ChatCall()
    var people: [CallPerson] = []
    var recording: CallRecording?
    var voicemail: CallVoicemail?
    var lines: [CallLine] = []

    init(_ j: JSON) {
        call = ChatCall(j["call"]); people = j.list("people", CallPerson.init); recording = j.opt("recording", CallRecording.init)
        voicemail = j.opt("voicemail", CallVoicemail.init); lines = j.list("lines", CallLine.init)
    }

    /// "Friday, January 1, 10:13 PM · 4 min".
    static func when(_ c: ChatCall) -> String { [day(c.at), c.note].filter { !$0.isBlank }.joined(separator: " · ") }

    private static func day(_ iso: String) -> String {
        guard let t = When.parse(iso) else { return "" }
        let f = DateFormatter()
        f.setLocalizedDateFormatFromTemplate(Calendar.current.isDate(t, equalTo: Date(), toGranularity: .year) ? "EEEE d MMMM" : "EEEE d MMMM yyyy")
        return "\(f.string(from: t)), \(When.clock(iso))"
    }

    fileprivate static func by(_ iso: String) -> String? {
        guard let t = When.parse(iso) else { return nil }
        let f = DateFormatter()
        f.setLocalizedDateFormatFromTemplate("EEE j:mm")
        return f.string(from: t)
    }

    /// "4:05", "1:04:05".
    static func clock(_ ms: Int) -> String {
        let s = max(0, ms / 1000)
        return s < 3600 ? String(format: "%d:%02d", s / 60, s % 60) : String(format: "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60)
    }

    /// What is copied and shared: what the call was, and each line with who said it and when.
    var copied: String {
        "\(call.text)\n\(Self.when(call))\n\n" + lines.map { "[\(Self.clock($0.ms))] \($0.from.label): \($0.text)\n" }.joined()
    }

    /// The lines with all of these words in them, by whoever said them, and where the words are. All of them for no words.
    func found(_ q: String) -> [(line: CallLine, words: FoundWords)] {
        let words = q.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return lines.map { ($0, FoundWords(text: $0.text)) } }
        return lines.compactMap { l in
            guard words.allSatisfy({ w in [l.text, l.name, l.from.label].contains { $0.range(of: w, options: .caseInsensitive) != nil } }) else { return nil }
            var at: [Range<Int>] = []
            for w in words {
                var rest = l.text.startIndex..<l.text.endIndex
                while let r = l.text.range(of: w, options: .caseInsensitive, range: rest) {
                    at.append(r.lowerBound.utf16Offset(in: l.text)..<r.upperBound.utf16Offset(in: l.text))
                    rest = r.upperBound..<l.text.endIndex
                }
            }
            return (l, FoundWords(text: l.text, at: at))
        }
    }

    /// What its recording or voicemail is called as a file.
    func file(_ title: String, voicemail v: Bool = false) -> String {
        v ? "Voicemail from \(voicemail?.from.label ?? "Someone")" : "\(title.isBlank ? "Call" : "Call with \(title)") \(call.at.prefix(10))"
    }
}
