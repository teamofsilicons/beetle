import XCTest
@testable import Beetle

final class MoreTests: XCTestCase {
    func testIOSUpdateChecksBothVersionAndTestFlightBuild() {
        func offer(_ name: String, _ code: Int, link: String = "https://testflight.apple.com/join/example", os: String = "17.0") -> AppUpdate? {
            let release = JSON.of(["versionName": name, "versionCode": code, "minOS": "17.0"])
            return AppUpdate(.of(["ios": link, "iosRelease": release]), installed: "1.9.0", build: 12, os: os)
        }
        XCTAssertEqual(offer("1.9.0", 13)?.build, 13)
        XCTAssertEqual(offer("1.10.0", 1)?.version, "1.10.0")
        XCTAssertEqual(offer("1.10.0", 1, link: "https://apps.apple.com/app/id123")?.url.host, "apps.apple.com")
        XCTAssertNil(offer("1.9.0", 12))
        XCTAssertNil(offer("1.8.0", 40))
        XCTAssertNil(offer("1.10.0", 1, os: "16.7.9"))
        XCTAssertNil(offer("1.x.0", 14))
        XCTAssertNil(offer("1.10.0", 0))
        XCTAssertNil(offer("1.10.0", 1, link: "https://testflight.apple.com.example.org/join/x"))
        XCTAssertNil(offer("1.10.0", 1, link: "http://testflight.apple.com/join/x"))
        XCTAssertNil(AppUpdate(.null, installed: "1.9.0", build: 12, os: "17.0"))
    }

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

    /// A picture written into its own address; an iPhone can't read a drawing (SVG), so letters stand in for it.
    func testAPictureWrittenIntoItsAddress() {
        XCTAssertNotNil(Pictures.written("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", pixels: 60))
        XCTAssertNil(Pictures.written("data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAwIiBoZWlnaHQ9IjIwMCIgdmlld0JveD0iMCAwIDIwMCAyMDAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjIwMCIgaGVpZ2h0PSIyMDAiIGZpbGw9IiNGRjAwMDAiLz48Y2lyY2xlIGN4PSIxMDAiIGN5PSIxMDAiIHI9IjUwIiBmaWxsPSIjMDAwMEZGIi8+PC9zdmc+", pixels: 60))
        XCTAssertNil(Pictures.written("data:", pixels: 60))
    }
}
