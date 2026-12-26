import XCTest
@testable import Beetle

/// What waits for a connection goes in the order it was written, chat by chat.
@MainActor
final class OutboxTests: XCTestCase {
    private var server: LocalServer!
    private let keys = ["c:first", "c:second"]

    override func setUp() async throws {
        server = try await LocalServer()
        UserDefaults.standard.set(server.url, forKey: "beetle-backend-url")
        Beetle.repo.adopt(SignIn(base: server.url, sid: "none", accountId: "c:outbox"))
    }

    override func tearDown() async throws {
        for k in Beetle.drafts.outboxKeys() { Beetle.drafts.saveOutbox(k, []) }
        server.close()
        UserDefaults.standard.removeObject(forKey: "beetle-backend-url")
    }

    private func waiting(_ key: String, _ texts: [String]) {
        Beetle.drafts.saveOutbox(key, texts.map { Outgoing(nonce: ChatModel.nonce(), text: $0, waiting: true) })
    }

    /// The messages the server was sent since the last time, as "chat: words".
    private var from = 0
    private func sent() -> [String] {
        defer { from = server.asked.count }
        return server.asked.dropFirst(from).filter { $0.method == "POST" && $0.path.contains("/chat?") }
            .map { a in "\(keys.first { a.path.contains(String($0.dropFirst(2))) } ?? a.path): \(a.body.s("text"))" }
    }

    func testAMessageNeverOvertakesTheOneBeforeIt() async throws {
        waiting(keys[0], ["one", "two", "three"])
        waiting(keys[1], ["a", "b"])
        var busy = true
        server.answer = { a in
            guard a.path.contains("/chat?") else { return (404, "{}") }
            return busy && a.body.s("text") == "one" ? (503, "{}") : (200, #"{"id":"m"}"#)
        }
        let waits = await Outbox.flush()
        XCTAssertTrue(waits)
        XCTAssertEqual(sent().sorted(), ["c:first: one", "c:second: a", "c:second: b"], "the rest of that chat waits with it, another chat does not")
        XCTAssertEqual(Beetle.drafts.outbox(keys[0]).map(\.text), ["one", "two", "three"])
        XCTAssertTrue(Beetle.drafts.outbox(keys[0]).allSatisfy { $0.waiting && !$0.failed })
        XCTAssertTrue(Beetle.drafts.outbox(keys[1]).isEmpty)

        busy = false
        let still = await Outbox.flush()
        XCTAssertFalse(still)
        XCTAssertEqual(sent(), ["c:first: one", "c:first: two", "c:first: three"])
        XCTAssertTrue(Beetle.drafts.outbox(keys[0]).isEmpty)
    }

    func testAMessageBeetleRefusesHoldsNothingUp() async throws {
        waiting(keys[0], ["one", "two"])
        server.answer = { a in a.body.s("text") == "one" ? (400, "{}") : a.path.contains("/chat?") ? (200, #"{"id":"m"}"#) : (404, "{}") }
        let waits = await Outbox.flush()
        XCTAssertFalse(waits)
        XCTAssertEqual(sent(), ["c:first: one", "c:first: two"])
        XCTAssertEqual(Beetle.drafts.outbox(keys[0]).map(\.failed), [true])
    }
}
