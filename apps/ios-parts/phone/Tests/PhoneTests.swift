import XCTest
@testable import Beetle

final class PhoneTests: XCTestCase {
    private func rule(_ j: [String: JSON]) -> Rule { Rule(.object(j)) }
    private func at(_ s: String) -> Date { ISO8601DateFormatter().date(from: s)! }

    func testCapWords() {
        XCTAssertEqual(PhoneWords.capWords(["triggers", "location"]), "Location and Triggers")
        XCTAssertEqual(PhoneWords.capWords(["wifi", "triggers", "location", "location"]), "Location, Wi-Fi and Triggers")
        XCTAssertEqual(PhoneWords.capWords(["notify"]), "Notifications")
    }

    func testMay() {
        XCTAssertTrue(PhoneWords.may(mode: "all", mark: nil))
        XCTAssertFalse(PhoneWords.may(mode: "all", mark: "no"))
        XCTAssertTrue(PhoneWords.may(mode: "list", mark: "yes"))
        XCTAssertFalse(PhoneWords.may(mode: "list", mark: "ask"))
        XCTAssertFalse(PhoneWords.may(mode: "off", mark: "yes"))
    }

    func testStepsWalkOneAtATime() {
        var can = PhoneCan()
        XCTAssertEqual(PhoneWords.steps(for: ["notify", "wifi"], can), [.notifications, .location])
        can.notify = true; can.location = "foreground"
        XCTAssertEqual(PhoneWords.steps(for: ["notify", "wifi"], can), [.always])
        can.location = "always"
        XCTAssertEqual(PhoneWords.steps(for: ["wifi"], can), [.precise])
        XCTAssertEqual(PhoneWords.steps(for: ["location"], can), [])
        can.precise = true
        XCTAssertEqual(PhoneWords.steps(for: ["wifi", "bluetooth", "triggers"], can), [])
        XCTAssertTrue(can.wifi)
        can.locationOn = false
        XCTAssertEqual(PhoneWords.steps(for: ["location"], can), [.services])
        XCTAssertEqual(PhoneWords.lacking(["notify", "location", "bluetooth"], can), ["location"])
    }

    func testCanSurvivesItsJson() {
        var can = PhoneCan()
        can.notify = true; can.location = "always"; can.precise = true; can.locationAsked = true
        XCTAssertEqual(PhoneCan(can.json), can)
    }

    func testClockWords() {
        XCTAssertEqual(PhoneWords.spoken(5400), "1 h 30 min")
        XCTAssertEqual(PhoneWords.spoken(45), "45 s")
        XCTAssertEqual(PhoneWords.clock(ClockOffer(.of(["timer": 1500]))), "25 min timer")
        XCTAssertEqual(PhoneWords.days(ClockOffer(.of(["time": "06:30", "days": ["mon", "tue", "wed", "thu", "fri"]]))), "Weekdays")
        XCTAssertEqual(PhoneWords.days(ClockOffer(.of(["time": "06:30", "days": ["thu", "mon"]]))), "Mon Thu")
        XCTAssertNil(PhoneWords.days(ClockOffer(.of(["time": "06:30"]))))
        XCTAssertNil(PhoneWords.time("25:00"))
    }

    func testRuleWords() {
        XCTAssertEqual(PhoneWords.rule(rule(["when": .of(["kind": "place", "place": "office", "event": "exit"])])), "When you leave office")
        XCTAssertEqual(PhoneWords.rule(rule(["when": .of(["kind": "wifi", "network": "Home 5G"])])), "When the \(PhoneWords.device) joins Home 5G")
        XCTAssertEqual(PhoneWords.rule(rule(["when": .of(["kind": "bluetooth", "device": "Honda", "event": "disconnect"])])), "When the \(PhoneWords.device) disconnects from Honda")
    }

    func testRepeatingTimes() {
        // Monday 7 December 2026, 09:00 in Kolkata.
        let now = at("2026-12-07T03:30:00Z")
        let r = rule(["id": "r1", "when": .of(["kind": "time", "time": "08:30", "days": ["mon", "wed"], "tz": "Asia/Kolkata"])])
        let times = PhoneRules.times(r, after: now, count: 3)
        XCTAssertEqual(times, [at("2026-12-09T03:00:00Z"), at("2026-12-14T03:00:00Z"), at("2026-12-16T03:00:00Z")])
        // Later today still counts.
        let later = rule(["id": "r2", "when": .of(["kind": "time", "time": "18:00", "tz": "Asia/Kolkata"])])
        XCTAssertEqual(PhoneRules.times(later, after: now).first, at("2026-12-07T12:30:00Z"))
    }

