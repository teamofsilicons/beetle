import XCTest
import Observation
@testable import Beetle

/// Who is at work, for everyone (section 20): what the feed says of it, and what is drawn from that.
@MainActor
final class AtWorkTests: XCTestCase {
    private func j(_ s: String) -> JSON { JSON.parse(s) ?? .null }

    func testTheWholeSetAndEachChange() {
        let w = AtWork()
        w.whole(j(#"{ "scout": { "say": "Reading a file", "since": "2026-12-25T03:00:00Z" }, "mira": { "say": "Thinking" } }"#))
        XCTAssertEqual(w.doing("scout", "running")?.say, "Reading a file")
        XCTAssertEqual(w.doing("scout", "running")?.since, "2026-12-25T03:00:00Z")
        XCTAssertEqual(w.doing("mira", "running")?.say, "Thinking")
        XCTAssertNil(w.doing("nobody", "running"))
        XCTAssertNil(w.doing(nil, "running"), "a person")
        w.heard("scout", j(#"{ "say": "Using git" }"#))
        XCTAssertEqual(w.doing("scout", "running")?.say, "Using git")
        w.heard("mira", .null)
        XCTAssertNil(w.doing("mira", "running"), "it rests")
        // A new stream: who isn't in the set has stopped meanwhile.
        w.whole(j(#"{ "mira": { "say": "Writing" } }"#))
        XCTAssertNil(w.doing("scout", "running"))
        XCTAssertEqual(w.doing("mira", "running")?.say, "Writing")
        w.forget()
        XCTAssertNil(w.doing("mira", "running"))
    }

    func testItCountsOnlyWhileItRuns() {
        let w = AtWork()
        w.heard("scout", status: j(#"{ "state": "running", "doing": { "say": "Browsing the web" }, "activityUrl": "https://stream.example/a/1" }"#))
        XCTAssertNotNil(w.doing("scout", "running"))
        for state in ["paused", "starting", "stopped", "crashed", nil] { XCTAssertNil(w.doing("scout", state)) }
        w.heard("scout", status: j(#"{ "state": "running", "doing": null }"#))
        XCTAssertNil(w.doing("scout", "running"))
    }

    func testAnOlderBeetleSaysNothingOfIt() {
        let w = AtWork()
        w.heard("scout", status: j(#"{ "state": "running", "since": null }"#))
        XCTAssertNil(w.doing("scout", "running"))
        w.whole(.null)
        w.heard("scout", j(#"{ "say": "Thinking" }"#))
        w.heard("scout", status: j(#"{ "state": "running" }"#))
        XCTAssertNotNil(w.doing("scout", "running"), "a status without the word says nothing about it")
        // Whatever else may come: never a crash, never an empty line, never a long one.
        XCTAssertNil(Doing(j(#"{ "say": "  " }"#)))
        XCTAssertNil(Doing(j(#""Thinking""#)))
        XCTAssertEqual(Doing(j("{ \"say\": \"\(String(repeating: "a", count: 90))\" }"))?.say.count, 40)
    }

    func testOnlyItsOwnDotIsDrawnAgain() {
        let w = AtWork()
        var scout = 0, mira = 0
        withObservationTracking { _ = w.doing("scout", "running") } onChange: { scout += 1 }
        withObservationTracking { _ = w.doing("mira", "running") } onChange: { mira += 1 }
        w.heard("scout", j(#"{ "say": "Thinking" }"#))
        XCTAssertEqual(scout, 1)
        XCTAssertEqual(mira, 0)
        withObservationTracking { _ = w.doing("scout", "running") } onChange: { scout += 1 }
        w.whole(j(#"{ "scout": { "say": "Thinking" } }"#))
        XCTAssertEqual(scout, 1, "the same again is no change")
    }

    func testTheLightNeverGoesOut() {
        let all = stride(from: 0.0, to: 4, by: 0.05).map(WorkingDot.light)
        XCTAssertLessThanOrEqual(all.max() ?? 2, 1)
        XCTAssertGreaterThan(all.min() ?? 0, 0.4)
    }
}
