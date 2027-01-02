import SwiftUI

// A silicon's logs: everything Beetle kept of what its runner logged. The newest lines are at the
// bottom and new ones arrive there as they are logged; reading up loads the lines before, a page at
// a time, back to the first line kept; the box at the top filters all of it (on the server, so lines
// not loaded yet are found too); a button at the top saves or shares the whole log.
// (The web's Settings → Logs, web/logs.js; the routes are in .claude/briefs/web-basics.md.)

/// One line of a silicon's log.
struct LogLine: Identifiable, Hashable, Sendable {
    /// Its place in the log (opaque), or a number of this device's own for a line that came without one.
    var id: String
    var at: String
    var level: String
    var line: String
    /// The day it was logged on, in this device's zone ("2026-12-12"); "" when its time can't be read.
    var day = ""
    /// It is the first line of its day among those shown: the day is said over it.
    var opensDay = false

    /// From Beetle's `{ at, level, line, p }`.
    init(_ j: JSON, fallback: String) {
        let p = j.so("p") ?? ""
        id = p.isEmpty ? fallback : p
        at = j.s("at"); level = j.so("level") ?? "out"; line = j.s("line")
        day = LogWords.day(at)
    }
}

enum LogWords {
    private static let dayKey: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US_POSIX")
        f.dateFormat = "yyyy-MM-dd"
        return f
    }()
    private static let time: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.dateFormat = "HH:mm:ss"
        return f
    }()
    private static let dayLine: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.dateFormat = "EEE d MMM yyyy"
        return f
    }()
    private static let beginsDay: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.dateFormat = "d MMM"
        return f
    }()
    private static let beginsDayYear: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.dateFormat = "d MMM yyyy"
        return f
    }()
    private static let beginsTime: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_GB")
        f.dateFormat = "HH:mm"
        return f
    }()

    static func day(_ iso: String) -> String { When.parse(iso).map { dayKey.string(from: $0) } ?? "" }
    static func clock(_ iso: String) -> String { When.parse(iso).map { time.string(from: $0) } ?? "" }
    static func dayWords(_ iso: String) -> String { When.parse(iso).map { dayLine.string(from: $0) } ?? "" }

    /// Where the logs begin, said plainly: "Logs begin 12 Dec, 08:27" (the year too, when it is not this one).
    static func begins(_ iso: String?, now: Date = Date()) -> String {
        guard let d = When.parse(iso) else { return "Start of the logs" }
        let same = Calendar.current.component(.year, from: d) == Calendar.current.component(.year, from: now)
        return "Logs begin \((same ? beginsDay : beginsDayYear).string(from: d)), \(beginsTime.string(from: d))"
    }

    /// How a line is tinted, quietly: what went wrong red, a warning amber, Beetle's own lines grey,
    /// everything else (also levels not known yet) plain.
    enum Tint { case plain, error, warning, quiet }
    static func tint(_ level: String) -> Tint {
        switch level {
        case "error": return .error
        case "warning": return .warning
        case "start", "stop", "event", "turn", "systemd": return .quiet
        default: return .plain
        }
    }

    /// Whether a line as it is logged belongs under the filter: its words hold it (any case), or its level is exactly it.
    static func matches(_ l: LogLine, _ q: String) -> Bool {
        let w = q.lowercased()
        return w.isEmpty || l.line.lowercased().contains(w) || l.level.lowercased() == w
    }

    /// The address of a page: the newest lines, or those before `before`, under a filter.
    static func path(_ handle: String, limit: Int = 300, before: String? = nil, q: String = "") -> String {
        var s = "/api/silicons/\(handle.enc)/logs?limit=\(limit)"
        if let before, !before.isEmpty { s += "&before=\(before.enc)" }
        if !q.isEmpty { s += "&q=\(q.enc)" }
        return s
    }
}

/// The lines shown, oldest first, and where the ones before them are.
struct LogBook: Equatable {
    private(set) var lines: [LogLine] = []
    /// Where the lines before those shown are; nil at the log's very start.
    var older: String?
    /// When the first line kept was logged.
    var begins: String?
    private var seen: Set<String> = []
    private var made = 0

    var isEmpty: Bool { lines.isEmpty }
    var count: Int { lines.count }

    private mutating func fresh(_ items: [JSON]) -> [LogLine] {
        var out: [LogLine] = []
        for j in items {
            made += 1
            let l = LogLine(j, fallback: "#\(made)")
            if seen.contains(l.id) { continue }
            seen.insert(l.id)
            out.append(l)
        }
        return out
    }

