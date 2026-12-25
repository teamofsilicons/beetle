import XCTest
@testable import Beetle

/// Rules made of several conditions, decided on the phone, and how a request for a part reads.
final class PhoneRulesTests: XCTestCase {
    private func json(_ text: String) -> JSON { JSON.parse(text)! }
    private func when(_ text: String) -> RuleWhen { RuleWhen(json(text)) }
    /// Friday 25 December 2026, 08:30 in India: low battery, at home, on its own Wi-Fi.
    private var facts: DeviceFacts {
        var f = DeviceFacts()
        f.now = When.parse("2026-12-25T03:00:00Z")!
        f.battery = 0.15; f.charging = false; f.inside = ["home"]; f.wifiKnown = true; f.wifi = "Home 5G"; f.apps = ["slack": true, "x": false]
        f.signals = ["network": .string("wifi"), "steps": .number(4200), "headphones": .bool(true)]
        return f
    }
    private func holds(_ text: String) -> Bool? { Conditions.holds(when(text), facts) }

    // ---------- who may use what ----------

    /// Two devices, as Beetle tells them to this phone: what was chosen on the computer alone is not all that counts there.
    private var devices: PhoneState {
        PhoneState(json("""
        { "devices": [
            { "id": "p1", "name": "iPhone", "this": true, "caps": { "location": "on" }, "marks": { "scout": { "location": "no" }, "mira": { "location": "yes" } } },
            { "id": "m1", "name": "Studio", "computer": true, "caps": { "terminal": null, "clipboard": null, "calendar": "ask", "notify": "on", "files": null },
              "access": { "scout": { "terminal": "yes" }, "mira": { "calendar": "no" } },
              "marks": { "scout": { "terminal": "yes", "clipboard": "yes", "calendar": "yes", "notify": "ask", "files": "ask", "location": "yes" },
                         "mira": { "terminal": "ask", "clipboard": "ask", "calendar": "no", "notify": "no", "files": "ask" } } } ],
          "silicons": [ { "handle": "scout", "name": "Scout", "access": { "location": "no" } }, { "handle": "mira", "name": "Mira", "access": { "location": "yes" } }, { "handle": "new", "name": "New" } ],
          "caps": [ { "id": "location", "label": "Location", "mode": "list" } ],
          "all_caps": [ { "id": "location", "label": "Location", "mode": "list" }, { "id": "terminal", "label": "The terminal", "mode": "all", "here_only": true },
                        { "id": "clipboard", "label": "What is copied", "mode": "list" }, { "id": "calendar", "label": "Calendar", "mode": "list" },
                        { "id": "notify", "label": "Notifications", "mode": "all" }, { "id": "files", "label": "Files", "mode": "off" } ] }
        """))
    }

    func testAComputersPageSaysAllThatASiliconMayUseThere() throws {
        let s = devices, mac = try XCTUnwrap(s.devices.first { $0.id == "m1" })
        let on = s.allowed(on: mac)
        XCTAssertEqual(on.map(\.silicon.handle), ["scout", "new"], "Mira has nothing there")
        XCTAssertEqual(Set(on[0].parts), ["terminal", "clipboard", "calendar", "notify"], "allowed for all their devices, too; not what the computer lacks (location), nor what is off")
        XCTAssertEqual(on[1].parts, ["notify"], "open to every silicon; the terminal never is")
        XCTAssertEqual(PhoneWords.label("clipboard", s.parts), "What is copied", "named as Beetle does, though this phone has no such part")
        // Taken back, it is no longer theirs: where a part is open to all, only a block does that.
        XCTAssertEqual(s.takenBack(["terminal", "clipboard", "notify"]), ["terminal": "ask", "clipboard": "ask", "notify": "no"])
    }

    func testAnOlderBeetleTellsWhatWasChosenThere() throws {
        var j = try XCTUnwrap(devices.raw.object)
        j["all_caps"] = nil
        j["devices"] = .array(j["devices"]!.array.map { var d = $0.object!; d["marks"] = nil; return .object(d) })
        let s = PhoneState(.object(j)), mac = try XCTUnwrap(s.devices.first { $0.id == "m1" })
        XCTAssertNil(mac.marks)
        XCTAssertEqual(s.allowed(on: mac).map(\.parts), [["terminal"]])
        XCTAssertEqual(s.parts.map(\.id), ["location"])
    }

