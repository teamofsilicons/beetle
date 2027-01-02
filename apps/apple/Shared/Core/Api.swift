import Foundation

/// What Beetle said went wrong: `{ error: { code, message, hint } }`, or a network failure (status 0).
struct ApiError: Error, Sendable {
    var status: Int
    var code: String
    var message: String
    var hint: String?
    /// Which part of what was sent it is about, when Beetle says ("intuit.dna").
    var at: String?
    /// Where a call is instead ("iPhone 17"), when that is why it was refused.
    var device: String?
    /// Everything else Beetle says about it.
    var details: JSON = .null

    var offline: Bool { status == 0 }
    /// The words to show: the message, then what to do about it.
    var saying: String { [message, hint].compactMap { $0 }.joined(separator: " ") }

    static let unreachable = ApiError(status: 0, code: "offline", message: "Can’t reach Beetle right now.", hint: "Check your connection.")
}

extension Error {
    /// What to tell the carbon about any failure.
    var saying: String { (self as? ApiError)?.saying ?? "Something went wrong. Try again." }
}

/// Beetle's API, as one account of this device. Every request carries its session as Beetle's own cookie,
/// and only to Beetle: never to another host (a picture's link, say). What was begun as one account goes on as that one:
/// whoever asks more than once keeps the `Api` they began with.
final class Api: @unchecked Sendable {
    /// Of the account in use, or of whom something is done for (`Acting`).
    static var shared: Api { of(SessionStore.shared.owner) }
    /// Beetle answered 401: that sign-in ended (signed out elsewhere, or by Silicon Accounts). `object` is an `Ended`.
    static let signedOut = Notification.Name("beetle.api.signedOut")
    final class Ended: NSObject { let owner: Owner; let code: String; init(_ o: Owner, _ c: String) { owner = o; code = c } }

    private static let eachLock = NSLock()
    private static var each: [Owner?: Api] = [:]
    static func of(_ who: Owner?) -> Api {
        eachLock.withLock {
            if let a = each[who] { return a }
            let a = Api(of: who)
            each[who] = a
            return a
        }
    }

    let store: SessionStore
    /// Whose; nil before anyone signed in.
    let owner: Owner?
    private let agent = Device.agent
    let http = Lines.http
    private let streaming = Lines.streaming
    private let patient = Lines.patient
    let transfers = Lines.transfers

    init(of owner: Owner?, store: SessionStore = .shared) { self.owner = owner; self.store = store }

    /// The same few connections for every account.
    private enum Lines {
        private static func session(_ timeout: TimeInterval, _ resource: TimeInterval, lines: Int? = nil) -> URLSession {
            let c = URLSessionConfiguration.ephemeral
            c.httpShouldSetCookies = false
            c.httpCookieAcceptPolicy = .never
            c.timeoutIntervalForRequest = timeout
            c.timeoutIntervalForResource = resource
            c.waitsForConnectivity = false
            if let lines { c.httpMaximumConnectionsPerHost = lines }
            return URLSession(configuration: c)
        }
        static let http = session(45, 300)
        static let transfers = session(360, 3600)
        // Beetle sends a keep-alive every 25 s, so 75 s of silence means the line is gone.
        static let streaming = session(75, 60 * 60 * 24, lines: 24)
        // For the few answers that take minutes (deploying a silicon installs its apps before it answers).
        static let patient = session(15 * 60, 20 * 60)
    }

    /// This account's sign-in as it is now: nil once it has signed out, and then it asks as nobody.
    var signIn: SignIn? { store.of(owner) }

    /// The Beetle the sign-in came from; before signing in, the one this build was made for.
    var base: String { owner?.base ?? Config.baseURL }

    func url(_ path: String) -> URL {
        URL(string: path.hasPrefix("http") ? path : base + path) ?? URL(string: base)!
    }

