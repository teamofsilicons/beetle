import Foundation
import Observation

/// The time a search looks in.
enum Span: Hashable, Sendable {
    case any, week, month, year
    /// From the start of one day to the end of another; either may be open.
    case dates(Date?, Date?)

    static let ready: [(Span, String)] = [(.any, "Any time"), (.week, "Past week"), (.month, "Past month"), (.year, "Past year")]

    var label: String {
        switch self {
        case .dates(let a?, let b?): return "\(Self.day(a)) – \(Self.day(b))"
        case .dates(let a?, nil): return "Since \(Self.day(a))"
        case .dates(nil, let b?): return "Until \(Self.day(b))"
        default: return Self.ready.first { $0.0 == self }?.1 ?? "Any time"
        }
    }
    private static func day(_ d: Date) -> String {
        Calendar.current.isDate(d, equalTo: Date(), toGranularity: .year) ? d.formatted(.dateTime.day().month(.abbreviated)) : d.formatted(.dateTime.day().month(.abbreviated).year())
    }

    /// Both ends are in it.
    func ends(_ now: Date = Date(), _ cal: Calendar = .current) -> (from: Date?, to: Date?) {
        switch self {
        case .any: return (nil, nil)
        case .week: return (cal.date(byAdding: .day, value: -7, to: now), nil)
        case .month: return (cal.date(byAdding: .month, value: -1, to: now), nil)
        case .year: return (cal.date(byAdding: .year, value: -1, to: now), nil)
        case .dates(var a, var b):
            if let x = a, let y = b, x > y { (a, b) = (y, x) }
            return (a.map(cal.startOfDay), b.flatMap { cal.date(byAdding: .day, value: 1, to: cal.startOfDay(for: $0)) }?.addingTimeInterval(-0.001))
        }
    }
}

/// The messages with what is typed in them, in one chat or in all: first those on this device, then under them what
/// only Beetle has. What is on screen stays where it is.
@MainActor
@Observable
final class SearchFind {
    /// The words that what is shown was found with.
    private(set) var q = ""
    /// nil until something was looked for.
    private(set) var page: FoundPage?
    private(set) var busy = false
    private(set) var problem: String?
    var span = Span.any { didSet { if span != oldValue, !typed.isEmpty { again?.cancel(); again = Task { await look(typed, wait: 0) } } } }
    /// The days are being chosen.
    var choosing = false

    /// How many are put on screen at a time, how many are found here at most, and how many of Beetle's pages are read
    /// for a range of time, which it doesn't know.
    private static let some = 40, most = 200, pages = 5

    @ObservationIgnored private let chat: String?
    @ObservationIgnored private let path: @MainActor (String, String?) -> String?
    @ObservationIgnored private let forgets: Bool
    @ObservationIgnored private let ask: @Sendable (String) async throws -> JSON
    @ObservationIgnored private let here: @Sendable () -> LocalSearch?
    @ObservationIgnored private var typed = ""
    @ObservationIgnored private var again: Task<Void, Never>?
    @ObservationIgnored private var turn = 0
    /// Found here and not on screen yet.
    @ObservationIgnored private var waiting: [Hit] = []

    /// `path`: where Beetle is asked for words, and for the page after one; nil when it can't search. `forgets`: no words
    /// is the search closed, where nothing else says so.
    init(chat: String? = nil, path: @escaping @MainActor (String, String?) -> String?, forgets: Bool = false, ask: (@Sendable (String) async throws -> JSON)? = nil, here: @escaping @Sendable () -> LocalSearch? = { LocalSearch.here }) {
        self.chat = chat; self.path = path; self.forgets = forgets; self.ask = ask ?? { [api = Api.shared] in try await api.get($0) }; self.here = here
    }

    /// The search is closed: nothing of it stays, the time neither.
    func close() {
        typed = ""; turn += 1
        if span != .any { span = .any }
        again?.cancel()
        empty()
    }

    private func empty() { q = ""; page = nil; problem = nil; busy = false; waiting = [] }

    /// Called for every key, and cancelled by the next one.
    func look(_ words: String, wait: Int = 120) async {
        let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
        typed = words
        turn += 1
        let now = turn
        guard words.count > 1 else { if forgets, words.isEmpty { close() } else { empty() }; return }
        busy = true
        if wait > 0 { try? await Task.sleep(for: .milliseconds(wait)) }
        func over() -> Bool { Task.isCancelled || now != turn }
        guard !over() else { return }
        let ends = span.ends()
        let (found, rest) = await Self.onDevice(here(), words, chat, ends, Self.some, Self.most)
        guard !over() else { return }
        q = words; page = FoundPage(items: found); problem = nil; waiting = rest; server = nil
        await beetle(words, ends, after: nil) { over() }
        if !over() { done() }
    }

