import XCTest
@testable import Beetle

final class MoreTests: XCTestCase {
    func testSlugFollowsTheWebsRules() {
        XCTAssertEqual(SiliconId.slug("Pebble"), "pebble")
        XCTAssertEqual(SiliconId.slug("  Week Planner!! "), "week-planner")
        XCTAssertEqual(SiliconId.slug("Zoë's café"), "zoe-s-cafe")
        // Cut to length before the end is tidied: never a hyphen at the end.
        let long = SiliconId.slug("abcdefghijklmnopqrstuvwxyz abc def")
        XCTAssertEqual(long, "abcdefghijklmnopqrstuvwxyz-abc")
        XCTAssertLessThanOrEqual(long.count, 30)
        XCTAssertFalse(SiliconId.slug(String(repeating: "a", count: 29) + " b").hasSuffix("-"))
    }

    func testCleanKeepsWhatAnIdMayHold() {
        XCTAssertEqual(SiliconId.clean("si:Pebble"), "pebble")
        XCTAssertEqual(SiliconId.clean("my bot.2"), "my-bot-2")
        XCTAssertEqual(SiliconId.clean("a_b-c"), "a_b-c")
        XCTAssertEqual(SiliconId.clean(String(repeating: "x", count: 40)).count, 30)
    }

    func testValid() {
        XCTAssertTrue(SiliconId.valid("abc"))
        XCTAssertTrue(SiliconId.valid("a-b_c9"))
        XCTAssertFalse(SiliconId.valid("ab"))
        XCTAssertFalse(SiliconId.valid("-abc"))
        XCTAssertFalse(SiliconId.valid("abc-"))
        XCTAssertFalse(SiliconId.valid("Abc"))
        XCTAssertFalse(SiliconId.valid(String(repeating: "a", count: 31)))
    }

    func testUsageLevels() {
        XCTAssertNil(usageLevel(nil))
        XCTAssertEqual(usageLevel(10), Ui.coral)
        XCTAssertEqual(usageLevel(30), Ui.amber)
        XCTAssertEqual(usageLevel(31), Ui.green)
    }

    func testWhatASiliconHasOfThePhone() {
        let caps = [PhoneCap(JSON.of(["id": "notify", "label": "Notifications", "mode": "all"])),
                    PhoneCap(JSON.of(["id": "location", "label": "", "mode": "list"])),
                    PhoneCap(JSON.of(["id": "wifi", "label": "Wi-Fi", "mode": "off"]))]
        func silicon(_ access: [String: String]) -> PhoneSilicon {
            PhoneSilicon(JSON.of(["handle": "scout", "access": JSON.object(access.mapValues { JSON.string($0) })]))
        }
        XCTAssertEqual(InfoPhoneWords.hasWhat(silicon([:]), caps), "Notifications")
        XCTAssertEqual(InfoPhoneWords.hasWhat(silicon(["notify": "no"]), caps), "Nothing yet")
        XCTAssertEqual(InfoPhoneWords.hasWhat(silicon(["location": "yes", "wifi": "yes"]), caps), "Notifications, Location")
        XCTAssertEqual(InfoPhoneWords.hasWhat(silicon(["location": "yes"]), Array(caps.prefix(2))), "Everything")
    }

    func testSharedItemsRoundTrip() {
        let items = SharedItems(text: "hello", files: [.init(stored: "a-0.jpg", name: "photo.jpg", mime: "image/jpeg")], key: "s:scout")
        XCTAssertEqual(SharedItems(items.json), items)
        XCTAssertTrue(SharedItems(text: "  ").isEmpty)
    }

    @MainActor func testSharingWaitsForItsChat() {
        let s = Sharing()
        s.hold(SharedItems(text: "hi"), key: nil)
        XCTAssertNil(s.take("s:scout"))
        s.aimAt("s:scout")
        XCTAssertNil(s.take("c:other"))
        XCTAssertEqual(s.take("s:scout")?.text, "hi")
        XCTAssertNil(s.pending)
    }
}
