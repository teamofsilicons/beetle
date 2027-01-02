import AppKit
import XCTest

/// Settings without a window: where an address leads, finding a setting by its words, the quiet hours, a chat as a file, and
/// what the panel at the foot of the list says.
@MainActor
final class SettingsTests: XCTestCase {
    func testEverySectionHasItsAddressAndOldPagesLeadThere() {
        for s in MacSection.allCases { XCTAssertEqual(SettingsSpot(path: [s.rawValue]), SettingsSpot(s)) }
        XCTAssertEqual(SettingsSpot(path: ["home", "usage"]), SettingsSpot(.home, .usage))
        XCTAssertEqual(SettingsSpot(path: ["computer", "terminals"]), SettingsSpot(.computer, .terminals))
        XCTAssertEqual(SettingsSpot(path: ["silicons", "nova", "models"]), SettingsSpot(.silicons, .silicon("nova", .models)))
        XCTAssertEqual(SettingsSpot(path: ["silicons", "default-dna"]), SettingsSpot(.silicons))
        XCTAssertEqual(SettingsSpot(path: ["storage", "what-is-this"]), SettingsSpot(.storage))
        XCTAssertNil(SettingsSpot(path: ["a-section-of-tomorrow"]))
        XCTAssertNil(SettingsSpot(path: []))
    }

    func testTheWayBackGoesThroughSectionsAndOutAtTheirStart() {
        let place = SettingsPlace(), nova = SettingsSpot(.silicons, .silicon("nova", .general))
        place.show(nova)
        XCTAssertTrue(place.shows(nova))
        // Another part of the same page is no step of its own.
        place.swap(SettingsSpot(.silicons, .silicon("nova", .apps)))
        place.show(SettingsSpot(.storage), at: "kept")
        XCTAssertEqual(place.pointed, "kept")
        place.back()
        XCTAssertTrue(place.shows(SettingsSpot(.silicons, .silicon("nova", .apps))))
        // A silicon that is removed takes its page with it, here and on the way back.
        place.show(SettingsSpot(.storage))
        place.gone("nova")
        place.back()
        XCTAssertFalse(place.open)
        place.show(nova)
        place.gone("nova")
        XCTAssertTrue(place.shows(SettingsSpot(.silicons)))
        place.close()
        // Opened again with nothing said, they are where they were.
        place.show()
        XCTAssertTrue(place.shows(SettingsSpot(.silicons)))
    }

    func testASettingIsFoundByItsNameItsOtherWordsAndItsPlace() {
        let things = [
            SettingThing(title: "Notifications", about: "When someone writes", words: "alerts banners", spot: SettingsSpot(.notifications)),
            SettingThing(title: "Quiet hours", about: "Messages come without a sound", words: "night do not disturb", spot: SettingsSpot(.notifications), at: "still"),
            SettingThing(title: "Sounds", about: "When a message comes in", words: "noise mute", spot: SettingsSpot(.notifications), at: "sound"),
            SettingThing(title: "Text size", about: "Of the words in your chats", words: "font bigger", spot: SettingsSpot(.general), at: "text"),
            SettingThing(title: "Zoë: General", words: "zoe", spot: SettingsSpot(.silicons, .silicon("zoe", .general))),
        ]
        func names(_ q: String) -> [String] { SettingsFind.find(q, in: things).map(\.title) }
        XCTAssertEqual(names("quiet"), ["Quiet hours"])
        XCTAssertEqual(names("sound").first, "Sounds")
        XCTAssertEqual(names("font"), ["Text size"])
        XCTAssertEqual(names("notif"), ["Notifications", "Quiet hours", "Sounds"])
        XCTAssertEqual(names("  TEXT  siz "), ["Text size"])
        XCTAssertEqual(names("zoe"), ["Zoë: General"])
        XCTAssertEqual(names("quiet font"), [])
        XCTAssertEqual(names("  "), [])
    }

    func testQuietHoursGoOverMidnight() {
        let night = MacQuiet(on: true)
        XCTAssertEqual([21 * 60 + 59, 22 * 60, 0, 7 * 60 - 1, 7 * 60].map(night.holds), [false, true, true, true, false])
        let day = MacQuiet(on: true, from: 9 * 60, to: 17 * 60)
        XCTAssertEqual([9 * 60 - 1, 9 * 60, 17 * 60 - 1, 17 * 60].map(day.holds), [false, true, true, false])
        XCTAssertTrue(MacQuiet(on: true, from: 60, to: 60).holds(300))
        XCTAssertFalse(MacQuiet(on: false).holds(0))
    }

