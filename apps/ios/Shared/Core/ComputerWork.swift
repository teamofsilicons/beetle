import Foundation

// What silicons do on the carbon's computers, as Beetle tells a phone (server/computer.js): the
// terminals they have open there, the jobs they run, and the commands that wait for a tap.

/// A terminal a silicon has open on a computer, or a job it runs there.
struct ComputerWork: Hashable, Sendable, Identifiable {
    enum Kind: Hashable, Sendable { case terminal, job }
    var kind = Kind.job
    var id = ""
    var handle = ""
    var silicon: Who?
    /// The computer it is on: its id among the devices, and its name.
    var computer = ""
    var computerName = ""
    /// queued, asking, running, open, or how it ended (done, closed, failed, refused…).
    var state = ""
    var why = ""
    /// What it waits for before it starts: "ask" (a tap), or nil.
    var needs: String?
    var level = ""
    var exit: Int?
    var at: String?
    var startedAt: String?
    var endedAt: String?
    var endedBy: String?
    /// A terminal's name and its last line; a job's own words (the command, the file…).
    var name = ""
    var last = ""
    var what = ""
    var folder: String?
    var part = ""
    var background = false
    var cols = 80
    var rows = 24
    /// How many bytes it has printed so far, and from where Beetle still keeps them.
    var seq = 0
    var start = 0
    /// The program running in it, and whether it asks for a password now.
    var program: String?
    var secret = false
    /// Told to stop, and not over yet.
    var stopping = false
    /// 0 to 1, when it says how far it is.
    var progress: Double?

    init(_ j: JSON, _ kind: Kind) {
        self.kind = kind
        id = j.s("id"); handle = j.s("handle"); silicon = j.opt("silicon", Who.init)
        computer = j["computer"].s("id"); computerName = j["computer"].so("name") ?? "your computer"
        state = j.s("state"); why = j.s("why"); needs = j.so("needs"); level = j.s("level"); exit = j.io("exit")
        at = j.so("at"); startedAt = j.so("started_at"); endedAt = j.so("ended_at"); endedBy = j.so("ended_by")
        name = j.s("name"); last = j.s("last"); what = j.s("what"); folder = j.so("folder") ?? j.so("cwd"); part = kind == .terminal ? "terminal" : j.s("part")
        background = j.b("background"); cols = min(500, max(20, j.io("cols") ?? 80)); rows = min(300, max(5, j.io("rows") ?? 24))
        seq = j.io("seq") ?? 0; start = j.io("start") ?? 0; program = j.so("program"); secret = j.b("secret"); stopping = j.b("stopping")
        if let done = j["progress"].d("done"), let total = j["progress"].d("total"), total > 0 { progress = min(1, done / total) } else { progress = j.d("progress") }
    }

    var over: Bool { endedAt != nil }
    /// Waits for the carbon to allow it.
    var asks: Bool { !over && needs == "ask" }
    /// One line for what it is.
    var title: String { kind == .terminal ? name.nilIfBlank ?? "Terminal" : what.split(separator: "\n").first.map(String.init) ?? "Something on \(computerName)" }

    /// The last thing it printed, unless that is only the shell waiting for its next command ("$").
    var said: String? {
        let l = last.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let end = l.last else { return nil }
        if "$#❯➜".contains(end) || l == "%" || l == ">" || l.hasSuffix(" %") || l.hasSuffix(" >") { return nil }
        return l
    }

    /// How it stands, in a word or two.
    var standing: String {
        if asks { return "Waits for you" }
        if stopping && !over { return "Stopping" }
        switch state {
        case "queued", "asking": return "Starting"
        case "open", "running": return program.map { "Running \($0)" } ?? "Running"
        case "refused": return "Not allowed"
        case "revoked": return "Stopped: no longer allowed"
        case "stopped", "cancelled", "canceled": return endedBy == "carbon" ? "You stopped it" : "Stopped"
        case "lost": return "\(computerName) went away"
        case "failed": return exit.map { "Failed (\($0))" } ?? "Failed"
        case "done", "closed": return exit.map { $0 == 0 ? "Done" : "Ended with \($0)" } ?? (state == "done" ? "Done" : "Closed")
        default: return state.prefix(1).uppercased() + state.dropFirst()
        }
    }
}

struct ComputersState: Sendable, Equatable {
    var computers: [PhoneDevice] = []
    var terminals: [ComputerWork] = []
    var jobs: [ComputerWork] = []

    init() {}
    init(_ j: JSON) {
        // The ones that are on first, then the one seen last.
        computers = j.list("computers", PhoneDevice.init).enumerated().sorted { a, b in
            if a.element.online != b.element.online { return a.element.online }
            let x = a.element.seenAt ?? "", y = b.element.seenAt ?? ""
            return x == y || a.element.online ? a.offset < b.offset : x > y
        }.map(\.element)
        terminals = j.list("terminals") { ComputerWork($0, .terminal) }
        jobs = j.list("jobs") { ComputerWork($0, .job) }
    }

    var all: [ComputerWork] { terminals + jobs }
    /// Waiting for the carbon's tap, the oldest first.
    var asking: [ComputerWork] { all.filter(\.asks).sorted { ($0.at ?? "") < ($1.at ?? "") } }
    var going: [ComputerWork] { all.filter { !$0.over && !$0.asks } }
    var ended: [ComputerWork] { all.filter(\.over).sorted { ($0.endedAt ?? "") > ($1.endedAt ?? "") } }

    func computer(_ id: String) -> PhoneDevice? { computers.first { $0.id == id } }
    /// Whether a waiting command may be allowed on this phone: the carbon turned that on at the computer.
    func answers(_ w: ComputerWork) -> Bool { computer(w.computer)?.phoneAsks ?? false }
}

/// One line of the record of what silicons asked of the computers.
struct ComputerNote: Hashable, Sendable, Identifiable {
    var id = ""
    var silicon = ""
    var handle = ""
    var computer = ""
    var what = ""
    var about = ""
    var folder: String?
    var at: String?
    init(_ j: JSON) {
        silicon = j.s("silicon"); handle = j.s("handle"); computer = j.s("computer"); what = j.s("what"); about = j.s("about"); folder = j.so("folder"); at = j.so("at")
        id = "\(j.s("id")) \(what) \(at ?? "")"
    }
    var says: String {
        switch what {
        case "asked", "queued": return "Asked"
        case "allowed": return "You allowed it"
        case "refused": return "You said no"
        default: return what.prefix(1).uppercased() + what.dropFirst()
        }
    }
}