    /// The app's name and, for Beetle only, the sign-in and which account it is. What is about the whole device says also who
    /// else is signed in on it.
    func dress(_ req: inout URLRequest) {
        req.setValue(agent, forHTTPHeaderField: "User-Agent")
        guard let host = req.url?.host, host == URL(string: base)?.host else { return }
        req.setValue("orgs", forHTTPHeaderField: "Beetle-Knows")
        guard let me = signIn else { return }
        let also = Api.forDevice(req.url?.path ?? "") ? store.all.filter { $0.base == me.base && $0.sid != me.sid }.map(\.sid) : []
        req.setValue("beetle_sid=\(me.sid)" + (also.isEmpty ? "" : "; beetle_also=" + also.prefix(9).joined(separator: ".")), forHTTPHeaderField: "Cookie")
        // (The list of the accounts here is asked for as the device: an id may have changed, and that is where it is said.)
        if !me.accountId.isEmpty, req.url?.path != "/api/device/accounts" { req.setValue(me.accountId, forHTTPHeaderField: "Beetle-Account") }
    }

    /// Requests about this device rather than one account.
    static func forDevice(_ path: String) -> Bool { ["/api/device/", "/api/auth/", "/api/feed", "/api/phone/devices"].contains { path.hasPrefix($0) } }

