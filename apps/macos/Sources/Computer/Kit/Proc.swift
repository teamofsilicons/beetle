import Darwin
import Foundation
import Security

/// A process Beetle started, with everything it started in turn.
///
/// It leads a session of its own, and is not answered for by Beetle: what the person let Beetle do (use other
/// apps, see the screen) is not thereby allowed to a command (`disclaim`). A small app of Beetle's answers for
/// all commands instead (`helper`), so that macOS can ask about one that wants a folder, under Beetle's name.
/// The mark of its fence tells which processes came of it, also ones that left its session to stay behind.
@_silgen_name("beetle_refuses") private func refuses(_ pid: pid_t, _ name: UnsafePointer<CChar>) -> Int32

final class Proc: @unchecked Sendable {
    let pid: pid_t
    /// What Beetle itself started and hears the end from: the helper, or without one the process.
    private let waits: pid_t
    private let began: Double?
    /// Its fence's.
    let mark: String
    /// The terminal it talks to, or the end of a pipe its output comes from.
    let out: Int32
    /// Its input, when that is a pipe.
    private(set) var input: Int32
    let pty: Bool
    /// The terminal's other side, held until it ends: before the shell has opened it (which takes a
    /// while on a busy Mac) and with no one at it, reading would say that all is over.
    private var kept: Int32 = -1
    private let lock = NSLock()
    private var over = false

    struct Failed: LocalizedError {
        var what: String
        var errorDescription: String? { what }
    }

    private typealias Disclaim = @convention(c) (UnsafeMutablePointer<posix_spawnattr_t?>, Int32) -> Int32
    private typealias Answers = @convention(c) (pid_t) -> pid_t
    private static let here = UnsafeMutableRawPointer(bitPattern: -2)
    private static let disclaim = dlsym(here, "responsibility_spawnattrs_setdisclaim").map { unsafeBitCast($0, to: Disclaim.self) }
    private static let answers = dlsym(here, "responsibility_get_pid_responsible_for_pid").map { unsafeBitCast($0, to: Answers.self) }

    /// The app that answers to macOS for commands (Commands/main.c). Not set, each answers for itself (tests).
    static var helper: URL?
    /// The team Beetle is signed by.
    private static let team: String? = {
        var me: SecCode?, file: SecStaticCode?, info: CFDictionary?
        guard SecCodeCopySelf([], &me) == errSecSuccess, let me, SecCodeCopyStaticCode(me, [], &file) == errSecSuccess, let file,
              SecCodeCopySigningInformation(file, SecCSFlags(rawValue: kSecCSSigningInformation), &info) == errSecSuccess else { return nil }
        return (info as? [String: Any])?[kSecCodeInfoTeamIdentifier as String] as? String
    }()

    /// The program of the helper, if it is there and ours.
    static func program(of app: URL, team: String? = Proc.team) throws -> String {
        let no = Failed(what: "A part of Beetle is missing or was changed, so no commands are run. Install Beetle again.")
        let program = app.appendingPathComponent("Contents/MacOS/BeetleCommands").path
        guard FileManager.default.isExecutableFile(atPath: program) else { throw no }
        guard let team else {
            // Built without a certificate, there is nothing to compare with.
            #if DEBUG
            return program
            #else
            throw no
            #endif
        }
        var code: SecStaticCode?, want: SecRequirement?
        let ours = "anchor apple generic and identifier \"com.teamofsilicons.beetle.commands\" and certificate leaf[subject.OU] = \"\(team)\""
        guard SecRequirementCreateWithString(ours as CFString, [], &want) == errSecSuccess, SecStaticCodeCreateWithPath(app as CFURL, [], &code) == errSecSuccess, let code,
              SecStaticCodeCheckValidity(code, SecCSFlags(rawValue: kSecCSStrictValidate | kSecCSCheckAllArchitectures), want) == errSecSuccess else { throw no }
        return program
    }

    /// The number the helper says: the command's, or below zero why there is none.
    private static func number(from line: Int32) -> pid_t? {
        var n: pid_t = 0, have = 0
        let until = Date().addingTimeInterval(15), size = MemoryLayout<pid_t>.size
        while have < size {
            var p = pollfd(fd: line, events: Int16(POLLIN), revents: 0)
            let left = Int32(max(0, until.timeIntervalSinceNow) * 1000)
            let ready = poll(&p, 1, left)
            if ready < 0 && errno == EINTR { continue }
            guard ready > 0 else { return nil }
            let got = withUnsafeMutableBytes(of: &n) { read(line, $0.baseAddress! + have, size - have) }
            if got < 0 && errno == EINTR { continue }
            guard got > 0 else { return nil }
            have += got
        }
        return n
    }

