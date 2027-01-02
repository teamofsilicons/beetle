import Foundation

// Some providers end a sign-in by sending the browser to http://localhost on this Mac, where nothing answers: the page
// doesn't load, and its address has to be copied and pasted into Beetle. This answers there instead, for one sign-in:
// only on this Mac (the loopback address), only that page, only with the `state` Beetle said to expect, and only until it
// is done, given up, or ten minutes old. What arrives goes to the sheet and nowhere else: never into a log.
// Windows' SignInListener.cs does the same.

final class SignInListener: @unchecked Sendable {
    static let most: TimeInterval = 600

    private let address: String, path: String, state: String
    private let port: UInt16
    private let q = DispatchQueue(label: "beetle.signin.listener")
    // All of these are only touched on `q`.
    private var doors: [DispatchSourceRead] = []
    private var limit: DispatchSourceTimer?
    private var ended: (@Sendable (String?) -> Void)?
    private var visitors = 0

    /// `listen` of a sign-in's step: where the browser will be sent, and what has to come with it (server/listen.js).
    init?(_ listen: JSON) {
        address = listen.s("address")
        state = listen.s("state")
        guard let u = URLComponents(string: address), u.scheme == "http", let host = u.host, ["localhost", "127.0.0.1", "[::1]", "::1"].contains(host),
              let p = u.port, (1024...65535).contains(p), u.query == nil, u.fragment == nil, u.user == nil, !state.isEmpty else { return nil }
        port = UInt16(p)
        path = u.percentEncodedPath.isEmpty ? "/" : u.percentEncodedPath
    }

    deinit { for d in doors { d.cancel() }; limit?.cancel() }

    /// Starts to listen. False when the port is taken: another program's own sign-in may hold it, and then the address is
    /// pasted as before. `ended` hears once, on the main thread: the address that arrived, or nil when the time was over.
    func start(for seconds: TimeInterval = most, _ ended: @escaping @Sendable (String?) -> Void) -> Bool {
        q.sync {
            guard doors.isEmpty, !Self.answers(AF_INET, port), !Self.answers(AF_INET6, port), let four = Self.open(AF_INET, port) else { return false }
            var all = [four]
            switch Self.open(AF_INET6, port) {
            case let six?: all.append(six)
            case nil where errno == EADDRINUSE: close(four); return false
            case nil: break                                       // this Mac has no IPv6: the browser uses the other one
            }
            self.ended = ended
            doors = all.map { fd in
                let d = DispatchSource.makeReadSource(fileDescriptor: fd, queue: q)
                d.setEventHandler { [weak self] in self?.visit(fd) }
                d.setCancelHandler { close(fd) }
                d.resume()
                return d
            }
            let t = DispatchSource.makeTimerSource(queue: q)
            t.schedule(wallDeadline: .now() + seconds)
            t.setEventHandler { [weak self] in self?.end(nil) }
            t.resume()
            limit = t
            return true
        }
    }

    /// Stops at once, and says nothing any more.
    func stop() {
        q.sync { ended = nil; shut() }
        q.sync {}                                                 // its doors are closed by now
    }

    private func shut() {
        for d in doors { d.cancel() }
        doors = []
        limit?.cancel()
        limit = nil
    }

    private func end(_ arrived: String?) {
        let tell = ended
        ended = nil
        shut()
        if let tell { DispatchQueue.main.async { tell(arrived) } }
    }

    // ---------- the browser comes ----------

