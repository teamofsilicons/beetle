import XCTest

/// What a silicon waits for on this Mac: worked out here, told once, and never when this Mac can't tell.
final class RulesTests: XCTestCase {
    private func rule(_ when: String, more: String = "") -> Rule { Rule(JSON.parse(#"{"id":"r_1","handle":"pebble","when":\#(when)\#(more)}"#)!) }
    private func facts(_ at: String, _ go: (inout DeviceFacts) -> Void = { _ in }) -> DeviceFacts { var f = DeviceFacts(); f.now = When.parse(at)!; go(&f); return f }

    func testItSaysOnlyWhatAMacCanTell() {
        XCTAssertEqual(Set(Conditions.kinds), ["time", "between", "app", "battery", "charging", "signal", "all", "any", "not"])
    }

    func testItFiresAsItBeginsToHoldAndOnce() {
        let r = rule(#"{"all":[{"kind":"battery","below":0.2},{"kind":"charging","on":false}]}"#)
        var held: [String: Bool] = [:]
        func see(_ b: Double, _ c: Bool) -> Int {
            let g = Conditions.news([r], facts("2026-12-25T10:00:00Z") { $0.battery = b; $0.charging = c }, held: held)
            held = g.held
            return g.fired.count
        }
        XCTAssertEqual(see(0.1, false), 0, "What holds as the rule arrives is not news")
        XCTAssertEqual(see(0.1, true), 0)
        XCTAssertEqual(see(0.1, false), 1)
        XCTAssertEqual(see(0.09, false), 0)
        XCTAssertEqual(see(0.5, false), 0)
        XCTAssertEqual(see(0.19, false), 1)
    }

    func testWhatItCannotTellNeverFires() {
        let r = rule(#"{"not":{"kind":"battery","below":0.2}}"#), app = rule(#"{"kind":"app","name":"Figma","installed":false}"#)
        for r in [r, app] {
            let g = Conditions.news([r], facts("2026-12-25T10:00:00Z"), held: [Conditions.key(r): false])
            XCTAssertTrue(g.fired.isEmpty, "A Mac without a battery, or apps no silicon may know")
            XCTAssertEqual(g.held[Conditions.key(r)], false, "What was known stands")
        }
        XCTAssertEqual(Conditions.news([app], facts("2026-12-25T10:00:00Z") { $0.apps["figma"] = false }, held: [Conditions.key(app): false]).fired.count, 1)
    }

    func testAPausedRuleAndOneThatFiredAMomentAgoAreQuiet() {
        let paused = rule(#"{"kind":"charging","on":true}"#, more: #","paused":true"#)
        XCTAssertTrue(Conditions.news([paused], facts("2026-12-25T10:00:00Z") { $0.charging = true }, held: [Conditions.key(paused): false]).fired.isEmpty)
        let r = rule(#"{"any":[{"kind":"charging","on":true}],"again":60}"#, more: #","fired_at":"2026-12-25T09:30:00Z""#)
        XCTAssertTrue(Conditions.news([r], facts("2026-12-25T10:00:00Z") { $0.charging = true }, held: [Conditions.key(r): false]).fired.isEmpty)
        XCTAssertEqual(Conditions.news([r], facts("2026-12-25T10:31:00Z") { $0.charging = true }, held: [Conditions.key(r): false]).fired.count, 1)
    }

    func testATimeIsTheSameMomentOnEveryDevice() {
        let r = rule(#"{"kind":"time","time":"18:00","tz":"Asia/Kolkata"}"#)
        XCTAssertTrue(Conditions.news([r], facts("2026-12-25T12:29:59Z"), held: [:]).fired.isEmpty)
        let g = Conditions.news([r], facts("2026-12-25T12:30:12Z"), held: [Conditions.key(r): false])
        XCTAssertEqual(g.fired.count, 1)
        XCTAssertEqual(Conditions.moment(r, When.parse("2026-12-25T12:30:12Z")!), When.parse("2026-12-25T12:30:00Z")!)
        XCTAssertEqual(Conditions.moment(r, When.parse("2026-12-25T12:45:00Z")!), When.parse("2026-12-25T12:30:00Z")!, "Opened a little late")
        XCTAssertNil(Conditions.moment(rule(#"{"kind":"charging","on":true}"#), Date()))
    }

    func testASignalIsReadAsItIs() {
        let dark = rule(#"{"kind":"signal","name":"dark","is":true}"#), loud = rule(#"{"kind":"signal","name":"volume","above":0.5}"#)
        let f = facts("2026-12-25T10:00:00Z") { $0.signals = ["dark": true, "volume": .number(0.4)] }
        XCTAssertEqual(Conditions.holds(dark.when, f), true)
        XCTAssertEqual(Conditions.holds(loud.when, f), false)
        XCTAssertNil(Conditions.holds(rule(#"{"kind":"signal","name":"steps","above":3}"#).when, f))
    }
}