    func testOneTimeAndPaused() {
        let now = at("2026-12-07T03:30:00Z")
        let soon = rule(["id": "a", "when": .of(["kind": "time", "at": "2026-12-07T04:00:00Z"])])
        XCTAssertEqual(PhoneRules.times(soon, after: now, count: 6), [at("2026-12-07T04:00:00Z")])
        let justMissed = rule(["id": "b", "when": .of(["kind": "time", "at": "2026-12-07T03:10:00Z"])])
        XCTAssertEqual(PhoneRules.times(justMissed, after: now).count, 1)
        let old = rule(["id": "c", "when": .of(["kind": "time", "at": "2026-12-07T01:00:00Z"])])
        XCTAssertTrue(PhoneRules.times(old, after: now).isEmpty)
        let fired = rule(["id": "d", "fired_at": "2026-12-07T03:00:00Z", "when": .of(["kind": "time", "at": "2026-12-07T04:00:00Z"])])
        XCTAssertTrue(PhoneRules.times(fired, after: now).isEmpty)
        let paused = rule(["id": "e", "paused": true, "when": .of(["kind": "time", "time": "08:30"])])
        XCTAssertTrue(PhoneRules.times(paused, after: now).isEmpty)
    }

    func testLinkRules() {
        let now = at("2026-12-07T03:30:00Z")
        let rules = [
            rule(["id": "car", "when": .of(["kind": "bluetooth", "device": "honda"])]),
            rule(["id": "left", "when": .of(["kind": "bluetooth", "device": "Honda", "event": "disconnect"])]),
            rule(["id": "just", "fired_at": "2026-12-07T03:29:00Z", "when": .of(["kind": "bluetooth", "device": "honda"])]),
            rule(["id": "home", "when": .of(["kind": "wifi", "network": "Home"])]),
            rule(["id": "off", "paused": true, "when": .of(["kind": "bluetooth", "device": "honda"])]),
        ]
        XCTAssertEqual(PhoneRules.linkFires(rules, kind: "bluetooth", name: "Honda HR-V", connected: true, now: now).map(\.id), ["car"])
        XCTAssertEqual(PhoneRules.linkFires(rules, kind: "bluetooth", name: "Honda HR-V", connected: false, now: now).map(\.id), ["left"])
        XCTAssertEqual(PhoneRules.linkFires(rules, kind: "wifi", name: "Home 5G", connected: true, now: now).map(\.id), ["home"])
        XCTAssertTrue(PhoneRules.linkFires(rules, kind: "wifi", name: "Cafe", connected: true, now: now).isEmpty)
    }

    func testChanges() {
        let c = PhoneRules.changes(before: ["Home"], now: ["Office"])
        XCTAssertEqual(c.map(\.name), ["Home", "Office"])
        XCTAssertEqual(c.map(\.connected), [false, true])
        XCTAssertTrue(PhoneRules.changes(before: ["A"], now: ["A"]).isEmpty)
    }

    func testAskCategoriesAreStable() {
        XCTAssertEqual(NotifyKit.askCategory(["Yes", "No"]), NotifyKit.askCategory(["Yes", "No"]))
        XCTAssertNotEqual(NotifyKit.askCategory(["Yes", "No"]), NotifyKit.askCategory(["No", "Yes"]))
        XCTAssertTrue(NotifyKit.askCategory(["Yes"]).hasPrefix(NotifyKit.Category.ask))
    }

    func testItemSurvivesItsNotification() {
        let item = InboxItem(.of(["seq": 7, "id": "in-1", "kind": "alarm", "handle": "scout", "title": "Stand-up", "alarm": JSON.of(["time": "09:15", "days": ["mon"]]), "options": ["A", "B"]]))
        let back = NotifyKit.item(.of(["item": NotifyKit.pack(item)]))
        XCTAssertEqual(back?.id, "in-1")
        XCTAssertEqual(back?.alarm?.time, "09:15")
        XCTAssertEqual(back?.options ?? [], ["A", "B"])
        XCTAssertEqual(back?.handle, "scout")
    }
}