    func testAnAnswerIsForThePartsThatWereShown() async {
        XCTAssertEqual(Phone.answer("allow", ["contacts"], from: "p1"), .of(["answer": "allow", "caps": JSON.array(["contacts"]), "from": "p1"]))
        XCTAssertEqual(Phone.answer("allow", [], from: "p1")["caps"].arrayOrNil?.count, 0, "nothing shown, nothing allowed")
        XCTAssertNil(Phone.answer("later", [], from: "p1")["caps"].arrayOrNil)
        // A notification carries the parts its words name.
        let state = PhoneState(json(#"{"requests":[{"id":"q1","handle":"scout","caps":["contacts","reminders"],"says":"Scout would like to read your contacts and reminders."}]}"#))
        let c = await NotifyKit.fill(UNMutableNotificationContent(), item: InboxItem(json(#"{"id":"q1","seq":3,"kind":"access","caps":["contacts"],"handle":"scout"}"#)), state: state, deviceId: "p1", placed: nil)
        XCTAssertEqual(c?.categoryIdentifier, NotifyKit.Category.access)
        XCTAssertEqual(NotifyKit.beetle(c?.userInfo ?? [:]).strings("caps"), ["contacts", "reminders"])
    }

    func testAllAnyAndNot() {
        XCTAssertEqual(holds(#"{"all":[{"kind":"battery","below":20},{"kind":"charging","on":false}]}"#), true)
        XCTAssertEqual(holds(#"{"not":{"kind":"place","place":"home"}}"#), false)
        XCTAssertEqual(holds(#"{"kind":"wifi","network":"home","event":"disconnect"}"#), false)
    }

    func testWhatThePhoneCannotKnowNeverCounts() {
        XCTAssertEqual(holds(#"{"any":[{"kind":"bluetooth","device":"x","event":"connect"},{"kind":"battery","below":0.2}]}"#), true)
        XCTAssertNil(holds(#"{"all":[{"kind":"bluetooth","device":"x","event":"connect"},{"kind":"battery","below":0.2}]}"#))
        XCTAssertNil(holds(#"{"not":{"kind":"bluetooth","device":"x"}}"#))
        XCTAssertNil(holds(#"{"kind":"app","name":"Nobody"}"#))
        XCTAssertNil(holds(#"{"kind":"signal","name":"light","below":3}"#))
    }

    func testANightBelongsToTheDayItBegan() {
        XCTAssertEqual(holds(#"{"kind":"between","from":"22:00","to":"09:00","days":["thu"],"tz":"Asia/Kolkata"}"#), true)
        XCTAssertEqual(holds(#"{"kind":"between","from":"22:00","to":"09:00","days":["fri"],"tz":"Asia/Kolkata"}"#), false)
    }

    func testAppsAndSignals() {
        XCTAssertEqual(holds(#"{"kind":"app","name":"Slack"}"#), true)
        XCTAssertEqual(holds(#"{"kind":"signal","name":"steps","above":4000}"#), true)
        XCTAssertEqual(holds(#"{"kind":"signal","name":"network","is":"WiFi"}"#), true)
    }

    func testARuleOfTimesAloneIsPlannedAhead() {
        let b = Conditions.begins(when(#"{"all":[{"kind":"between","from":"09:00","to":"17:00","tz":"Asia/Kolkata"},{"kind":"time","time":"10:00","tz":"Asia/Kolkata"}]}"#), after: facts.now, count: 3)
        XCTAssertEqual(b.count, 3)
        XCTAssertEqual(b.first, When.parse("2026-12-25T04:30:00Z"))
    }

    func testAPlaceReachedInsideALongerConditionIsNamed() {
        let r = Rule(json(#"{"id":"r1","when":{"all":[{"kind":"near","what":"flower shop","within":300,"beside":{"what":"river","within":80}},{"kind":"between","from":"15:00","to":"16:00"}]}}"#))
        XCTAssertEqual(Near.rules([r]).map(\.id), ["r1#0"], "asked for and watched under the name Beetle uses")
        let far = NearPlace(name: "Far", lat: 1, lng: 1, meters: 200), close = NearPlace(name: "Close", lat: 2, lng: 2, meters: 40)
        var k = NearKept()
        k.found = ["r1#0": [far, close]]
        XCTAssertNil(Near.reached(r, k))
        k.inside = [Near.key("r1#0", far), Near.key("r1#0", close)]
        XCTAssertEqual(Near.reached(r, k)?.name, "Close")
    }

    func testTheAppSaysWhenARuleCanFireLate() {
        XCTAssertNotNil(PhoneWords.late(Rule(json(#"{"id":"a","when":{"all":[{"kind":"battery","below":20}]}}"#))))
    }

    func testBeetleIsAskedAsThisDeviceByTheAppAndItsNotifications() {
        let id = Prefs.shared.deviceId
        // Kept where the notification extension reads: the app group both are in.
        XCTAssertEqual(UserDefaults(suiteName: Config.group)?.string(forKey: "device_id"), id)
        XCTAssertNotNil(FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Config.group))
        XCTAssertTrue(Prefs.shared.inboxPath.hasSuffix("&device=\(id)"), Prefs.shared.inboxPath)
        XCTAssertTrue(Prefs.shared.phonePath.hasSuffix("?device=\(id)"), Prefs.shared.phonePath)
    }

    @MainActor
    func testTheAppsAskedAboutAreTheOnesIOSAnswersFor() {
        let declared = Bundle.main.object(forInfoDictionaryKey: "LSApplicationQueriesSchemes") as? [String]
        XCTAssertEqual(declared, PhoneSignals.apps.map(\.scheme))
        XCTAssertLessThanOrEqual(PhoneSignals.apps.count, 25, "iOS 27 refuses the ones after")
    }

    func testARequestReadsAsOneSentence() {
        let said = PhoneWords.asks("Pebble", ["calendar", "reminders"], why: "To plan your week.")
        XCTAssertTrue(said.hasPrefix("Pebble"), said)
        XCTAssertTrue(said.contains("calendar") && said.contains("reminders"), said)
    }
}
