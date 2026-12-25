import XCTest
@testable import Beetle

/// The moment one room is let go of for the next: what is pressed then counts, and a start that was overtaken opens
/// nothing. The rooms here never answer: a start stays on its way until it is ended.
@MainActor
final class CallMediaTests: XCTestCase {
    private var server: LocalServer!
    private var media: CallMedia { Beetle.calls.media }
    private var grant: MediaGrant { MediaGrant(.of(["url": "ws://127.0.0.1:\(server.port)", "token": "none", "preroll_to": "ring-media"])) }

    override func setUp() async throws {
        server = try await LocalServer()
        server.answer = { _ in nil }
    }

    override func tearDown() async throws {
        media.onState = nil
        await media.disconnect()
        server.close()
    }

    private func start(muted: Bool = false, held: Bool = false) -> Task<Void, Error> {
        let grant = grant, media = media
        return Task { try await media.connect(grant, muted: muted, held: held) }
    }

    private func until(_ state: CallMedia.State, file: StaticString = #filePath, line: UInt = #line) async throws {
        for _ in 0..<2_000_000 where media.state != state { await Task.yield() }
        XCTAssertEqual(media.state, state, file: file, line: line)
    }

    /// A first room on its way, and a second start that waits for that one to close.
    private func between(muted: Bool = false, held: Bool = false) async throws -> Task<Void, Error> {
        _ = start()
        try await until(.connecting)
        let second = start(muted: muted, held: held)
        try await until(.idle)
        return second
    }

    private func overtaken(_ t: Task<Void, Error>, file: StaticString = #filePath, line: UInt = #line) async {
        do { try await t.value; XCTFail("it is on", file: file, line: line) } catch { XCTAssertTrue(error is CancellationError, "\(error)", file: file, line: line) }
    }

    func testHungUpBetweenTwoRoomsOpensNeither() async throws {
        let second = try await between()
        var after: [CallMedia.State] = []
        media.onState = { after.append($0) }
        await media.disconnect()
        await overtaken(second)
        XCTAssertEqual(after, [], "nothing began again")
        XCTAssertEqual(media.state, .idle)
    }

    func testAnotherCallBetweenTwoRoomsIsTheOneThatStays() async throws {
        let second = try await between()
        let third = start(muted: true)
        // The second may just have begun its room: then it ends only as that gives up, and by then so has the third here.
        for _ in 0..<2_000_000 where !(media.muted && media.state == .connecting) { await Task.yield() }
        XCTAssertEqual(media.state, .connecting)
        XCTAssertTrue(media.muted, "as that one was started")
        guard case .failure = await second.result else { return XCTFail("the second is on") }
        XCTAssertNotEqual(media.state, .idle, "the end of the second took nothing from it")
        XCTAssertTrue(media.muted)
        third.cancel()
    }

    func testAMutePressedBetweenTwoRoomsStands() async throws {
        _ = try await between()
        await media.setMuted(true)
        try await until(.connecting)
        XCTAssertTrue(media.muted)
    }

    func testAYesToTheNoticeBetweenTwoRoomsStands() async throws {
        _ = try await between(held: true)
        XCTAssertTrue(media.micHeld, "held from the start")
        media.releaseMicrophone()
        try await until(.connecting)
        XCTAssertFalse(media.micHeld)
    }
}