    private var said: [Entry] {
        [Entry(.of(["id": "1", "at": "2026-05-01T09:00:00Z", "role": "silicon", "from": .of(["id": "si:nova", "name": "Nova"]), "text": "Morning."])),
         Entry(.of(["id": "2", "at": "2026-05-01T09:01:00Z", "role": "user", "text": "A photo", "attachments": .array([.of(["kind": "image", "name": "garden.png"])]),
                    "reply": .of(["id": "1", "from": .of(["id": "si:nova", "name": "Nova"]), "text": "Morning."])])),
         Entry(.of(["id": "3", "at": "2026-05-02T09:00:00Z", "role": "silicon", "from": .of(["id": "si:nova", "name": "Nova"]), "attachments": .array([.of(["kind": "audio", "voice": true, "name": "", "transcript": "Water it."])]), "edited": true]))]
    }

    func testAChatAsAFileSaysWhoWroteWhatAndWhen() throws {
        let text = ChatSave.text(said, title: "Nova", me: "Ana", locale: Locale(identifier: "en_GB"), zone: TimeZone(identifier: "UTC")!)
        for part in ["Nova\nSaved from Beetle on", "3 messages.", "Ana · 09:01", "> Nova: Morning.", "A photo\n[Photo: garden.png]", "[Voice note] Water it."] { XCTAssertTrue(text.contains(part), "\(part) is missing in\n\(text)") }
        XCTAssertEqual(text.components(separatedBy: "\n--- ").count, 3)
        let j = try XCTUnwrap(JSONSerialization.jsonObject(with: ChatSave.json(said, title: "Nova", me: "Ana")) as? [String: Any]), list = try XCTUnwrap(j["messages"] as? [[String: Any]])
        XCTAssertEqual(j["chat"] as? String, "Nova")
        XCTAssertEqual(list.map { $0["text"] as? String }, ["Morning.", "A photo", ""])
        XCTAssertEqual((list[1]["from"] as? [String: String])?["name"], "Ana")
        XCTAssertEqual((list[1]["reply_to"] as? [String: String])?["from"], "Nova")
        XCTAssertEqual(list[2]["edited"] as? Bool, true)
        let may = Calendar.current.date(from: DateComponents(year: 2026, month: 5, day: 3))!
        XCTAssertEqual(ChatSave.name("Trip: coast/2026?", now: may), "Trip coast 2026 2026-05-03")
        XCTAssertEqual(ChatSave.name("", now: may), "Chat 2026-05-03")
    }

    func testThePanelSaysWhatIsWrongWithHome() {
        func home(_ ready: Bool, _ live: Bool, _ accounts: Int) -> HomeView {
            HomeView(.of(["ready": ready, "live": live, "providers": .array([.of(["id": "claude", "name": "Claude", "accounts": .array((0..<accounts).map { .of(["id": "\($0)", "name": "A"]) })])])]))
        }
        XCTAssertNil(FootSay.trouble(nil, member: true))
        XCTAssertNil(FootSay.trouble(home(true, true, 1), member: true))
        XCTAssertNil(FootSay.trouble(home(false, true, 0), member: false))
        XCTAssertEqual(FootSay.trouble(home(true, false, 1), member: true), "Home is offline")
        XCTAssertEqual(FootSay.trouble(home(false, true, 0), member: true), "Set up your Home")
        XCTAssertEqual(FootSay.trouble(home(false, true, 1), member: true), "Home is signed out")
    }

    func testWithManyAccountsTheThreeNearestALimitAreShownInTheirOrder() {
        let left: [String: Int] = ["a": 90, "b": 10, "c": 50, "d": 30]
        XCTAssertEqual(FootSay.nearest(["a", "b", "c", "d"]) { left[$0] }, ["b", "c", "d"])
        // One whose limits nobody knows comes last.
        XCTAssertEqual(FootSay.nearest(["x", "a", "b", "c"]) { left[$0] }, ["a", "b", "c"])
        XCTAssertEqual(FootSay.nearest(["a", "b"]) { left[$0] }, ["a", "b"])
    }

    func testThePanelOverTheWindowStaysInsideItAndClearOfItsButtons() {
        for s in [NSSize(width: 760, height: 480), NSSize(width: 1140, height: 760), NSSize(width: 2560, height: 1400)] {
            let r = SettingsRoom.of(s)
            XCTAssertTrue(NSRect(origin: .zero, size: s).contains(r), "\(r) in \(s)")
            XCTAssertGreaterThanOrEqual(r.minY, 44)
            XCTAssertGreaterThan(r.width, 700)
            XCTAssertGreaterThan(r.height, 400)
        }
    }
}
