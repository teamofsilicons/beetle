import Foundation

/// Tells Beetle whether the person is at this Mac, and keeps what Beetle says back: whether this is the place that
/// makes the sound, or another of their devices is (server/attention.js). A Mac is in use wherever on it the last key
/// or pointer moved; how long ago that was goes with every word, so a Mac left on is told from one with someone at it.
@MainActor
final class Here {
    /// This Mac as it is now.
    struct Desk: Equatable, Sendable {
        /// Seconds since the last input by hand, anywhere on the Mac.
        var idle: TimeInterval = 0
        /// Unlocked, with the screen on, and not switched to another user.
        var open = true
        /// Beetle is the window in front.
        var front = false
    }

    struct Word: Equatable, Sendable {
        var here: Bool
        var idle: Int
        /// Beetle may show notifications here now.
        var speaks: Bool
        var front: Bool
        var json: JSON { .of(["here": here, "idle": idle, "speaks": speaks, "front": front, "items": true]) }
    }

    enum How: String { case aloud, quiet, not }

    /// Without input for this long, the next one is told at once.
    static let back: TimeInterval = 10
    /// Without it for this long nobody sees what is on screen: an answer that lands there stays unread.
    static let seen: TimeInterval = 45
    /// And for this long, nobody is here.
    static let near: TimeInterval = 600

    /// How this Mac is to notify now. Until Beetle has said, as ever.
    private(set) var how = How.aloud
    var quiet: Bool { how != .aloud }
    /// This Beetle says how, and with each message whether it was seen. (An older one doesn't.)
    private(set) var knows = false
    /// Unlocked and in front: a chat that is open is on screen.
    var looking: Bool { last.front && last.open }
    /// And somebody is there to see it.
    var attended: Bool { looking && desk().idle < Self.seen }
    /// Beetle came to be looked at, or no longer is.
    var turned: () -> Void = {}

    private var last = Desk(idle: 0, open: true, front: false)
    /// The last word that got there.
    private var arrived: Word?
    private var due = Date.distantPast
    private var leaving = false
    /// Somebody is signed in, with a feed to say it for.
    private var on = false
    private lazy var out = Latest { [weak self] in
        guard let self else { return }
        let speaks = await mayNotify()
        let word = wording(speaks)
        arrived = await send(word) ? word : nil
    }

    private let now: () -> Date
    private let every: TimeInterval
    private let desk: () -> Desk
    private let mayNotify: () async -> Bool
    private let send: (Word) async -> Bool

    init(every: TimeInterval = 30, now: @escaping () -> Date = Date.init, desk: @escaping () -> Desk, mayNotify: @escaping () async -> Bool, send: @escaping (Word) async -> Bool) {
        self.every = every; self.now = now; self.desk = desk; self.mayNotify = mayNotify; self.send = send
    }

    private func wording(_ speaks: Bool) -> Word {
        let d = desk()
        return Word(here: d.open && d.idle <= Self.near && !leaving, idle: Int(min(86400, max(0, d.idle))), speaks: speaks, front: d.front && d.open)
    }

    /// Looks how things are, every second or so and whenever the Mac says something changed. Told at once: input that
    /// comes back, a lock, a screen that goes dark, Beetle coming to the front. Told again every half minute: that
    /// somebody is here, and whatever did not get there.
    func look() {
        let was = last
        last = desk()
        if (was.front && was.open) != looking { turned() }
        guard on else { return }
        let back = last.open && was.idle >= Self.back && last.idle < Self.back
        if back || was.open != last.open || was.front != last.front { return say() }
        if now() >= due, (last.open && last.idle <= Self.near) || arrived?.here != false { say() }
    }

    private func say() { due = now().addingTimeInterval(every); out.say() }

    /// The feed opened, or opened again: it knows nothing of this Mac yet.
    func opened() { on = true; last = desk(); say() }

    /// The feed's `attention`.
    func heard(_ ev: JSON) { how = ev.so("how").flatMap(How.init) ?? .aloud; knows = true }

    /// The feed is closed: nobody says how any more.
    func closed() { on = false; how = .aloud; knows = false; arrived = nil }

    /// Beetle quits, or the Mac goes to sleep: the last word is that nobody is here.
    func leave() { leaving = true; if on { say() } }
    func came() { leaving = false; due = .distantPast; look() }
    /// The same, for one last request that is waited for.
    var goodbye: Word? { on ? Word(here: false, idle: Int(min(86400, max(0, desk().idle))), speaks: arrived?.speaks ?? true, front: false) : nil }

    /// All that was to be told has gone out.
    func told() async { await out.said() }
}

/// Tells one thing at a time, in order: what comes while one is on its way goes out after it, once, as it is by then.
@MainActor
final class Latest {
    private let work: () async -> Void
    private var going: Task<Void, Never>?
    private var again = false

    init(_ work: @escaping () async -> Void) { self.work = work }

    func say() {
        guard going == nil else { again = true; return }
        going = Task {
            repeat { again = false; await work() } while again
            going = nil
        }
    }

    func said() async { await going?.value }
}

/// How a notification goes up, and which have had their day.
enum Telling {
    enum Voice {
        case aloud
        /// It comes up as ever, right after another one that sounded.
        case soft
        /// To the list only: no sound and no banner.
        case quiet
    }

    /// Several within this many seconds make one sound.
    static let together: TimeInterval = 3

    /// `sounded`: when the last one did, which this one takes over if it does.
    static func voice(quiet: Bool, sounded: inout Date, now: Date = Date()) -> Voice {
        if quiet { return .quiet }
        let since = now.timeIntervalSince(sounded)
        if since >= 0, since < together { return .soft }
        sounded = now
        return .aloud
    }

    /// One that is up: what it is of, and since when.
    struct Shown: Equatable, Sendable { var id: String; var key: String; var at: Date }

    /// Of the messages' notifications that are up, those with nothing unread behind them any more, by a list Beetle was
    /// asked for at `asked`. (What went up since is newer than the list.)
    static func over(_ shown: [Shown], list: [RailItem], asked: Date) -> [String] {
        let unread = Set(list.filter { $0.unread > 0 }.map(\.key))
        return shown.filter { !unread.contains($0.key) && $0.at < asked }.map(\.id)
    }

    /// The chats with a message that is new and unread since the list was `old`.
    static func news(in list: [RailItem], since old: [RailItem]) -> [RailItem] {
        let was = Dictionary(old.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
        return list.filter { i in
            guard let last = i.last, i.unread > 0, !last.mine, !i.muted else { return false }
            return (last.at ?? "") > (was[i.key]?.last?.at ?? "")
        }
    }
}
