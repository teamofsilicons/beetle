import Foundation

/// What Beetle said went wrong: `{ error: { code, message, hint } }`, or a network failure (status 0).
struct ApiError: Error, Sendable {
    var status: Int
    var code: String
    var message: String
    var hint: String?
    /// Which part of what was sent is meant, when Beetle says ("intuit.dna").
    var at: String?
    /// The device a call is on now, when it is not this one.
    var device: String?

    var offline: Bool { status == 0 }
    /// The words to show: the message, then what to do about it.
    var saying: String { [message, hint].compactMap { $0 }.joined(separator: " ") }

    static let unreachable = ApiError(status: 0, code: "offline", message: "Can’t reach Beetle right now.", hint: "Check your connection.")
}

extension Error {
    /// What to tell the carbon about any failure.
    var saying: String { (self as? ApiError)?.saying ?? "Something went wrong. Try again." }
}

/// Beetle's API, as this Mac's sign-in. Every request carries the session as Beetle's own cookie,
/// and only to Beetle: never to another host (a picture's link, say).
final class Api: @unchecked Sendable {
    static let shared = Api()
    /// Beetle answered 401: the sign-in ended (signed out elsewhere, or by Silicon Accounts).
    static let signedOut = Notification.Name("beetle.api.signedOut")

    let store: SessionStore
    private let agent: String
    let http: URLSession
    private let streaming: URLSession
    private let patient: URLSession
    private let transfers: URLSession

    init(store: SessionStore = .shared) {
        self.store = store
        agent = "BeetleMac/\(Config.version) (macOS \(Device.os); \(Device.model))"
        func session(_ timeout: TimeInterval, _ resource: TimeInterval) -> URLSession {
            let c = URLSessionConfiguration.ephemeral
            c.httpShouldSetCookies = false
            c.httpCookieAcceptPolicy = .never
            c.timeoutIntervalForRequest = timeout
            c.timeoutIntervalForResource = resource
            c.waitsForConnectivity = false
            return URLSession(configuration: c)
        }
        http = session(45, 300)
        transfers = session(360, 3600)
        // Beetle sends a keep-alive every 25 s, so 75 s of silence means the line is gone.
        streaming = session(75, 60 * 60 * 24)
        // For the few answers that take minutes (deploying a silicon installs its apps before it answers).
        patient = session(15 * 60, 20 * 60)
    }

    /// The Beetle the sign-in came from; before signing in, the one this build was made for.
    var base: String { store.current?.base ?? Endpoints.backend }

    func url(_ path: String) -> URL {
        URL(string: path.hasPrefix("http") ? path : base + path) ?? URL(string: base)!
    }

    /// The app's name and, for Beetle only, the sign-in.
    func dress(_ req: inout URLRequest) {
        req.setValue(agent, forHTTPHeaderField: "User-Agent")
        if let sid = store.current?.sid, let host = req.url?.host, host == URL(string: base)?.host {
            req.setValue("beetle_sid=\(sid)", forHTTPHeaderField: "Cookie")
        }
    }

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
        return try await run(req, on: slow ? patient : http)
    }

    @discardableResult func get(_ path: String) async throws -> JSON { try await request("GET", path) }
    /// The last thing said as Beetle quits: waited for here, a second at most.
    func goodbye(_ path: String, _ body: JSON) {
        var req = URLRequest(url: url(path))
        req.httpMethod = "POST"
        req.httpBody = body.data
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        dress(&req)
        let said = DispatchSemaphore(value: 0)
        http.dataTask(with: req) { _, _, _ in said.signal() }.resume()
        _ = said.wait(timeout: .now() + 1)
    }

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

    private func uploadRequest(_ path: String, mime: String, name: String, method: String) -> URLRequest {
        var req = URLRequest(url: url(path))
        req.httpMethod = method
        req.timeoutInterval = path.contains("voice=1") ? 360 : 120
        req.setValue(mime, forHTTPHeaderField: "Content-Type")
        req.setValue(name.enc, forHTTPHeaderField: "X-Name")
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        return req
    }

    /// Bytes as they are, for a part of a file on its way (Computer/ThisMac.swift).
    func raw(_ method: String, _ path: String, _ body: Data) async throws -> JSON {
        var req = uploadRequest(path, mime: "application/octet-stream", name: "part", method: method)
        dress(&req)
        do {
            let (data, res) = try await transfers.upload(for: req, from: body)
            return try read(data, res, req)
        } catch let e as ApiError { throw e } catch { if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }; throw ApiError.unreachable }
    }

    /// The rest of a file into an open one, from byte `have` on. Answers how much of it is there now.
    func download(_ path: String, into file: FileHandle, have: Int, came: @Sendable (Int) -> Void) async throws -> Int {
        var req = URLRequest(url: url(path))
        dress(&req)
        var at = have
        do {
            let (bytes, res) = try await transfers.bytes(for: req)
            let status = (res as? HTTPURLResponse)?.statusCode ?? 0
            guard (200..<300).contains(status) else { throw ApiError(status: status, code: "file", message: "The file could not be read from Beetle.") }
            var part = Data()
            part.reserveCapacity(1 << 18)
            for try await b in bytes {
                part.append(b)
                if part.count == 1 << 18 { try file.write(contentsOf: part); at += part.count; part.removeAll(keepingCapacity: true); came(at) }
            }
            try file.write(contentsOf: part)
            at += part.count
            came(at)
            return at
        } catch let e as ApiError { throw e } catch { if error is CancellationError || (error as? URLError)?.code == .cancelled { throw CancellationError() }; throw ApiError.unreachable }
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
    /// carbon (they signed in again meanwhile) says nothing about the one held now.
    private func refused(_ req: URLRequest) {
        if let sid = store.current?.sid, req.value(forHTTPHeaderField: "Cookie") != "beetle_sid=\(sid)" { return }
        NotificationCenter.default.post(name: Api.signedOut, object: nil)
    }

    /// Whether a request carried the sign-in held now.
    private func sent(_ req: URLRequest) -> Bool { store.current.map { req.value(forHTTPHeaderField: "Cookie") == "beetle_sid=\($0.sid)" } ?? false }

    /// Ends an earlier session of this Mac at Beetle, once another has taken its place.
    func leave(_ old: SignIn) async {
        guard let url = URL(string: old.base + "/api/auth/logout") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.httpBody = Data("{}".utf8)
        req.setValue("application/json; charset=utf-8", forHTTPHeaderField: "Content-Type")
        req.setValue("beetle_sid=\(old.sid)", forHTTPHeaderField: "Cookie")
        _ = try? await http.data(for: req)
    }

    private func read(_ data: Data, _ res: URLResponse, _ req: URLRequest) throws -> JSON {
        let status = (res as? HTTPURLResponse)?.statusCode ?? 0
        let json = JSON.parse(data)
        // Beetle was updated while this ran: whoever shows an update asks again (App/Updates).
        if let b = (res as? HTTPURLResponse)?.value(forHTTPHeaderField: "x-beetle-build"), !b.isEmpty { Api.heard(build: b) }
        if (200..<300).contains(status) { return json ?? .null }
        if status == 401 { refused(req) }
        let err = json?["error"] ?? .null
        throw ApiError(status: status, code: err.so("code") ?? "http_\(status)", message: err.so("message") ?? "Beetle answered \(status).", hint: err.so("hint"), at: err["details"].so("at"), device: err["details"].so("device"))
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
                        if status == 401 { self.refused(req); if self.store.current == nil || self.sent(req) { break }; throw URLError(.userAuthenticationRequired) }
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

    /// Waits and tries again, for reads that may fail while the Mac wakes up.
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