    /// `size` gives it a terminal; without one, pipes.
    init(_ args: [String], env: [String: String], cwd: String, size: (cols: Int, rows: Int)?, mark: String = "") throws {
        self.mark = mark
        guard getuid() != 0, geteuid() != 0 else { throw Failed(what: "Beetle runs nothing as an administrator.") }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: cwd, isDirectory: &isDir), isDir.boolValue else { throw Failed(what: "There is no folder \(Paths.short(cwd)).") }
        let helper = try Self.helper.map { try Self.program(of: $0) }

        var attr: posix_spawnattr_t?
        posix_spawnattr_init(&attr)
        defer { posix_spawnattr_destroy(&attr) }
        posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_CLOEXEC_DEFAULT | POSIX_SPAWN_SETSIGDEF | POSIX_SPAWN_SETSIGMASK | (helper == nil ? POSIX_SPAWN_SETSID | POSIX_SPAWN_START_SUSPENDED : 0)))
        var all = sigset_t(), none = sigset_t()
        sigfillset(&all); sigemptyset(&none)
        posix_spawnattr_setsigdefault(&attr, &all)
        posix_spawnattr_setsigmask(&attr, &none)
        guard let disclaim = Self.disclaim, disclaim(&attr, 1) == 0 else { throw Failed(what: "This Mac can’t keep commands apart from what Beetle may do, so none are run.") }
        var acts: posix_spawn_file_actions_t?
        posix_spawn_file_actions_init(&acts)
        defer { posix_spawn_file_actions_destroy(&acts) }
        posix_spawn_file_actions_addchdir_np(&acts, cwd)

        var run = args
        var parent: [Int32] = [], child: [Int32] = []
        func closeAll(_ l: [Int32]) { for f in l { close(f) } }
        if let size {
            var master: Int32 = -1, slave: Int32 = -1
            var name = [CChar](repeating: 0, count: 1024)
            var w = winsize(ws_row: UInt16(size.rows), ws_col: UInt16(size.cols), ws_xpixel: 0, ws_ypixel: 0)
            guard openpty(&master, &slave, &name, nil, &w) == 0 else { throw Failed(what: "No terminal could be opened.") }
            _ = fcntl(master, F_SETFD, FD_CLOEXEC)
            _ = fcntl(slave, F_SETFD, FD_CLOEXEC)
            parent = [master, slave]; kept = slave
            let tty = String(cString: name)
            posix_spawn_file_actions_addopen(&acts, 0, "/dev/null", O_RDWR, 0)
            posix_spawn_file_actions_adddup2(&acts, 0, 1)
            posix_spawn_file_actions_adddup2(&acts, 0, 2)
            // Opened by the leader of a new session, the terminal becomes its own: ^C and the like work.
            run = ["/bin/sh", "-c", "exec <>\"$0\" >&0 2>&1; exec \"$@\"", tty] + args
            out = master; input = -1; pty = true
        } else {
            var o: [Int32] = [-1, -1], i: [Int32] = [-1, -1]
            guard pipe(&o) == 0, pipe(&i) == 0 else { closeAll(o.filter { $0 >= 0 }); throw Failed(what: "It could not be started.") }
            for f in o + i { _ = fcntl(f, F_SETFD, FD_CLOEXEC) }
            _ = fcntl(i[1], F_SETNOSIGPIPE, 1)
            posix_spawn_file_actions_adddup2(&acts, i[0], 0)
            posix_spawn_file_actions_adddup2(&acts, o[1], 1)
            posix_spawn_file_actions_adddup2(&acts, o[1], 2)
            parent = [o[0], i[1]]; child = [o[1], i[0]]
            out = o[0]; input = i[1]; pty = false
        }
        var says: [Int32] = [-1, -1]
        if let helper {
            guard pipe(&says) == 0 else { closeAll(parent + child); throw Failed(what: "It could not be started.") }
            for f in says { _ = fcntl(f, F_SETFD, FD_CLOEXEC) }
            // The last of them: 3 may be one that was copied just before.
            posix_spawn_file_actions_adddup2(&acts, says[1], 3)
            child.append(says[1])
            run = [helper] + run
        }
        defer { if says[0] >= 0 { close(says[0]) } }
        var argv: [UnsafeMutablePointer<CChar>?] = run.map { strdup($0) } + [nil]
        var envp: [UnsafeMutablePointer<CChar>?] = env.map { strdup("\($0.key)=\($0.value)") } + [nil]
        defer { argv.forEach { free($0) }; envp.forEach { free($0) } }
        var p: pid_t = 0
        let rc = posix_spawn(&p, run[0], &acts, &attr, &argv, &envp)
        closeAll(child)
        guard rc == 0 else { closeAll(parent); throw Failed(what: "It could not be started: \(String(cString: strerror(rc))).") }
        waits = p
        if helper != nil {
            let n = Self.number(from: says[0])
            guard let n, n > 1 else {
                kill(p, SIGKILL)
                var st: Int32 = 0; waitpid(p, &st, 0)
                closeAll(parent)
                throw Failed(what: n.map { "It could not be started: \(String(cString: strerror(-$0)))." } ?? "It could not be started.")
            }
            pid = n
        } else { pid = p }
        began = Self.began(pid)
        // It stands still until what ends it, should Beetle go, knows of it.
        do { try Leash.shared.take(pid, mark) } catch { kill(pid, SIGKILL); var st: Int32 = 0; waitpid(waits, &st, 0); closeAll(parent); throw error }
        kill(pid, SIGCONT)
    }

    // ---------- talking to it ----------

    /// Gives what it prints as it comes, then how it ended. On a queue of its own.
    func follow(_ queue: DispatchQueue, output: @escaping @Sendable (Data) -> Void, ended: @escaping @Sendable (Int32) -> Void) {
        let reader = Thread { [self] in
            var buffer = [UInt8](repeating: 0, count: 64 << 10)
            var gone: Int32?
            while true {
                var p = pollfd(fd: out, events: Int16(POLLIN), revents: 0)
                let ready = poll(&p, 1, gone == nil ? 250 : 0)
                if ready > 0 {
                    let n = read(out, &buffer, buffer.count)
                    if n > 0 { let d = Data(buffer[0..<n]); queue.sync { output(d) }; continue }
                    if n < 0 && (errno == EINTR || errno == EAGAIN) { continue }
                    if gone == nil { gone = wait(block: true) }
                    break
                }
                if ready < 0 && errno == EINTR { continue }
                // It ended, and nothing more is waiting to be read: what it left running keeps no one waiting.
                if gone != nil { break }
                gone = wait(block: false)
            }
            // The helper alone was ended: the command does not go on without it.
            if waits != pid, let began, Self.began(pid) == began { kill(pid, SIGKILL) }
            lock.withLock { over = true; close(out); if kept >= 0 { close(kept); kept = -1 }; if input >= 0 { close(input); input = -1 } }
            let code = gone ?? -1
            queue.async { ended(code) }
        }
        reader.stackSize = 512 << 10
        reader.name = "beetle.proc.\(pid)"
        reader.start()
    }

    /// Runs it to its end, or until its time is up or the task is ended: all it printed, and how it ended.
    static func whole(_ args: [String], env: [String: String], cwd: String, mark: String, seconds: Int) async throws -> (said: Data, code: Int32) {
        final class All: @unchecked Sendable { var data = Data() }
        let p = try Proc(args, env: env, cwd: cwd, size: nil, mark: mark), all = All()
        p.closeInput()
        let limit = Task { try await Task.sleep(nanoseconds: UInt64(seconds) * 1_000_000_000); p.end() }
        defer { limit.cancel(); p.end(); Leash.shared.drop(p.pid, mark) }
        let code = await withTaskCancellationHandler {
            await withCheckedContinuation { c in p.follow(DispatchQueue(label: "beetle.tool"), output: { all.data.append($0) }, ended: { c.resume(returning: $0) }) }
        } onCancel: { p.end() }
        return (all.data, code)
    }

    private func wait(block: Bool) -> Int32? {
        var st: Int32 = 0
        while true {
            let r = waitpid(waits, &st, block ? 0 : WNOHANG)
            if r == 0 { return nil }
            if r < 0 { if errno == EINTR { continue }; return -1 }
            let sig = st & 0x7F
            return sig == 0 ? (st >> 8) & 0xFF : 128 + sig
        }
    }

    /// Everything is written, also what the terminal takes a while to take in.
    func write(_ d: Data) {
        let fd = lock.withLock { over ? -1 : pty ? out : input }
        guard fd >= 0 else { return }
        d.withUnsafeBytes { raw in
            var at = 0
            let until = Date().addingTimeInterval(10)
            while at < raw.count, Date() < until {
                let n = Darwin.write(fd, raw.baseAddress! + at, min(raw.count - at, 1024))
                if n > 0 { at += n } else if errno == EAGAIN || errno == EINTR { usleep(2000) } else { break }
            }
        }
    }

    func closeInput() { lock.withLock { if input >= 0 { close(input); input = -1 } } }

    func resize(cols: Int, rows: Int) {
        guard pty, lock.withLock({ !over }) else { return }
        var w = winsize(ws_row: UInt16(clamping: rows), ws_col: UInt16(clamping: cols), ws_xpixel: 0, ws_ypixel: 0)
        _ = ioctl(out, TIOCSWINSZ, &w)
    }

    // ---------- how it stands ----------

    var running: Bool { lock.withLock { !over } }

    /// The program that has the terminal, or nil while the shell itself waits for a command.
    var front: (pid: pid_t, name: String)? {
        guard pty, running else { return nil }
        let g = tcgetpgrp(out)
        guard g > 0, g != pid else { return nil }
        return (g, Self.name(g) ?? "")
    }

    /// What is typed is not shown: a password is asked for. (A shell's own line editing hides it too, but takes key by key.)
    var asksSecret: Bool {
        guard pty, running else { return false }
        var t = termios()
        guard tcgetattr(out, &t) == 0 else { return false }
        return t.c_lflag & tcflag_t(ECHO) == 0 && t.c_lflag & tcflag_t(ICANON) != 0
    }

    /// The folder the shell is in now.
    var folder: String? {
        var info = proc_vnodepathinfo()
        let size = Int32(MemoryLayout<proc_vnodepathinfo>.size)
        guard proc_pidinfo(pid, PROC_PIDVNODEPATHINFO, 0, &info, size) == size else { return nil }
        let p = withUnsafePointer(to: &info.pvi_cdir.vip_path) { $0.withMemoryRebound(to: CChar.self, capacity: Int(MAXPATHLEN)) { String(cString: $0) } }
        return p.isEmpty ? nil : p
    }

    /// When it was started, to tell it from a later process with the same number.
    static func began(_ p: pid_t) -> Double? {
        var i = proc_bsdinfo()
        let size = Int32(MemoryLayout<proc_bsdinfo>.size)
        guard proc_pidinfo(p, PROC_PIDTBSDINFO, 0, &i, size) == size else { return nil }
        return Double(i.pbi_start_tvsec) + Double(i.pbi_start_tvusec) / 1e6
    }

    static func name(_ p: pid_t) -> String? {
        var b = [CChar](repeating: 0, count: 256)
        return proc_name(p, &b, 256) > 0 ? String(cString: b) : nil
    }

    // ---------- the end of it ----------

    /// It and everything that came of it, also what moved to a session of its own.
    var family: [pid_t] { Self.family(of: pid, mark: mark) }

    static func markName(_ mark: String) -> String { "beetle.job.\(mark)" }
    /// Whether it is in the fence with this mark. (Another app's fence may refuse every name.)
    static func bears(_ p: pid_t, _ mark: String) -> Bool { !mark.isEmpty && refuses(p, markName(mark)) == 1 && refuses(p, "beetle.none.\(mark)") == 0 }

    /// What came of `root`, and what is in the fence with this mark.
    static func family(of root: pid_t?, mark: String) -> [pid_t] {
        var pids = [pid_t](repeating: 0, count: 16384)
        let n = Int(proc_listallpids(&pids, Int32(pids.count * MemoryLayout<pid_t>.size)))
        guard n > 0 else { return root.map { [$0] } ?? [] }
        let me = getpid()
        var parents: [pid_t: pid_t] = [:]
        var out = Set(root.map { [$0] } ?? [])
        for p in pids.prefix(n) where p > 1 && p != me {
            var i = proc_bsdshortinfo()
            let size = Int32(MemoryLayout<proc_bsdshortinfo>.size)
            guard proc_pidinfo(p, PROC_PIDT_SHORTBSDINFO, 0, &i, size) == size, i.pbsi_uid == getuid() else { continue }
            parents[p] = pid_t(i.pbsi_ppid)
            if root != nil && (getsid(p) == root || answers?(p) == root) || bears(p, mark) { out.insert(p) }
        }
        var more = true
        while more {
            more = false
            for (p, up) in parents where !out.contains(p) && out.contains(up) { out.insert(p); more = true }
        }
        return Array(out)
    }

    /// Asked to end, then ended. Looked for again at the end, so nothing started meanwhile stays.
    func stop(after patience: TimeInterval = 2) {
        guard running else { return }
        let first = family
        for p in first { kill(p, SIGHUP); kill(p, SIGTERM); kill(p, SIGCONT) }
        DispatchQueue.global(qos: .userInitiated).asyncAfter(deadline: .now() + patience) { [self] in end(first) }
    }

    /// At once, for when the app itself is going.
    func end(_ known: [pid_t]? = nil) {
        // One that already ended may have given its number to another process: only what is still of this family.
        var all = Set(family)
        if let known { let now = all; all = now.union(known.filter { getsid($0) == pid || Self.answers?($0) == pid || Self.bears($0, mark) }) }
        for p in all where p != pid || running { kill(p, SIGKILL) }
    }
}