    private static func marked(_ lines: [LogLine], after day: String?) -> [LogLine] {
        var out = lines
        var d = day
        for i in out.indices {
            out[i].opensDay = d == nil || out[i].day != d
            d = out[i].day
        }
        return out
    }

    /// The newest page, from scratch.
    mutating func start(_ j: JSON) {
        self = LogBook()
        older = j.so("older").flatMap { $0.isEmpty ? nil : $0 }
        begins = j.so("begins")
        lines = Self.marked(fresh(j["items"].array), after: nil)
    }

    /// The page before what is shown, put above it. A line that is there already is not put in twice.
    mutating func earlier(_ j: JSON) {
        older = j.so("older").flatMap { $0.isEmpty ? nil : $0 }
        if let b = j.so("begins") { begins = b }
        let page = Self.marked(fresh(j["items"].array), after: nil)
        guard !page.isEmpty else { return }
        // The day over what was the first line is said once: by the page that now begins that day.
        if !lines.isEmpty { lines[0].opensDay = lines[0].day != page[page.count - 1].day }
        lines.insert(contentsOf: page, at: 0)
    }

    /// Lines as they are logged (or found after a gap), at the bottom. Answers how many were new.
    @discardableResult
    mutating func add(_ items: [JSON], matching q: String = "") -> Int {
        let got = fresh(items).filter { LogWords.matches($0, q) }
        guard !got.isEmpty else { return 0 }
        lines.append(contentsOf: Self.marked(got, after: lines.last?.day))
        return got.count
    }

    /// Whether any of these lines is shown already (a page read after a gap reaches back to what is known).
    func knows(any items: [JSON]) -> Bool {
        items.contains { j in j.so("p").map { seen.contains($0) } ?? false }
    }

    /// Following the newest, the oldest rows go once there are far too many; the lines before what
    /// is left are read again from its place.
    mutating func trim(keep: Int) {
        guard lines.count > keep + 500 else { return }
        var i = lines.count - keep
        while i < lines.count, lines[i].id.hasPrefix("#") { i += 1 }
        guard i < lines.count else { return }
        for l in lines[..<i] { seen.remove(l.id) }
        lines.removeFirst(i)
        lines[0].opensDay = true
        older = lines[0].id
    }
}

@MainActor
@Observable
final class LogsModel {
    @ObservationIgnored private let api = Beetle.api
    let handle: String
    private(set) var book = LogBook()
    /// The filter as it was last asked for.
    private(set) var q = ""
    /// The newest page has been read (under this filter).
    private(set) var ready = false
    /// A page is being read.
    private(set) var busy = false
    private(set) var problem: String?
    /// Lines logged while the carbon reads further up: they wait, so what is read stays where it is.
    private(set) var waiting: [JSON] = []
    /// The whole log is on its way down, and how far (0…1; nil when its size is not known).
    private(set) var saving = false
    private(set) var saved: Double?

    /// The newest line is on screen: new lines go straight in.
    var following = true { didSet { if following, !oldValue { flush() } } }

    @ObservationIgnored private var run = 0
    @ObservationIgnored private var live: Task<Void, Never>?
    @ObservationIgnored private var retry: Task<Void, Never>?

    init(handle: String) { self.handle = handle }

    /// How many lines a page asks for.
    private var page: Int {
        #if DEBUG
        // `-beetle_logs_page 40`: small pages, to see reading back on a silicon that has logged little.
        let n = UserDefaults.standard.integer(forKey: "beetle_logs_page")
        if n > 0 { return n }
        #endif
        return 300
    }

    /// The newest page, from scratch: on opening, and whenever the filter changes.
    func start(_ filter: String? = nil) {
        if let filter { q = String(filter.trimmingCharacters(in: .whitespacesAndNewlines).prefix(200)) }
        run += 1
        let mine = run
        busy = true
        problem = nil
        waiting = []
        retry?.cancel()
        Task {
            do {
                let j = try await api.get(LogWords.path(handle, limit: page, q: q))
                guard mine == run else { return }
                var b = LogBook()
                b.start(j)
                book = b
                ready = true
                busy = false
                // Nothing in the newest stretch (a filter that matches little): read on.
                if book.isEmpty, book.older != nil { earlier() }
            } catch {
                guard mine == run else { return }
                busy = false
                ready = false
                problem = error.saying
            }
        }
    }