    private func visit(_ door: Int32) {
        let fd = accept(door, nil, nil)
        guard fd >= 0 else { return }
        guard visitors < 8 else { close(fd); return }
        visitors += 1
        var on: Int32 = 1, patience = timeval(tv_sec: 10, tv_usec: 0)
        setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
        setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &patience, socklen_t(MemoryLayout<timeval>.size))
        setsockopt(fd, SOL_SOCKET, SO_SNDTIMEO, &patience, socklen_t(MemoryLayout<timeval>.size))
        _ = fcntl(fd, F_SETFL, fcntl(fd, F_GETFL) & ~O_NONBLOCK)
        DispatchQueue.global(qos: .userInitiated).async { [self] in
            let asked = Self.request(fd)
            let (page, arrived) = q.sync { judge(asked) }
            Self.send(page, fd)
            close(fd)
            q.async { [self] in visitors -= 1; if let arrived { end(arrived) } }
        }
    }

    /// The page to show, and the whole address when this is the one that was waited for.
    private func judge(_ asked: String?) -> (Data, String?) {
        guard let asked, ended != nil else { return (Self.page(404, "There is nothing here."), nil) }
        let parts = asked.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
        guard parts.first.map(String.init) == path else { return (Self.page(404, "There is nothing here."), nil) }
        let query = parts.count > 1 ? String(parts[1]) : ""
        var u = URLComponents()
        guard Self.plain(query) else { return (Self.page(400, "That address can’t be read."), nil) }
        u.percentEncodedQuery = query.replacingOccurrences(of: "+", with: "%20")
        let said = u.queryItems ?? []
        let states = said.filter { $0.name == "state" }.map { $0.value ?? "" }
        guard states == [state], said.contains(where: { ["code", "error"].contains($0.name) && !($0.value ?? "").isEmpty }) else {
            return (Self.page(400, "This isn’t the sign-in Beetle is waiting for.", "Go back to Beetle and open the page from there."), nil)
        }
        return (Self.page(200, "You can go back to Beetle", "You can close this page."), "\(address)?\(query)")
    }

    /// Only what an address may hold, and every % followed by what it stands for.
    private static func plain(_ query: String) -> Bool { query.range(of: "^(?:[A-Za-z0-9._~!$&'()*+,;=:@/?-]|%[0-9A-Fa-f]{2})*$", options: .regularExpression) != nil }

    // ---------- sockets ----------

    private static func here<T>(_ family: Int32, _ port: UInt16, _ use: (UnsafePointer<sockaddr>, socklen_t) -> T) -> T {
        if family == AF_INET {
            var a = sockaddr_in()
            a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); a.sin_family = sa_family_t(AF_INET); a.sin_port = port.bigEndian; a.sin_addr.s_addr = INADDR_LOOPBACK.bigEndian
            return withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { use($0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        }
        var a = sockaddr_in6()
        a.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size); a.sin6_family = sa_family_t(AF_INET6); a.sin6_port = port.bigEndian; a.sin6_addr = in6addr_loopback
        return withUnsafePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { use($0, socklen_t(MemoryLayout<sockaddr_in6>.size)) } }
    }

    /// Whether someone listens there already. Asked first, for a port just left can only be taken again with SO_REUSEADDR,
    /// and that would take it away from a program that listens on every address.
    private static func answers(_ family: Int32, _ port: UInt16) -> Bool {
        let fd = socket(family, SOCK_STREAM, 0)
        guard fd >= 0 else { return false }
        defer { close(fd) }
        return here(family, port) { connect(fd, $0, $1) } == 0
    }

    private static func open(_ family: Int32, _ port: UInt16) -> Int32? {
        let fd = socket(family, SOCK_STREAM, 0)
        guard fd >= 0 else { return nil }
        var on: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
        _ = fcntl(fd, F_SETFD, FD_CLOEXEC)
        _ = fcntl(fd, F_SETFL, O_NONBLOCK)
        guard here(family, port, { bind(fd, $0, $1) }) == 0, listen(fd, 8) == 0 else { let why = errno; close(fd); errno = why; return nil }
        return fd
    }

    /// What a GET asks for (path and query), once its head is in.
    private static func request(_ fd: Int32) -> String? {
        var got = Data(), part = [UInt8](repeating: 0, count: 4096)
        let end = Data("\r\n\r\n".utf8), until = Date().addingTimeInterval(10)
        while got.range(of: end) == nil {
            guard got.count < 32_768, Date() < until else { return nil }
            let n = recv(fd, &part, part.count, 0)
            guard n > 0 else { return nil }
            got.append(contentsOf: part[0..<n])
        }
        let line = String(decoding: got.prefix { $0 != 13 }, as: UTF8.self).split(separator: " ", omittingEmptySubsequences: false)
        return line.count == 3 && line[0] == "GET" && line[1].hasPrefix("/") && line[2].hasPrefix("HTTP/1.") ? String(line[1]) : nil
    }

    private static func send(_ page: Data, _ fd: Int32) {
        var at = 0
        page.withUnsafeBytes { raw in
            while at < page.count {
                let n = Darwin.send(fd, raw.baseAddress! + at, page.count - at, 0)
                if n <= 0 { return }
                at += n
            }
        }
        shutdown(fd, SHUT_WR)
    }

    private static func page(_ status: Int, _ title: String, _ more: String = "") -> Data {
        let html = """
        <!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Beetle</title>
        <style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-content:center;text-align:center;font:16px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif}h1{font-size:22px;font-weight:600;margin:0 24px 6px}p{margin:0 24px;opacity:.65}</style>
        <h1>\(title)</h1><p>\(more)</p></html>
        """
        let words = [200: "OK", 400: "Bad Request", 404: "Not Found"][status] ?? "OK"
        return Data("""
        HTTP/1.1 \(status) \(words)\r
        Content-Type: text/html; charset=utf-8\r
        Content-Length: \(html.utf8.count)\r
        Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'\r
        Referrer-Policy: no-referrer\r
        Cache-Control: no-store\r
        Connection: close\r
        \r
        \(html)
        """.utf8)
    }
}
