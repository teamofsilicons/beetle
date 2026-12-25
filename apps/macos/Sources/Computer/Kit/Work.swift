import Foundation

/// The silicon something runs for, by its own id.
struct Asker: Codable, Hashable, Sendable {
    var id: String
    var handle = ""
    var name: String
    var pfp: String?

    init(id: String, handle: String = "", name: String, pfp: String? = nil) { self.id = id; self.handle = handle; self.name = name; self.pfp = pfp }
    init(_ j: JSON) {
        // A silicon made anew under the same name is another one: only its uuid tells.
        id = j.so("uuid")?.nilIfBlank ?? j.s("id"); handle = j.s("handle"); name = j.so("name")?.nilIfBlank ?? j.s("id"); pfp = j.so("pfp")
    }
}

/// How a terminal or a command stands.
struct Standing: Equatable, Sendable {
    /// A program runs in the terminal; false: the shell waits for a command.
    var busy = false
    var waiting = false
    var secret = false
    /// The person took it over or paused it: a silicon only reads.
    var held = false
    var program = ""
    var cwd = ""
    /// The last thing a silicon typed, by its number; and whether what came of it is known by now.
    var typed = 0
    var settled = true
    var over = false
    var exit: Int32?
    var error: String?
}

/// One terminal, or one command: a process inside the fence, what it printed, and how it stands.
/// Everything happens in turn on its own queue.
final class Work: Identifiable, @unchecked Sendable {
    let id: String
    let asker: Asker?
    let isTerminal: Bool
    let name: String
    /// The exact command, for a command.
    let command: String
    let cwd: String
    /// Where it may write, if it is kept to folders.
    let folders: [String]?
    let began = Date()
    let tape: Tape

    /// Raw output as it comes, and how it stands when that changed. On its queue.
    var onOutput: (@Sendable (_ at: Int, Data) -> Void)?
    var onChange: (@Sendable (Standing) -> Void)?

    private let q: DispatchQueue
    /// What is typed goes in on another: a program that takes nothing in must not stop its output.
    private let keys: DispatchQueue
    private var proc: Proc?
    private var state = Standing()
    private var lastOutput = Date()
    private var lastInput = Date.distantPast
    private var timer: DispatchSourceTimer?
    private var limit: DispatchWorkItem?
    private var why: String?
    private(set) var cols: Int
    private(set) var rows: Int

    struct Plan: Sendable {
        var id: String
        var asker: Asker?
        var name = ""
        /// nil: a terminal.
        var command: String?
        var stdin: String?
        var cwd: String
        var shell: String?
        var cols = 120
        var rows = 32
        var folders: [String]?
        /// Seconds; 0: none.
        var timeout = 0
        var passes: [String] = []
    }

    /// Where Beetle's own things are and where a command keeps its temporary ones.
    struct Place: Sendable {
        var closed: [String]
        /// Closed too where a command is kept to folders.
        var personal: [String] = Fence.personal
        var shellFiles: URL
        var work: URL
        var logs: URL

        /// Beetle's folder for this, as the app has it: all of it closed, but for reading what a shell starts with.
        static func inside(_ folder: URL, closed: [String], work: URL) -> Place {
            Place(closed: closed + [folder.path], shellFiles: folder.appendingPathComponent("shell", isDirectory: true), work: work, logs: folder.appendingPathComponent("output", isDirectory: true))
        }
    }

