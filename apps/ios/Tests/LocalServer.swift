import Foundation
import Network
@testable import Beetle

/// A small server of this machine for a test: it keeps what it was asked and answers what the test says, or never.
@MainActor
final class LocalServer {
    struct Asked { var method: String; var path: String; var body: JSON; var account = ""; var sid = "" }

    private(set) var asked: [Asked] = []
    /// The answer to a request (status, JSON); nil leaves it waiting for one.
    var answer: (Asked) -> (Int, String)? = { _ in (404, "{}") }
    private(set) var port = 0
    private let listener: NWListener
    private var lines: [NWConnection] = []

    init() async throws {
        let p = NWParameters.tcp
        p.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: .any)
        listener = try NWListener(using: p)
        listener.newConnectionHandler = { [weak self] line in Task { @MainActor in self?.take(line) } }
        listener.start(queue: .main)
        for _ in 0..<100 where (listener.port?.rawValue ?? 0) == 0 { try await Task.sleep(for: .milliseconds(20)) }
        port = Int(listener.port?.rawValue ?? 0)
        guard port > 0 else { throw URLError(.cannotConnectToHost) }
    }

    var url: String { "http://127.0.0.1:\(port)" }

    func close() {
        listener.cancel()
        lines.forEach { $0.cancel() }
        lines = []
    }

    private func take(_ line: NWConnection) {
        lines.append(line)
        line.start(queue: .main)
        read(line, Data())
    }

    private func read(_ line: NWConnection, _ before: Data) {
        line.receive(minimumIncompleteLength: 1, maximumLength: 1 << 20) { [weak self] data, _, over, error in
            Task { @MainActor in
                guard let self, error == nil else { return }
                var got = before + (data ?? Data())
                while let (a, rest) = Self.request(got) { got = rest; self.asked.append(a); self.say(line, self.answer(a)) }
                if !over { self.read(line, got) }
            }
        }
    }

    private func say(_ line: NWConnection, _ answer: (Int, String)?) {
        guard let (status, body) = answer else { return }
        line.send(content: Data("HTTP/1.1 \(status) X\r\nContent-Type: application/json\r\nContent-Length: \(body.utf8.count)\r\n\r\n\(body)".utf8), completion: .contentProcessed { _ in })
    }

    /// The first whole request in `d`, and what comes after it.
    private static func request(_ d: Data) -> (Asked, Data)? {
        guard let end = d.range(of: Data("\r\n\r\n".utf8)) else { return nil }
        let head = String(decoding: d[d.startIndex..<end.lowerBound], as: UTF8.self).components(separatedBy: "\r\n")
        let long = head.first { $0.lowercased().hasPrefix("content-length:") }.flatMap { Int($0.dropFirst(15).trimmingCharacters(in: .whitespaces)) } ?? 0
        guard d.distance(from: end.upperBound, to: d.endIndex) >= long else { return nil }
        let to = d.index(end.upperBound, offsetBy: long), first = (head.first ?? "").split(separator: " ").map(String.init)
        guard first.count > 1 else { return nil }
        func said(_ name: String) -> String { head.first { $0.lowercased().hasPrefix(name + ":") }.map { String($0.dropFirst(name.count + 1)).trimmingCharacters(in: .whitespaces) } ?? "" }
        let sid = said("cookie").components(separatedBy: "; ").first { $0.hasPrefix("beetle_sid=") }.map { String($0.dropFirst(11)) } ?? ""
        return (Asked(method: first[0], path: first[1], body: JSON.parse(String(decoding: d[end.upperBound..<to], as: UTF8.self)) ?? .null, account: said("beetle-account"), sid: sid), Data(d[to...]))
    }
}
