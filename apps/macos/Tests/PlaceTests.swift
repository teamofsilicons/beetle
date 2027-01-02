import XCTest

/// Where Beetle was opened from, and what it says about it (Core/Place.swift).
final class PlaceTests: XCTestCase {
    private let home = URL(fileURLWithPath: "/Users/ana")
    private func from(_ path: String, readOnly: Bool = false) -> Place.From { Place.from(URL(fileURLWithPath: path), home: home, readOnly: readOnly) }

    func testWhereItWasOpenedFrom() {
        XCTAssertEqual(from("/Volumes/Beetle/Beetle.app", readOnly: true), .disk)
        XCTAssertEqual(from("/Volumes/Beetle 1/Beetle.app", readOnly: true), .disk)
        XCTAssertEqual(from("/Volumes/Work/Apps/Beetle.app"), .settled, "a second disk of theirs")
        XCTAssertEqual(from("/Users/ana/Downloads/Beetle.app"), .downloads)
        XCTAssertEqual(from("/Users/ana/Desktop/new/Beetle.app"), .downloads)
        XCTAssertEqual(from("/private/var/folders/x/AppTranslocation/A-B/d/Beetle.app"), .downloads)
        XCTAssertEqual(from("/Applications/Beetle.app"), .settled)
        XCTAssertEqual(from("/Users/ana/Applications/Beetle.app"), .settled)
        XCTAssertEqual(from("/Users/ana/beetle/build/Beetle.app"), .settled)
    }

    func testWhatItSays() {
        let mine = AppVersion("1.4.0", 10)
        XCTAssertEqual(Place.say(.disk, mine: mine, there: nil, asked: nil), .moveIn)
        XCTAssertEqual(Place.say(.downloads, mine: mine, there: AppVersion("1.3.1", 9), asked: nil), .replace("1.3.1"))
        XCTAssertEqual(Place.say(.disk, mine: mine, there: AppVersion("1.4.0", 10), asked: nil), .openThat)
        XCTAssertEqual(Place.say(.disk, mine: mine, there: AppVersion("1.5.0", 11), asked: nil), .openThat, "never an older one over a newer one")
        XCTAssertEqual(Place.say(.settled, mine: mine, there: nil, asked: nil), .nothing)
        XCTAssertEqual(Place.say(.disk, mine: mine, there: nil, asked: Place.mark(mine)), .nothing, "asked once")
        XCTAssertEqual(Place.say(.disk, mine: mine, there: nil, asked: "1.3.1 (9)"), .moveIn, "the next version asks again")
    }

    func testOnlyItsOwnDiskIsPutAway() {
        XCTAssertTrue(Place.finished(disk: "Beetle", readOnly: true, path: "/Volumes/Beetle 1"))
        XCTAssertFalse(Place.finished(disk: "Beetle", readOnly: false, path: "/Volumes/Beetle"))
        XCTAssertFalse(Place.finished(disk: "Photos", readOnly: true, path: "/Volumes/Photos"))
        XCTAssertFalse(Place.finished(disk: nil, readOnly: true, path: "/"))
    }

    func testTheWelcomeIsForTheVeryFirstTime() {
        XCTAssertTrue(Place.firstTime(kept: [], signedIn: false))
        XCTAssertTrue(Place.firstTime(kept: ["move_asked", "disk_away"], signedIn: false), "it moved in a moment ago")
        XCTAssertFalse(Place.firstTime(kept: ["welcomed"], signedIn: false))
        XCTAssertFalse(Place.firstTime(kept: ["device_id"], signedIn: false), "Beetle was here before")
        XCTAssertFalse(Place.firstTime(kept: [], signedIn: true))
    }
}