    init(_ p: Plan, in place: Place, env: [String: String] = ProcessInfo.processInfo.environment) throws {
        id = p.id; asker = p.asker; isTerminal = p.command == nil; name = p.name; command = p.command ?? ""
        cwd = Paths.real(p.cwd); folders = p.folders; cols = p.cols; rows = p.rows
        q = DispatchQueue(label: "beetle.work.\(p.id)")
        keys = DispatchQueue(label: "beetle.keys.\(p.id)")
        let safe = p.id.filter { $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }
        let work = place.work.appendingPathComponent(p.asker.map { $0.id.map { $0.isLetter || $0.isNumber ? String($0) : "-" }.joined() } ?? "mine")
        try FileManager.default.createDirectory(at: work.appendingPathComponent("tmp"), withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try FileManager.default.createDirectory(at: place.logs, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        try LoginShell.write(to: place.shellFiles)
        tape = Tape(file: place.logs.appendingPathComponent("\(safe).txt"))
        let shell = LoginShell.of(p.shell)
        let real = Paths.real(work.path)
        var vars = shell.variables(env, passing: p.passes, files: Paths.real(place.shellFiles.path), work: real, id: p.id, pty: isTerminal)
        if p.folders != nil { vars.merge(LoginShell.caches(real)) { _, new in new } }
        let fence = Fence(closed: place.closed, opened: [place.shellFiles.path], folders: p.folders, personal: place.personal, work: real)
        let args = [Fence.runner, "-p", fence.profile] + shell.arguments(p.command, files: Paths.real(place.shellFiles.path))
        let proc = try Proc(args, env: vars, cwd: cwd, size: isTerminal ? (p.cols, p.rows) : nil, mark: fence.mark)
        self.proc = proc
        state.cwd = cwd
        q.async { [self] in
            proc.follow(q, output: { [weak self] d in self?.came(d) }, ended: { [weak self] code in self?.ended(code) })
            if !isTerminal {
                if let s = p.stdin { DispatchQueue.global().async { proc.write(Data(s.utf8)); proc.closeInput() } } else { proc.closeInput() }
            }
            if p.timeout > 0 {
                let w = DispatchWorkItem { [weak self] in self?.stopping("It was ended after \(p.timeout) s, the time it was given.") }
                limit = w
                q.asyncAfter(deadline: .now() + .seconds(p.timeout), execute: w)
            }
            if isTerminal { look(every: 0.3) }
        }
    }

    var pid: pid_t { proc?.pid ?? 0 }
    var family: [pid_t] { proc?.family ?? [] }
    var held: Leash.Held? { proc.map { .init($0.pid, $0.mark) } }
    var standing: Standing { q.sync { state } }
    var lastTyped: Int { q.sync { state.typed } }

    // ---------- what comes out ----------

    private func came(_ d: Data) {
        lastOutput = Date()
        let text = Data(tape.add(d).utf8)
        if !text.isEmpty { onOutput?(tape.end - text.count, text) }
        if !isTerminal { onChange?(state) }
    }

    private func ended(_ code: Int32) {
        timer?.cancel(); timer = nil
        limit?.cancel()
        // Nothing it started stays behind out of sight.
        proc?.end()
        if let proc { Leash.shared.drop(proc.pid, proc.mark) }
        tape.finish()
        state.over = true; state.busy = false; state.waiting = false; state.secret = false
        state.exit = why == nil ? code : nil
        state.error = why
        onChange?(state)
        onOutput = nil; onChange = nil
    }

    private func look(every s: Double) {
        let t = DispatchSource.makeTimerSource(queue: q)
        t.schedule(deadline: .now() + s, repeating: s, leeway: .milliseconds(100))
        t.setEventHandler { [weak self] in self?.look() }
        t.resume()
        timer = t
    }

    private func look() {
        guard let proc, !state.over else { return }
        var s = state
        let front = proc.front
        s.busy = front != nil
        s.program = front?.name ?? ""
        s.secret = proc.asksSecret
        let quiet = Date().timeIntervalSince(lastOutput) > 0.7
        if !quiet { s.waiting = false } else if s.busy { s.waiting = s.secret || Self.asks(tape.read(max(0, tape.end - 2000)).text) } else { s.waiting = false }
        if let f = proc.folder { s.cwd = f }
        if !s.settled, Date().timeIntervalSince(lastInput) > (quiet ? 0.4 : 2.5) { s.settled = true }
        guard s != state else { return }
        state = s
        onChange?(s)
    }

    /// Whether what a program printed last looks like a question: a line left open, ending as prompts do.
    static func asks(_ s: String) -> Bool {
        guard !s.hasSuffix("\n") else { return false }
        let l = Plain.last(s)
        guard !l.isEmpty else { return false }
        return l.range(of: #"([?:>\])❯›»$#]|\by/n\b.*|\byes/no\b.*|press (any key|enter|return)\b.*|\(end\))\s*$"#, options: [.regularExpression, .caseInsensitive]) != nil
    }

    // ---------- what goes in ----------

    /// Typed by a silicon: in turn, each once, and nothing while the person has the terminal or a
    /// password is asked for (only interrupting it then). Says whether it was typed.
    @discardableResult
    func type(_ n: Int, _ text: String, _ keys: [String]) -> Bool { q.sync { typing(n, text, keys) } }
    func typeLater(_ n: Int, _ text: String, _ keys: [String]) { q.async { [self] in typing(n, text, keys) } }

    @discardableResult
    private func typing(_ n: Int, _ text: String, _ keys: [String]) -> Bool {
        guard n > state.typed, !state.over, let proc else { return false }
        state.typed = n
        let may = !state.held && !(proc.asksSecret && !(text.isEmpty && keys.allSatisfy { ["ctrl-c", "ctrl-d", "esc"].contains($0) }))
        if may { send(text, keys) }
        state.settled = false
        lastInput = Date()
        onChange?(state)
        return may
    }

    /// Typed by the person, or handed over by their keyboard as bytes.
    func person(_ d: Data) { keys.async { [weak self] in self?.proc?.write(d) } }

    private func send(_ text: String, _ keys: [String]) {
        lastOutput = Date()
        state.waiting = false
        // Lines typed one by one, as Return would end them.
        var d = Data(text.replacingOccurrences(of: "\r\n", with: "\r").replacingOccurrences(of: "\n", with: "\r").utf8)
        for k in keys { if let b = Keys.bytes(k) { d.append(Data(b.utf8)) } }
        let p = proc
        self.keys.async { p?.write(d) }
    }

    func hold(_ on: Bool) { q.async { [self] in guard !state.over, state.held != on else { return }; state.held = on; onChange?(state) } }

    func resize(_ c: Int, _ r: Int) {
        q.async { [self] in
            guard c > 0, r > 0, c != cols || r != rows else { return }
            cols = c; rows = r
            proc?.resize(cols: c, rows: r)
        }
    }

    // ---------- the end ----------

    /// Ends it and everything it started.
    func stop(_ reason: String? = nil) { q.async { [self] in stopping(reason) } }

    private func stopping(_ reason: String?) {
        guard !state.over, why == nil else { return }
        why = reason ?? ""
        proc?.stop()
    }

    /// At once: the app is closing.
    func kill() { why = why ?? ""; proc?.end() }
}

/// Sends what something prints and how it stands to Beetle: in order, nothing twice, nothing left
/// out, and on from where Beetle has it after the connection was gone.
actor Uplink {
    typealias Post = @Sendable (JSON) async throws -> JSON

    private let tape: Tape?
    private let post: Post
    /// Beetle wants no more of it: end it.
    private let stopped: @Sendable () -> Void
    private var have: Int
    private var news: [String: JSON] = [:]
    private var last: [String: JSON]?
    private var going = false
    private var done = false
    private var failures = 0
    private var nap: Task<Void, Never>?
    static let gap: UInt64 = 120_000_000

    init(tape: Tape?, have: Int = 0, post: @escaping Post, stopped: @escaping @Sendable () -> Void) {
        self.tape = tape; self.have = have; self.post = post; self.stopped = stopped
    }

    /// There is something new: output, or these fields.
    func tell(_ fields: [String: JSON] = [:]) {
        guard !done else { return }
        news.merge(fields) { _, new in new }
        go()
    }

    /// How it ended. Said once everything it printed is there.
    func end(_ fields: [String: JSON]) {
        guard !done, last == nil else { return }
        last = fields
        go()
    }

    /// Connected again: Beetle has this much.
    func resume(have n: Int) {
        have = n
        failures = 0
        nap?.cancel()
        go()
    }

    private func go() {
        guard !going, !done else { return }
        going = true
        Task { await run() }
    }

    private func run() async {
        defer { going = false }
        while !done {
            var body = news
            var piece = 0
            if let tape {
                let from = max(have, 0)
                if tape.end > from {
                    let r = tape.read(from)
                    body["seq"] = .number(Double(r.at)); body["output"] = .string(r.text)
                    if r.at > from { body["gap"] = .bool(true) }
                    piece = r.next
                }
            }
            let all = tape.map { max(piece, have) >= $0.end } ?? true
            if let last, all { body.merge(last) { _, new in new } }
            guard !body.isEmpty else { return }
            let sent = news
            let ending = last != nil && all
            do {
                let a = try await post(.object(body))
                failures = 0
                for (k, v) in sent where news[k] == v { news[k] = nil }
                if let h = a.io("have") { have = h } else if piece > 0 { have = piece }
                if ending { done = true; return }
                if a["go"].boolOrNil == false { done = true; stopped(); return }
            } catch let e as ApiError where [400, 404, 410].contains(e.status) {
                // It knows no such thing (any more).
                done = true
                if !ending { stopped() }
                return
            } catch {
                failures += 1
                let wait = min(30, pow(2, Double(min(failures, 5))))
                let t = Task { _ = try? await Task.sleep(nanoseconds: UInt64(wait * 1e9)) }
                nap = t
                await t.value
                continue
            }
            try? await Task.sleep(nanoseconds: Self.gap)
        }
    }
}
