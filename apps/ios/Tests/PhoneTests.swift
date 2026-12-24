import XCTest
import CoreLocation
import MapKit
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

    func testWhatThePhoneIsAskedToTurnOnAddsUpAndIsKept() {
        let scout = Who(id: "si:scout", name: "Scout", kind: "silicon")
        let first = PhoneOwed(caps: ["wifi", "location"], silicon: nil)
        XCTAssertEqual(first.caps, ["location", "wifi"])
        let more = first.adding(["notify", "location"], silicon: scout)
        XCTAssertEqual(more.caps, ["notify", "location", "wifi"])
        XCTAssertEqual(more.silicon?.id, "si:scout")
        XCTAssertEqual(more.adding([], silicon: nil).silicon?.id, "si:scout")
        let back = JSON.parse(more.json.text).flatMap(PhoneOwed.init)
        XCTAssertEqual(back, more)
        XCTAssertNil(PhoneOwed(JSON.of(["caps": JSON.array([])])))
    }


    // ---------- who may use what, from the start ----------

    private func cap(_ id: String, _ mode: String?, normal: String? = nil) -> PhoneCap { PhoneCap(.of(["id": id, "label": PhoneWords.label(id), "mode": mode, "default": normal])) }

    func testAPartStartsAsBeetleSaysItDoes() {
        XCTAssertEqual(cap("wifi", "all", normal: "all").mode, "all")
        XCTAssertEqual(cap("wifi", "list", normal: "all").mode, "list")
        XCTAssertEqual(cap("wifi", "list", normal: "all").normal, "all")
        // No mode said: the part's own start; a Beetle from before either: the allow list.
        XCTAssertEqual(cap("wifi", nil, normal: "all").mode, "all")
        XCTAssertEqual(cap("notify", nil).mode, "list")
        XCTAssertEqual(cap("notify", nil).normal, "list")
    }

    func testWhoAsksFirstFollowsEachPartsMode() {
        let fresh = [cap("notify", "list"), cap("location", "list"), cap("bluetooth", "all"), cap("wifi", "all"), cap("triggers", "all"), cap("widgets", "all")]
        XCTAssertEqual(PhoneWords.asksFirst(fresh), "For Notifications and Location, each asks you first.")
        XCTAssertEqual(PhoneWords.asksFirst([cap("notify", "list"), cap("location", "list"), cap("wifi", "off")]), "Each asks you first.")
        XCTAssertEqual(PhoneWords.asksFirst([]), "Each asks you first.")
        XCTAssertEqual(PhoneWords.asksFirst([cap("wifi", "all"), cap("widgets", "all")]), "You can block any of them below.")
        XCTAssertEqual(PhoneWords.asksFirst([cap("wifi", "off")]), "All of it is off now.")
        // A silicon nobody was asked about has what is open to everyone, and nothing else.
        let s = PhoneSilicon(.of(["handle": "scout", "name": "Scout", "access": JSON.of(["notify": "ask", "wifi": "ask", "widgets": "ask"])]))
        XCTAssertEqual(PhoneWords.hasWhat(s, fresh), "Bluetooth, Wi-Fi, Triggers, Widgets")
        XCTAssertEqual(PhoneWords.whoHas(fresh[3], [s]), "Everyone")
        XCTAssertEqual(PhoneWords.whoHas(fresh[0], [s]), "Nobody yet")
    }

    func testOpenToEveryoneASiliconIsInOrBlocked() {
        XCTAssertEqual(PhoneWords.marks(mode: "all").map(\.0), ["yes", "no"])
        XCTAssertEqual(PhoneWords.marks(mode: "list").map(\.0), ["yes", "ask", "no"])
        XCTAssertEqual(PhoneWords.picked(mode: "all", mark: "ask"), "yes")
        XCTAssertEqual(PhoneWords.picked(mode: "all", mark: nil), "yes")
        XCTAssertEqual(PhoneWords.picked(mode: "all", mark: "no"), "no")
        XCTAssertEqual(PhoneWords.picked(mode: "list", mark: nil), "ask")
        XCTAssertEqual(PhoneWords.picked(mode: "list", mark: "yes"), "yes")
        // Allowing one where everyone is allowed only lifts its block.
        XCTAssertEqual(PhoneWords.mark(mode: "all", picked: "yes"), "ask")
        XCTAssertEqual(PhoneWords.mark(mode: "all", picked: "no"), "no")
        XCTAssertEqual(PhoneWords.mark(mode: "list", picked: "yes"), "yes")
    }

    // ---------- rules on a kind of place ----------

    private func near(_ id: String = "r1", what: String = "flower shop", within: Double? = nil, again: Double? = nil, paused: Bool = false) -> Rule {
        rule(["id": .string(id), "paused": .bool(paused), "when": .of(["kind": "near", "what": what, "within": within, "again": again, "tags": JSON.array([.string("shop=florist")])])])
    }

    func testANearRuleReadsAndSaysWhatItWaitsFor() {
        let r = near(within: 250, again: 30)
        XCTAssertEqual(r.when.kind, "near")
        XCTAssertEqual(r.when.what, "flower shop")
        XCTAssertEqual(r.when.tags, ["shop=florist"])
        XCTAssertEqual(Near.within(r), 250)
        XCTAssertEqual(Near.again(r), 30)
        // Not said: walking distance, and three hours of quiet. Out of range: kept in it.
        XCTAssertEqual(Near.within(near()), 400)
        XCTAssertEqual(Near.again(near()), 180)
        XCTAssertEqual(Near.within(near(within: 9)), 50)
        XCTAssertEqual(Near.within(near(within: 90_000)), 3_000)
        XCTAssertEqual(PhoneWords.rule(r), "When a flower shop is a short walk away")
        XCTAssertEqual(PhoneWords.rule(near(what: "ATM")), "When an ATM is a short walk away")
        // No time rule is made of it, and it is not taken for a place rule.
        XCTAssertTrue(PhoneRules.times(r, after: Date(), count: 3).isEmpty)
        XCTAssertEqual(Near.rules([r, near("r2", paused: true), rule(["id": .string("r3"), "when": .of(["kind": "place", "place": "office"])]), near("r4", what: " ")]).map(\.id), ["r1"])
    }

    func testARuleOfAKindThisAppDoesNotKnowIsKeptAndHarmless() {
        let state = PhoneState(JSON.parse(#"{"rules":[{"id":"a","when":{"kind":"moon","phase":"full"}},{"id":"b","when":{"kind":"time","time":"08:30"}}]}"#)!)
        XCTAssertEqual(state.rules.map(\.id), ["a", "b"])
        XCTAssertTrue(PhoneRules.times(state.rules[0], after: Date(), count: 3).isEmpty)
        XCTAssertTrue(Near.rules(state.rules).isEmpty)
        XCTAssertTrue(PhoneRules.linkFires(state.rules, kind: "wifi", name: "Home", connected: true).isEmpty)
    }

    func testThePlacesAreLookedUpAgainWhenTheyMayBeOthers() {
        let rules = [near()]
        let wanted = Near.wanted(rules)
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        var k = NearKept()
        k.lat = 37.7793; k.lng = -122.4193; k.at = now.timeIntervalSince1970 - 600; k.wanted = wanted
        let here = CLLocation(latitude: 37.7793, longitude: -122.4193)
        XCTAssertTrue(Near.fresh(k, wanted: wanted, here: here, now: now))
        XCTAssertTrue(Near.fresh(k, wanted: wanted, here: nil, now: now))
        XCTAssertFalse(Near.fresh(nil, wanted: wanted, here: here, now: now))
        // Moved a good way (about 670 m north), a rule changed, or a day passed.
        XCTAssertFalse(Near.fresh(k, wanted: wanted, here: CLLocation(latitude: 37.7853, longitude: -122.4193), now: now))
        XCTAssertTrue(Near.fresh(k, wanted: wanted, here: CLLocation(latitude: 37.7823, longitude: -122.4193), now: now))
        XCTAssertFalse(Near.fresh(k, wanted: Near.wanted([near(within: 800)]), here: here, now: now))
        XCTAssertFalse(Near.fresh(k, wanted: Near.wanted([near(what: "pharmacy")]), here: here, now: now))
        XCTAssertFalse(Near.fresh(k, wanted: wanted, here: here, now: now.addingTimeInterval(25 * 3600)))
        // A look that failed is tried again sooner.
        k.ok = false
        XCTAssertTrue(Near.fresh(k, wanted: wanted, here: here, now: now))
        XCTAssertFalse(Near.fresh(k, wanted: wanted, here: here, now: now.addingTimeInterval(10 * 60)))
        // Pausing a rule or changing how long it stays quiet asks nothing of the map.
        XCTAssertEqual(Near.wanted([near(again: 30)]), wanted)
        XCTAssertEqual(Near.wanted([near("r2", paused: true)]), "")
    }

    func testWhatIsFoundIsKeptWatchedAndFiresOnceInAWhile() {
        let here = CLLocation(latitude: 37.7793, longitude: -122.4193)
        // As Beetle (or Apple's map) answers: nearest first, each with how far, none twice, none out of reach.
        let found = Near.pick([
            NearPlace(JSON.parse(#"{"name":"Far Flowers","lat":37.7893,"lng":-122.4193,"meters":1112}"#)!),
            NearPlace(name: "Fresh4us", lat: 37.7811, lng: -122.4186),
            NearPlace(name: "Fresh4us", lat: 37.7811, lng: -122.4186),
            NearPlace(name: "Another city", lat: 38.5, lng: -121.5),
        ], around: here, reach: 2_000)
        XCTAssertEqual(found.map(\.name), ["Fresh4us", "Far Flowers"])
        XCTAssertEqual(found[0].meters ?? 0, 210, accuracy: 15)
        XCTAssertEqual(Near.pick((0..<30).map { NearPlace(name: "F\($0)", lat: 37.7793 + Double($0) * 0.0001, lng: -122.4193) }, around: here, reach: 2_000).count, Near.most)

        var k = NearKept()
        k.lat = 37.7793; k.lng = -122.4193; k.at = 1_800_000_000; k.wanted = "w"; k.found = ["r1": found]
        k.inside = [Near.key("r1", found[0])]; k.fired = ["r1": 1_800_000_100]
        XCTAssertEqual(NearKept(JSON.parse(k.json.text)!), k)

        let r = near(within: 250, again: 30), other = near("r2", what: "pharmacy")
        let fences = Near.fences([r, other], ["r1": found, "r2": [NearPlace(name: "Chemist", lat: 37.78, lng: -122.42, meters: 120)], "gone": found], most: 20)
        XCTAssertEqual(fences.map(\.id), ["beetle-near:r2:0", "beetle-near:r1:0", "beetle-near:r1:1"])
        XCTAssertEqual(fences.map(\.radius), [400, 250, 250])
        XCTAssertEqual(Near.fences([r, other], ["r1": found], most: 1).map(\.place.name), ["Fresh4us"])
        XCTAssertEqual(Near.parse("beetle-near:r_ec65:11")?.rule, "r_ec65")
        XCTAssertEqual(Near.parse("beetle-near:r_ec65:11")?.index, 11)
        XCTAssertNil(Near.parse("beetle:office"))
        XCTAssertNil(Near.parse("beetle-near:r1:x"))

        // Near, away, or too close to call (so a fix that wobbles fires nothing twice).
        XCTAssertEqual(Near.isNear(240, within: 250), true)
        XCTAssertEqual(Near.isNear(500, within: 250), false)
        XCTAssertNil(Near.isNear(300, within: 250))

        // Not again until its minutes have passed.
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        XCTAssertTrue(Near.mayFire(r, last: nil, now: now))
        XCTAssertFalse(Near.mayFire(r, last: now.timeIntervalSince1970 - 29 * 60, now: now))
        XCTAssertTrue(Near.mayFire(r, last: now.timeIntervalSince1970 - 30 * 60, now: now))
        XCTAssertFalse(Near.mayFire(near(paused: true), last: nil, now: now))
    }

    func testTheTwentyRegionsAreShared() {
        // The places rules wait on first, then what near rules found, then the carbon's other places.
        XCTAssertTrue(Near.share(ruled: 3, near: 12, others: 9) == (3, 12, 5))
        XCTAssertTrue(Near.share(ruled: 0, near: 24, others: 4) == (0, 20, 0))
        XCTAssertTrue(Near.share(ruled: 25, near: 5, others: 5) == (20, 0, 0))
        XCTAssertTrue(Near.share(ruled: 2, near: 0, others: 30) == (2, 0, 18))
    }

    func testOnlyKindsAppleKnowsNarrowItsAnswer() {
        XCTAssertEqual(Near.categories(["amenity=pharmacy"]), [.pharmacy])
        XCTAssertEqual(Near.categories(["shop=supermarket", "shop=convenience"]), [.foodMarket])
        // A tag Apple has no kind for (a florist): the words alone are asked.
        XCTAssertTrue(Near.categories(["shop=florist"]).isEmpty)
        XCTAssertTrue(Near.categories(["amenity=pharmacy", "shop=chemist"]).isEmpty)
        XCTAssertTrue(Near.categories([]).isEmpty)
    }
}
