import XCTest
@testable import Beetle

final class CreatureTests: XCTestCase {
    func testASeedAlwaysGivesTheSameLook() {
        let a = Creature.look("3f2b6c1e-9d47-4a8e-b1f0-2c5d7e9a4b63")
        let b = Creature.look("3f2b6c1e-9d47-4a8e-b1f0-2c5d7e9a4b63")
        XCTAssertEqual(a.cells, b.cells)
        XCTAssertFalse(a.cells.isEmpty)
    }

    func testNewSeedsComeInColour() {
        for _ in 0..<50 { XCTAssertTrue(Creature.colourful(Creature.newSeed())) }
    }

    // ---------- one silicon, one face: in the list, on a message's notification, on its notice ----------

    private static let scout = #"{"key":"s:scout","kind":"silicon","cid":null,"title":"Scout","id":"si:scout","uuid":"08e2060e-a138-457c-8d2d-a864a75eb9ac","pfp":null,"seed":"566b2662-ac52-4f80-a0f8-bb50a81697f5","handle":"scout","last":{"text":"hello","at":"2026-12-11T10:42:52.708Z","mine":false,"from":{"id":"si:scout","name":"Scout"}}}"#

    func testAMessagesSenderIsDrawnAsTheListDrawsThem() {
        let item = RailItem(JSON.parse(Self.scout)!)
        let last = item.last!
        // The line names only an id and a name: no seed, so drawn from it the creature is another.
        XCTAssertNil(last.from?.seed)
        XCTAssertNotEqual(last.from?.creature, item.who.creature)
        XCTAssertEqual(item.sender(last), item.who)
        XCTAssertEqual(item.sender(last).creature, "566b2662-ac52-4f80-a0f8-bb50a81697f5")
        // In a group the one who wrote is drawn, and what the carbon wrote there is theirs.
        var group = RailItem(JSON.parse(#"{"key":"c:g1","kind":"group","cid":"g1","title":"Trip","id":null}"#)!)
        group.last = Last(text: "hi", from: Who(id: "c:ana", name: "Ana"), mine: false)
        XCTAssertEqual(group.sender(group.last!).id, "c:ana")
    }

    func testAMessageAndANoticeFromOneSiliconCarryTheSamePicture() async {
        let item = RailItem(JSON.parse(Self.scout)!)
        // A notice names its silicon in full (server/phone.js whoOf).
        let notice = Who(JSON.parse(#"{"id":"si:scout","name":"Scout","uuid":"08e2060e-a138-457c-8d2d-a864a75eb9ac","pfp":null,"seed":"566b2662-ac52-4f80-a0f8-bb50a81697f5","kind":"silicon"}"#)!)
        let message = await NotifyKit.faceData(item.sender(item.last!))
        let noticed = await NotifyKit.faceData(notice)
        let list = await NotifyKit.faceData(item.who)
        XCTAssertNotNil(message)
        XCTAssertEqual(message, noticed)
        XCTAssertEqual(message, list)
        // What went wrong before: the picture drawn from the line's own bare name.
        let bare = await NotifyKit.faceData(item.last!.from!)
        XCTAssertNotEqual(bare, message)
    }
}
