import XCTest
#if os(iOS)
@testable import Beetle
#endif

/// The same cases as the server's (test/versions.test.js), the Windows app's and the Android app's.
final class NewerTests: XCTestCase {
    func testADifferentVersionIsNotANewerOne() {
        let cases: [(String?, Int?, String?, Int?, Bool)] = [
            ("1.3.1", 9, "1.3.0", 6, false), ("1.3.1", 9, "1.3.0", 12, false), ("1.3.0", 6, "1.3.1", 9, true),
            ("1.3.0", 6, "1.3.0", 6, false), ("1.3.0", 6, "1.3.0", 7, true), ("1.3.0", 7, "1.3.0", 6, false),
            ("1.9.0", 20, "1.10.0", 21, true), ("1.10.0", 21, "1.9.0", 22, false), ("1.3", 6, "1.3.0", 6, false),
            ("1.9.0", nil, "1.10.0", 16, true), ("1.10.0", nil, "1.10.0", 16, false),
            ("dev", 5, "1.3.0", 6, true), ("dev", nil, "1.3.0", 6, false), ("1.3.0", 6, nil, nil, false),
        ]
        for (a, x, b, y, newer) in cases {
            XCTAssertEqual(AppVersion(a, x).older(than: AppVersion(b, y)), newer, "\(a ?? "none") (\(x ?? 0)) and \(b ?? "none") (\(y ?? 0))")
        }
    }

    func testTheSystemAnAppNeeds() {
        XCTAssertTrue(AppVersion.fits("14.0", "14.0"))
        XCTAssertTrue(AppVersion.fits("15.2.1", "14"))
        XCTAssertFalse(AppVersion.fits("13.6.9", "14.0"))
        XCTAssertTrue(AppVersion.fits(nil, "14.0"), "not known: it may")
        XCTAssertTrue(AppVersion.fits("14.0", nil))
    }

    func testAnAppAsBeetleSaysIt() {
        let said = JSON.parse(Data(#"{"id":"macos","name":"Mac","url":"/macos/Beetle.dmg","version":"1.4.0","min_os":"14.0","news":["One",null,"Two"],"devices":[{"name":"Studio","version":"1.3.1","waits":true}]}"#.utf8))
        let a = said.flatMap(AppOut.init)
        XCTAssertEqual(a?.about, "1.4.0 · macOS 14 or later")
        XCTAssertEqual(a?.news, ["One", "Two"])
        XCTAssertEqual(a?.devices, [AppOut.Holder(name: "Studio", version: "1.3.1", waits: true)])
        XCTAssertNil(AppOut(.null))
    }
}
