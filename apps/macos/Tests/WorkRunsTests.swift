import XCTest
#if os(iOS)
@testable import Beetle
#endif

/// Turns that only worked are one line: the same rule, with the same cases, as the web's (test/timeline.test.js).
final class WorkRunsTests: XCTestCase {
    private func entry(_ id: String, _ more: String) -> Entry { Entry(JSON.parse(#"{"id":"\#(id)","role":"silicon"\#(more)}"#)!) }
    private func worked(_ id: String, _ more: String = "", ms: Int? = 20000, steps: Int = 1) -> Entry {
        entry(id, #","text":"","steps":[\#((0..<steps).map { #"{"id":"s\#($0)","kind":"tool","label":"Ran tests"}"# }.joined(separator: ","))]\#(ms.map { ",\"ms\":\($0)" } ?? "")\#(more)"#)
    }
    private func runs(_ list: Entry...) -> [String] {
        list.reduce(into: [[Entry]]()) { out, e in
            if let last = out.last?.last, WorkRuns.together(last, e) { out[out.count - 1].append(e) } else { out.append([e]) }
        }.map { $0.map(\.id).joined(separator: "+") }
    }

    func testTurnsThatOnlyWorkedAreOneLine() {
        XCTAssertEqual(runs(worked("a"), worked("b"), worked("c")), ["a+b+c"])
        XCTAssertEqual(runs(worked("a")), ["a"])
    }

    func testWhatIsSaidBetweenKeepsThemApart() {
        let user = Entry(JSON.parse(#"{"id":"u","role":"user","text":"Hi"}"#)!)
        XCTAssertEqual(runs(worked("a"), worked("b"), user, worked("c"), worked("d")), ["a+b", "u", "c+d"])
        XCTAssertEqual(runs(worked("a"), entry("s", #","text":"Done.""#), worked("b")), ["a", "s", "b"])
        XCTAssertEqual(runs(worked("a"), worked("f", #","attachments":[{"id":"x","kind":"file","name":"plan.pdf","url":"/f/x"}]"#), worked("b")), ["a", "f", "b"])
        XCTAssertEqual(runs(worked("a"), Entry(JSON.parse(#"{"id":"k","role":"call"}"#)!), worked("b")), ["a", "k", "b"])
        XCTAssertEqual(runs(worked("a"), Entry(JSON.parse(#"{"id":"n","role":"divider"}"#)!), worked("b")), ["a", "n", "b"])
    }

    func testATurnThatFailedOrWasStoppedIsSeenOnItsOwn() {
        XCTAssertEqual(runs(worked("a"), worked("x", #","error":"No room left""#), worked("b"), worked("c")), ["a", "x", "b+c"])
        XCTAssertEqual(runs(worked("a"), worked("x", #","stopReason":"cancelled""#), worked("b")), ["a", "x", "b"])
        XCTAssertEqual(runs(worked("a", #","stopReason":"end_turn""#), worked("b")), ["a+b"])
    }

    func testInAGroupOnlyTurnsOfTheSameSiliconGoTogether() {
        let nova = #","from":{"id":"si:nova","name":"Nova"}"#, sol = #","from":{"id":"si:sol","name":"Sol"}"#
        XCTAssertEqual(runs(worked("a", nova), worked("b", nova), worked("c", sol), worked("d", nova)), ["a+b", "c", "d"])
    }

    func testTheLineSaysTheTimeAndTheStepsOfAllOfThem() {
        func words(_ ms: Int?...) -> String { WorkRuns.words(ms.map { worked("t", ms: $0) }) }
        XCTAssertEqual(WorkRuns.words([worked("a", ms: 16000, steps: 2)]), "Worked 16s · 2 steps")
        XCTAssertEqual(words(400), "Worked 1s · 1 step")
        XCTAssertEqual(words(200000, 160000), "Worked 6 min · 2 steps")
        XCTAssertEqual(words(59400), "Worked 59s · 1 step")
        XCTAssertEqual(words(59600), "Worked 1 min · 1 step")
        XCTAssertEqual(words(90000), "Worked 2 min · 1 step")
        XCTAssertEqual(words(3599000), "Worked 1 h · 1 step")
        XCTAssertEqual(words(3600000, 300000), "Worked 1 h 5 min · 2 steps")
        XCTAssertEqual(words(nil, nil), "Worked · 2 steps")
        XCTAssertEqual(words(nil, 30000), "Worked 30s · 2 steps")
    }
}
