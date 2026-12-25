import Darwin
import Foundation

/// Beetle can go without a word: a crash, Force Quit, `kill -9`. What it started for a silicon must not
/// go on then, with nobody to see it. So a small process of Beetle's own waits beside it, told of each
/// command before that command runs its first line. When Beetle is gone, however it went, it ends them all.
final class Leash: @unchecked Sendable {
    static let shared = Leash()
    /// What the waiting process is: Beetle itself, asked to do only this. Not set, nothing waits (tests).
    var program: String?
    static let word = "--leash"

    /// A command as the waiting process knows it: its fence's mark, and its first process.
    struct Held: Equatable {
        var mark: String
        var pid: pid_t
        var began: Double

        var text: String { "\(mark):\(pid):\(began)" }
        init(_ pid: pid_t, _ mark: String) { self.pid = pid; self.mark = mark; began = pid > 0 ? Proc.began(pid) ?? 0 : 0 }
        init?(_ s: Substring) {
            let p = s.split(separator: ":", omittingEmptySubsequences: false)
            guard p.count == 3, let pid = pid_t(p[1]), pid > 1 || (pid == 0 && !p[0].isEmpty), let at = Double(p[2]) else { return nil }
            mark = String(p[0]); self.pid = pid; began = at
        }
    }

    private let lock = NSLock()
    private var line: Int32 = -1
    private var waits: pid_t = 0
    private var held: [Held] = []

    /// `pid` was started, and stands still until this returns. 0: it is about to be, and known by its mark.
    func take(_ pid: pid_t, _ mark: String) throws {
        try lock.withLock {
            guard program != nil else { return }
            held.append(Held(pid, mark))
            if tell() { return }
            do {
                try start()
                guard tell() else { throw Proc.Failed(what: "Nothing would end it if Beetle did, so it was not run.") }
            } catch { held.removeLast(); throw error }
        }
    }

    /// It ended, with everything that came of it.
    func drop(_ pid: pid_t, _ mark: String) {
        lock.withLock {
            guard let i = held.firstIndex(where: { $0.pid == pid && $0.mark == mark }) else { return }
            held.remove(at: i)
            _ = tell()
        }
    }

    private func tell() -> Bool {
        guard line >= 0 else { return false }
        let d = Array((held.map(\.text).joined(separator: " ") + "\n").utf8)
        var at = 0
        while at < d.count {
            let n = d.withUnsafeBytes { write(line, $0.baseAddress! + at, d.count - at) }
            if n > 0 { at += n } else if n < 0 && errno == EINTR { continue } else { close(line); line = -1; return false }
        }
        return true
    }

    private func start() throws {
        if waits > 0 { var st: Int32 = 0; waitpid(waits, &st, WNOHANG); waits = 0 }
        var ends: [Int32] = [-1, -1]
        guard let program, pipe(&ends) == 0 else { throw Proc.Failed(what: "It could not be started.") }
        for f in ends { _ = fcntl(f, F_SETFD, FD_CLOEXEC) }
        _ = fcntl(ends[1], F_SETNOSIGPIPE, 1)
        var attr: posix_spawnattr_t?, acts: posix_spawn_file_actions_t?
        posix_spawnattr_init(&attr); posix_spawn_file_actions_init(&acts)
        defer { posix_spawnattr_destroy(&attr); posix_spawn_file_actions_destroy(&acts); close(ends[0]) }
        posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_SETSID | POSIX_SPAWN_CLOEXEC_DEFAULT))
        posix_spawn_file_actions_adddup2(&acts, ends[0], 0)
        posix_spawn_file_actions_addopen(&acts, 1, "/dev/null", O_WRONLY, 0)
        posix_spawn_file_actions_addopen(&acts, 2, "/dev/null", O_WRONLY, 0)
        var argv: [UnsafeMutablePointer<CChar>?] = [strdup(program), strdup(Self.word), nil]
        var env: [UnsafeMutablePointer<CChar>?] = [nil]
        defer { argv.forEach { free($0) } }
        guard posix_spawn(&waits, program, &acts, &attr, &argv, &env) == 0 else { waits = 0; close(ends[1]); throw Proc.Failed(what: "It could not be started.") }
        line = ends[1]
    }

    // ---------- in the waiting process ----------

    /// Reads what there is, a whole list on each line, until the other end is gone; then ends the last list.
    static func hold(_ fd: Int32) {
        var rest = Data(), last: [Held] = []
        var buffer = [UInt8](repeating: 0, count: 16 << 10)
        while true {
            let n = read(fd, &buffer, buffer.count)
            if n < 0 && errno == EINTR { continue }
            if n <= 0 { break }
            rest.append(contentsOf: buffer[0..<n])
            guard let e = rest.lastIndex(of: 10) else { continue }
            let whole = rest[..<e]
            let l = whole.lastIndex(of: 10).map { whole[whole.index(after: $0)...] } ?? whole
            last = String(decoding: l, as: UTF8.self).split(separator: " ").compactMap(Held.init)
            rest = Data(rest[rest.index(after: e)...])
        }
        end(last)
    }

    /// Looked for again until nothing is left, for what was being started meanwhile.
    static func end(_ list: [Held]) {
        guard !list.isEmpty else { return }
        for pass in 0..<20 {
            var found = false
            for x in list {
                // Its number may belong to another process by now: then only the mark counts.
                let others = x.pid == 0 || Proc.began(x.pid).map { $0 != x.began } ?? false
                for p in Proc.family(of: others ? nil : x.pid, mark: x.mark) where kill(p, SIGKILL) == 0 { found = true }
            }
            if !found && pass >= 4 { return }
            usleep(50_000)
        }
    }
}