    /// The next ones: those found here, then Beetle's.
    func more() async {
        guard !busy, let page, page.older != nil else { return }
        busy = true
        let now = turn
        func over() -> Bool { now != turn }
        if !waiting.isEmpty {
            let next = Array(waiting.prefix(Self.some))
            let got = await Self.rows(here(), next, q)
            guard !over() else { return }
            waiting.removeFirst(next.count)
            show(got)
        } else { await beetle(q, span.ends(), after: server) { over() } }
        if !over() { done() }
    }

    /// What asks Beetle for its next page.
    @ObservationIgnored private var server: String?

    /// Puts more under what is there.
    private func show(_ more: [FoundMessage]) {
        guard !more.isEmpty, let page else { return }
        self.page = FoundPage(items: page.items).adding(FoundPage(items: more, older: page.older))
    }

    /// Nothing is on its way. What says that there is more is another one each time, so that it is asked again.
    private func done() {
        busy = false
        page?.older = waiting.isEmpty ? server : "here \(waiting.count)"
    }

    private func beetle(_ words: String, _ ends: (from: Date?, to: Date?), after: String?, over: () -> Bool) async {
        guard let first = path(words, after) else { return }
        var next: String? = first, fits = 0
        for _ in 0..<(span == .any ? 1 : Self.pages) {
            guard let at = next else { break }
            do {
                let got = try await Self.asked(ask, at, chat, words, ends)
                guard !over() else { return }
                let skip = Set(waiting.map { $0.id.chat + "|" + $0.id.id })
                let new = got.page.items.filter { !skip.contains($0.id) }
                // For a range only these few pages are read, or looking through years would never end.
                show(new)
                server = span == .any && got.page.older != after ? got.page.older : nil
                fits += new.count
                next = got.past || fits >= Self.some ? nil : got.page.older.flatMap { path(words, $0) }
            } catch {
                guard !over(), !(error is CancellationError) else { return }
                // With something to show from here, that Beetle can't be reached is no news.
                if page?.items.isEmpty != false { problem = (error as? ApiError)?.absent == true ? nil : error.saying }
                return
            }
        }
    }

    // ---------- away from the main thread ----------

    private nonisolated static func onDevice(_ here: LocalSearch?, _ words: String, _ chat: String?, _ ends: (from: Date?, to: Date?), _ some: Int, _ most: Int) async -> ([FoundMessage], [Hit]) {
        guard let here else { return ([], []) }
        let hits = await here.find(words, chat: chat, from: ends.from, to: ends.to, limit: most)
        return (await rows(here, Array(hits.prefix(some)), words), Array(hits.dropFirst(some)))
    }

    private nonisolated static func rows(_ here: LocalSearch?, _ hits: [Hit], _ words: String) async -> [FoundMessage] {
        await here?.messages(hits).map { FoundMessage(key: $0.hit.id.chat, entry: $0.entry, line: FoundWords($0.entry, words)) } ?? []
    }

    /// A page of Beetle's, without what is outside of the time; `past`: what comes after it is older than that.
    private nonisolated static func asked(_ ask: @Sendable (String) async throws -> JSON, _ path: String, _ chat: String?, _ words: String, _ ends: (from: Date?, to: Date?)) async throws -> (page: FoundPage, past: Bool) {
        let j = try await ask(path)
        var page: FoundPage
        if let chat { let p = EntryPage(j); page = FoundPage(items: p.items.map { FoundMessage(key: chat, entry: $0) }, older: p.older) } else { page = FoundPage(j) }
        let times = page.items.map { When.parse($0.entry.at) }
        let past = ends.from.map { from in times.last.flatMap { $0 }.map { $0 < from } ?? false } ?? false
        if ends.from != nil || ends.to != nil {
            page.items = zip(page.items, times).filter { _, t in t.map { $0 >= ends.from ?? .distantPast && $0 <= ends.to ?? .distantFuture } ?? false }.map(\.0)
        }
        for i in page.items.indices { page.items[i].line = FoundWords(page.items[i].entry, words) }
        return (page, past)
    }
}