    @discardableResult
    func request(_ method: String, _ path: String, _ body: JSON? = nil, slow: Bool = false) async throws -> JSON {
        var req = URLRequest(url: url(path))
        req.httpMethod = method
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            req.httpBody = body.data
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        } else if method != "GET" && method != "DELETE" {
            req.httpBody = Data("{}".utf8)
            req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        }
        dress(&req)
        guard method != "GET", let told = Api.ended else { return try await run(req, on: slow ? patient : http) }
        let from = Date()
        func end(_ status: Int, _ code: String?) { told(owner, method, path, body, status, code, Int(Date().timeIntervalSince(from) * 1000)) }
        do { let j = try await run(req, on: slow ? patient : http); end(200, nil); return j } catch let e as ApiError { end(e.status, e.code); throw e }
    }
    /// A request that changes something has ended: as whom, what it was, and how it went (0: there was no answer). App/Counted.swift.
    nonisolated(unsafe) static var ended: (@Sendable (Owner?, String, String, JSON?, Int, String?, Int) -> Void)?

    @discardableResult func get(_ path: String) async throws -> JSON { try await request("GET", path) }
    @discardableResult func post(_ path: String, _ body: JSON? = nil) async throws -> JSON { try await request("POST", path, body) }
    @discardableResult func patch(_ path: String, _ body: JSON) async throws -> JSON { try await request("PATCH", path, body) }
    @discardableResult func put(_ path: String, _ body: JSON) async throws -> JSON { try await request("PUT", path, body) }
    @discardableResult func delete(_ path: String) async throws -> JSON { try await request("DELETE", path) }

    /// Sends a file as the body itself, as Beetle's upload routes take it. `sent`: told, as the
    /// request goes, how many of the body's bytes have left and of how many (-1 when that is not
    /// known), by the request's own count. Stopped (its task cancelled), it throws `CancellationError`.
    @discardableResult
    func upload(_ path: String, mime: String, name: String, file: URL, method: String = "POST", sent: (@Sendable (Int64, Int64) -> Void)? = nil) async throws -> JSON {
        var req = uploadRequest(path, mime: mime, name: name, method: method)
        dress(&req)
        let watch = sent.map(UploadWatch.init)
        do {
            #if DEBUG
            // `-beetle_slow_upload 150000`: the body goes at that many bytes a second, to see an upload under way.
            let rate = UserDefaults.standard.integer(forKey: "beetle_slow_upload")
            if rate > 0, let size = try? file.resourceValues(forKeys: [.fileSizeKey]).fileSize, let body = SlowBody.stream(file, rate: rate) {
                req.httpBodyStream = body
                req.setValue(String(size), forHTTPHeaderField: "Content-Length")
                let (data, res) = try await http.data(for: req, delegate: watch)
                return try read(data, res, req)
            }
            #endif
            let (data, res) = try await transfers.upload(for: req, fromFile: file, delegate: watch)
            return try read(data, res, req)
        } catch let e as ApiError { throw e } catch {
            if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw ApiError.unreachable
        }
    }

    @discardableResult
    func upload(_ path: String, mime: String, name: String, data body: Data, method: String = "POST") async throws -> JSON {
        var req = uploadRequest(path, mime: mime, name: name, method: method)
        dress(&req)
        do {
            let (data, res) = try await http.upload(for: req, from: body)
            return try read(data, res, req)
        } catch let e as ApiError { throw e } catch { if error is CancellationError { throw error }; throw ApiError.unreachable }
    }

    func uploadRequest(_ path: String, mime: String, name: String, method: String) -> URLRequest {
        var req = URLRequest(url: url(path))
        req.httpMethod = method
        req.timeoutInterval = path.contains("voice=1") ? 360 : 120
        req.setValue(mime, forHTTPHeaderField: "Content-Type")
        req.setValue(name.enc, forHTTPHeaderField: "X-Name")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        return req
    }

    /// Bytes from Beetle (a picture, a file), with the sign-in when the address is Beetle's.
    func data(_ path: String) async throws -> (Data, URLResponse) {
        var req = URLRequest(url: url(path))
        dress(&req)
        return try await http.data(for: req)
    }

    private func run(_ req: URLRequest, on session: URLSession) async throws -> JSON {
        do {
            let (data, res) = try await session.data(for: req)
            return try read(data, res, req)
        } catch let e as ApiError {
            throw e
        } catch {
            if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }
            throw ApiError.unreachable
        }
    }

    /// The sign-in ended, as far as this request shows: one made with an earlier session of the same
    /// account (they signed in again meanwhile) says nothing about the one held now.
    private func refused(_ req: URLRequest, _ code: String = "") {
        guard let owner, sent(req) else { return }
        NotificationCenter.default.post(name: Api.signedOut, object: Ended(owner, code))
    }

    /// Whether a request carried the sign-in held now.
    private func sent(_ req: URLRequest) -> Bool {
        guard let sid = signIn?.sid, let c = req.value(forHTTPHeaderField: "Cookie") else { return false }
        return c == "beetle_sid=\(sid)" || c.hasPrefix("beetle_sid=\(sid);")
    }

    /// Ends an earlier session of this device at Beetle, once another has taken its place.
    func leave(_ old: SignIn) async {
        guard let url = URL(string: old.base + "/api/auth/logout") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.httpBody = Data("{}".utf8)
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        req.setValue(agent, forHTTPHeaderField: "User-Agent")
        req.setValue("beetle_sid=\(old.sid)", forHTTPHeaderField: "Cookie")
        _ = try? await http.data(for: req)
    }

    func read(_ data: Data, _ res: URLResponse, _ req: URLRequest) throws -> JSON {
        // Beetle was updated while this ran: whoever shows an update asks again (the Mac’s App/Updates).
        if let b = (res as? HTTPURLResponse)?.value(forHTTPHeaderField: "x-beetle-build"), !b.isEmpty { Api.heard(build: b) }
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        let json = JSON.parse(data)
        if (200..<300).contains(status) { return json ?? .null }
        let err = json?["error"] ?? .null
        if status == 401 { refused(req, err.s("code")) }
        throw ApiError(status: status, code: err.so("code") ?? "http_\(status)", message: err.so("message") ?? "Beetle answered \(status).", hint: err.so("hint"), at: err["details"].so("at"), device: err["details"].so("device"), details: err["details"])
    }

    /// Which Beetle is answering, as every answer says it.
    static let rebuilt = Notification.Name("beetle.api.rebuilt")
    private static let buildLock = NSLock()
    private static var build = ""
    private static func heard(build b: String) {
        buildLock.lock()
        let was = build
        build = b
        buildLock.unlock()
        if !was.isEmpty && was != b { NotificationCenter.default.post(name: rebuilt, object: nil) }
    }

    /// A synthetic event each time a stream is (re)connected: whoever reads it reads the state again then.
    static let open: JSON = ["type": "_open"]

    /// A Beetle event stream (`data: <json>` lines), followed for as long as it is read. It opens again
    /// by itself after a drop, waiting a little longer each time, and says so with `Api.open`.
    func stream(_ path: String) -> AsyncStream<JSON> {
        AsyncStream { continuation in
            let task = Task {
                var attempt = 0
                while !Task.isCancelled {
                    var req = URLRequest(url: self.url(path))
                    req.setValue("text/event-stream", forHTTPHeaderField: "Accept")
                    self.dress(&req)
                    do {
                        let (bytes, res) = try await self.streaming.bytes(for: req)
                        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
                        if status == 401 { self.refused(req); if self.signIn == nil || self.sent(req) { break }; throw URLError(.userAuthenticationRequired) }
                        guard (200..<300).contains(status) else { throw URLError(.badServerResponse) }
                        attempt = 0
                        continuation.yield(Api.open)
                        var line = [UInt8]()
                        var data = [UInt8]()
                        for try await byte in bytes {
                            if byte != 10 { line.append(byte); continue }
                            if line.last == 13 { line.removeLast() }
                            if line.isEmpty {
                                if !data.isEmpty, let ev = JSON.parse(Data(data)), ev.isObject { continuation.yield(ev) }
                                data.removeAll(keepingCapacity: true)
                            } else if line.starts(with: [100, 97, 116, 97, 58]) {       // "data:"
                                var rest = line.dropFirst(5)
                                while rest.first == 32 { rest = rest.dropFirst() }
                                data.append(contentsOf: rest)
                            }
                            line.removeAll(keepingCapacity: true)
                        }
                    } catch {
                        // dropped: open it again below
                    }
                    if Task.isCancelled { break }
                    continuation.yield(["type": "_disconnected"])
                    let wait = min(30.0, pow(2.0, Double(min(attempt, 5))))
                    attempt += 1
                    try? await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// Waits and tries again, for reads that may fail while the device wakes up.
    static func retrying<T>(_ times: Int = 3, _ block: () async throws -> T) async throws -> T {
        var last: Error = ApiError.unreachable
        for i in 0..<times {
            do { return try await block() } catch let e as ApiError {
                if !e.offline && e.status != 503 { throw e }
                last = e
                try? await Task.sleep(nanoseconds: UInt64(800_000_000 * (i + 1)))
            }
        }
        throw last
    }
}

/// Hears, from one upload's own request, how much of its body has gone.
private final class UploadWatch: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    let told: @Sendable (Int64, Int64) -> Void
    init(_ told: @escaping @Sendable (Int64, Int64) -> Void) { self.told = told }

    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64, totalBytesExpectedToSend: Int64) {
        told(totalBytesSent, totalBytesExpectedToSend)
    }
}

#if DEBUG
/// A file as a body that lets through only so many bytes a second (development only: a local
/// Beetle takes any file at once, and an upload under way is then never seen).
private enum SlowBody {
    static func stream(_ file: URL, rate: Int) -> InputStream? {
        var input: InputStream?
        var output: OutputStream?
        Stream.getBoundStreams(withBufferSize: 16_384, inputStream: &input, outputStream: &output)
        guard let input, let output, let handle = try? FileHandle(forReadingFrom: file) else { return nil }
        let piece = max(512, rate / 10)
        Thread.detachNewThread {
            output.open()
            defer { output.close(); try? handle.close() }
            while let data = try? handle.read(upToCount: piece), !data.isEmpty {
                var gone = 0
                while gone < data.count {
                    let n = data.withUnsafeBytes { output.write($0.baseAddress!.advanced(by: gone).assumingMemoryBound(to: UInt8.self), maxLength: data.count - gone) }
                    if n < 0 { return }                 // the request was stopped
                    if n == 0 { Thread.sleep(forTimeInterval: 0.02) }
                    gone += n
                }
                Thread.sleep(forTimeInterval: 0.1)
            }
        }
        return input
    }
}
#endif
