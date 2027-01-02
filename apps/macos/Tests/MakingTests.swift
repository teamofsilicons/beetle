import XCTest

/// A Beetle whose work goes on whoever waits for it, on a clock of its own. Its line can be cut, and it can take as
/// long as a sleeping Home does.
@MainActor
private final class SlowBeetle {
    var clock = 0.0
    var makes = 60.0, deploys = 90.0
    /// A Beetle from before asking twice joined what runs: it says "busy", or that the name is taken.
    var older = false
    /// From when to when nothing gets through, and how long a proxy on the way waits for an answer.
    var gone: ClosedRange<Double>?
    var proxy = Double.infinity
    private(set) var made = 0, deployed = 0
    private(set) var heard: [String] = []
    private var making: Double?, deploying: Double?           // when each is done

    /// As the app's own sessions wait: 45 seconds, or 15 minutes for a slow one.
    func ask(_ method: String, _ path: String, _ body: JSON?, _ slow: Bool) async throws -> JSON {
        heard.append("\(method) \(path)")
        func answer(at done: Double) throws {
            let limit = clock + min(slow ? 900 : 45, proxy)
            if let gone, gone.lowerBound <= done, clock <= gone.upperBound { clock = max(clock, gone.lowerBound); throw ApiError.unreachable }
            if done > limit {
                clock = limit
                throw proxy < 45 || slow && proxy < 900 ? ApiError(status: 504, code: "http_504", message: "Beetle answered 504.") : .unreachable
            }
            clock = max(clock, done)
        }
        let busy = ApiError(status: 409, code: "busy", message: "It is already being deployed.")
        if method == "GET" {
            try answer(at: clock)
            guard let making, clock >= making else { throw ApiError(status: 404, code: "not_found", message: "No silicon.") }
            return silicon
        }
        if let gone, gone.contains(clock) { throw ApiError.unreachable }
        if path == "/api/silicons" {
            if older, let making { try answer(at: clock); throw clock < making ? busy : ApiError(status: 409, code: "exists", message: "si:scout already exists here.") }
            if making == nil { making = clock + makes; made += 1 }
            try answer(at: making!)
            return silicon
        }
        if older, let d = deploying, clock < d { try answer(at: clock); throw busy }
        if deploying == nil || clock >= deploying! { deploying = clock + deploys; deployed += 1 }
        try answer(at: deploying!)
        return .of(["ok": true, "silicon": silicon])
    }

    var silicon: JSON {
        let up = deploying.map { clock >= $0 } ?? false
        return .of(["handle": "scout", "role": "custodian", "stage": up ? "deployed" : "setup", "deployedAt": up ? "then" : nil])
    }

    func app(_ words: @escaping (String) -> Void = { _ in }) -> Making {
        Making(ask: { try await self.ask($0, $1, $2, $3) }, said: words, wait: { self.clock += $0 }, now: { self.clock })
    }
}

final class MakingTests: XCTestCase {
    private let form = JSON.of(["handle": "scout"])

    /// What people met: a Home that had been asleep took longer than the app waited for an ordinary answer.
    @MainActor func testAnAccountThatTakesLongerThanAnOrdinaryAnswerIsWaitedFor() async throws {
        let b = SlowBeetle()
        b.makes = 70
        let m = b.app()
        let s = try await m.account("scout", form)
        XCTAssertEqual(s.so("stage"), "setup")
        let r = try await m.deploy("scout", was: nil)
        XCTAssertTrue(r.b("ok"))
        XCTAssertEqual(b.heard, ["POST /api/silicons", "POST /api/silicons/scout/deploy"])
    }

    @MainActor func testALineThatDropsIsPickedUpAgain() async throws {
        for older in [false, true] {
            let b = SlowBeetle()
            b.older = older
            b.gone = 10...22
            var words: [String] = []
            let m = b.app { words.append($0) }
            _ = try await m.account("scout", form)
            XCTAssertEqual(words.first, Making.trying)
            XCTAssertEqual(words.last, "")
            b.gone = (b.clock + 6)...(b.clock + 25)
            let r = try await m.deploy("scout", was: nil)
            XCTAssertTrue(r.b("ok"))
            XCTAssertEqual(r["silicon"].so("stage"), "deployed")
            XCTAssertEqual([b.made, b.deployed], [1, 1], "older: \(older)")
        }
    }

    @MainActor func testAProxyThatStopsWaitingIsNoFailure() async throws {
        let b = SlowBeetle()
        b.proxy = 30
        b.older = true
        let m = b.app()
        _ = try await m.account("scout", form)
        _ = try await m.deploy("scout", was: nil)
        XCTAssertEqual([b.made, b.deployed], [1, 1])
    }

    @MainActor func testGivingUpSaysSoAndTryingAgainGoesOnFromThere() async throws {
        let b = SlowBeetle()
        b.older = true
        b.gone = 10...200
        var words: [String] = []
        let m = b.app { words.append($0) }
        do { _ = try await m.account("scout", form); XCTFail("It was never reached.") } catch {
            XCTAssertTrue(Making.unfinished(error))
            XCTAssertEqual(error.saying, "Can’t reach Beetle right now. Check your connection, then try again. It goes on from where it stopped.")
            XCTAssertLessThan(b.clock, 90)
            XCTAssertEqual(words.last, "")
        }
        b.clock = 300
        let s = try await m.account("scout", form)
        XCTAssertEqual(s.so("handle"), "scout")
        XCTAssertEqual(b.made, 1)
    }

    /// What Beetle refuses is said at once, and asked again only by who reads it.
    @MainActor func testARefusalIsNotAskedAgain() async throws {
        var asked = 0
        let m = Making(ask: { _, _, _, _ in asked += 1; throw ApiError(status: 502, code: "accounts_unreachable", message: "Silicon Accounts can’t be reached.") }, wait: { _ in })
        do { _ = try await m.account("scout", form); XCTFail("It was refused.") } catch { XCTAssertFalse(Making.unfinished(error)) }
        XCTAssertEqual(asked, 1)
    }

    /// One deployed before is done only once it was deployed again.
    @MainActor func testAnEarlierDeployIsNotTakenForThisOne() async throws {
        var clock = 0.0, asked = 0
        let m = Making(ask: { method, _, _, _ in
            if method == "GET" { return .of(["stage": "deployed", "deployedAt": clock < 20 ? "before" : "now"]) }
            asked += 1
            throw asked == 1 ? ApiError.unreachable : ApiError(status: 409, code: "busy", message: "It is already being deployed.")
        }, wait: { clock += $0 }, now: { clock })
        let r = try await m.deploy("scout", was: "before")
        XCTAssertEqual(r["silicon"].so("deployedAt"), "now")
        XCTAssertGreaterThanOrEqual(clock, 20)
    }
}