    /// The page before what is shown.
    func earlier() {
        guard ready, !busy, let before = book.older else { return }
        let mine = run
        busy = true
        Task {
            do {
                let j = try await api.get(LogWords.path(handle, limit: page, before: before, q: q))
                guard mine == run else { return }
                book.earlier(j)
                busy = false
                if book.isEmpty, book.older != nil { earlier() }
            } catch {
                guard mine == run else { return }
                busy = false
                // Asked again a little later, while the top is still what is looked at.
                retry?.cancel()
                retry = Task { [weak self] in
                    try? await Task.sleep(nanoseconds: 4_000_000_000)
                    guard !Task.isCancelled, let self, mine == self.run else { return }
                    self.earlier()
                }
            }
        }
    }

    /// Follows the silicon's own stream for as long as the page is open.
    func follow() {
        guard live == nil else { return }
        live = Task { [weak self, handle] in
            var opened = false
            for await ev in api.stream("/api/silicons/\(handle.enc)/events") {
                guard let self else { return }
                if ev == Api.open {
                    // Back after a drop: what was logged meanwhile was not sent on it.
                    if opened { self.catchUp() }
                    opened = true
                } else if ev.so("type") == "log", ev["entry"].isObject {
                    self.heard(ev["entry"])
                }
            }
        }
    }

    func leave() {
        live?.cancel()
        live = nil
        retry?.cancel()
        run += 1
    }

    private func heard(_ entry: JSON) {
        guard ready else { waiting.append(entry); return }
        if following {
            book.add([entry], matching: q)
            book.trim(keep: 4000)
        } else if LogWords.matches(LogLine(entry, fallback: "?"), q) {
            waiting.append(entry)
        }
    }

    /// What waited goes in, in order.
    func flush() {
        guard ready, !waiting.isEmpty else { return }
        let w = waiting
        waiting = []
        book.add(w, matching: q)
    }

    /// The newest page again after a gap: what is not shown yet goes in; too far behind to patch,
    /// and everything is read from the newest again.
    func catchUp() {
        guard ready, !busy else { return }
        let mine = run
        Task {
            guard let j = try? await api.get(LogWords.path(handle, limit: 500, q: q)), mine == run else { return }
            let items = j["items"].array
            if book.isEmpty || book.knows(any: items) || j.so("older") == nil {
                if following { book.add(items); flush() } else { waiting = items + waiting }
            } else {
                start()
            }
        }
    }

    // ---------- the whole log, as a file ----------

    /// The whole log comes down to a file (it can be tens of megabytes: never held in memory),
    /// then the person says where it goes (the share sheet on an iPhone, a place to save it on a Mac).
    func save() {
        guard !saving else { return }
        saving = true
        saved = nil
        Task {
            defer { saving = false; saved = nil }
            do {
                var req = URLRequest(url: api.url("/api/silicons/\(handle.enc)/logs/download"))
                req.timeoutInterval = 300
                api.dress(&req)
                let watch = DownloadWatch { [weak self] p in Task { @MainActor in self?.saved = p } }
                let (tmp, res) = try await URLSession.shared.download(for: req, delegate: watch)
                let status = (res as? HTTPURLResponse)?.statusCode ?? 0
                guard (200..<300).contains(status) else {
                    try? FileManager.default.removeItem(at: tmp)
                    throw ApiError(status: status, code: "logs_unavailable", message: "The logs can’t be downloaded right now.")
                }
                try await Keep.file(tmp, as: "\(handle)-logs.txt")
            } catch {
                Feel.warn()
                Toast.show((error as? ApiError)?.saying ?? "The logs can’t be downloaded right now.")
            }
        }
    }
}

/// One line: when, then what, small and in a typewriter face; held down, it can be copied.
struct LogRow: View {
    var l: LogLine

    var body: some View {
        let tint = LogWords.tint(l.level)
        let ink: Color = tint == .error ? Ui.coral.ink : tint == .warning ? Ui.amber.ink : tint == .quiet ? Ui.textMuted : Ui.ink
        (Text(verbatim: LogWords.clock(l.at) + "  ").foregroundStyle(Ui.faint) + Text(verbatim: l.line).foregroundStyle(ink))
            .font(.system(size: Fit.pointer ? 12 : 11.5, design: .monospaced))
            .lineSpacing(1.5)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.vertical, 1.5).padding(.horizontal, tint == .error || tint == .warning ? 6 : 0)
            .background {
                if tint == .error { Ui.coral.tint.opacity(0.6).clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous)) }
                if tint == .warning { Ui.amber.tint.opacity(0.6).clipShape(RoundedRectangle(cornerRadius: 4, style: .continuous)) }
            }
            .textSelection(.enabled)
            .accessibilityLabel("\(l.level == "out" ? "" : l.level + ", ")\(l.line)")
    }
}
