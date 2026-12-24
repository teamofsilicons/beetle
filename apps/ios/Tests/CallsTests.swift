import XCTest
@testable import Beetle

@MainActor
final class CallsTests: XCTestCase {
    func testARingHasOneNameForCallKitHoweverItArrives() {
        let a = Calls.uuid(for: "ring_8f2c")
        XCTAssertEqual(a, Calls.uuid(for: "ring_8f2c"))
        XCTAssertNotEqual(a, Calls.uuid(for: "ring_8f2d"))
        // A ring id that is a UUID already keeps it.
        let u = UUID()
        XCTAssertEqual(Calls.uuid(for: u.uuidString.lowercased()), u)
    }

    func testNamesReadAsASentence() {
        XCTAssertEqual(Calls.namesOf([]), "")
        XCTAssertEqual(Calls.namesOf(["Bo"]), "Bo")
        XCTAssertEqual(Calls.namesOf(["Bo", "Cy"]), "Bo and Cy")
        XCTAssertEqual(Calls.namesOf(["Bo", "Cy", "Dee"]), "Bo, Cy and Dee")
        XCTAssertEqual(Calls.namesOf(["Bo", "Cy", "Dee", "Eli", "Fay"]), "Bo, Cy and 3 others")
    }

    func testAnIncomingCallSaysWhoItIsWith() {
        func ring(_ kind: String, group: Bool, others: [JSON] = []) -> Ringing {
            Ringing(.of([
                "ringid": "r1", "invitation": "i1", "expires_in_ms": 45_000,
                "from": JSON.of(["id": kind == "silicon" ? "si:scout" : "c:maya", "kind": kind, "name": "Scout"]),
                "group": group, "others": JSON.array(others),
            ]))
        }
        XCTAssertEqual(Calls.wordsFor(ring("silicon", group: false)), "Silicon calling…")
        XCTAssertEqual(Calls.wordsFor(ring("carbon", group: false)), "Calling…")
        XCTAssertEqual(Calls.wordsFor(ring("silicon", group: true)), "Group call")
        let others: [JSON] = [.of(["id": "c:maya", "name": "Maya Okafor"]), .of(["id": "si:fern", "name": "Fern"])]
        XCTAssertEqual(Calls.wordsFor(ring("silicon", group: true, others: others)), "Group call with Maya and Fern")
    }

    func testOnlyACallNobodyAnsweredIsMissed() {
        XCTAssertEqual(Calls.cause("accepted_elsewhere"), .answeredElsewhere)
        XCTAssertEqual(Calls.cause("declined"), .declinedElsewhere)
        XCTAssertEqual(Calls.cause("expired"), .unanswered)
        XCTAssertEqual(Calls.cause("server_restart"), .failed)
        XCTAssertEqual(Calls.cause(nil), .remoteEnded)
    }

    func testPretendCallsAreToldApart() {
        XCTAssertTrue(Calls.isPretend("pretend-out"))
        XCTAssertFalse(Calls.isPretend("ring_8f2c"))
    }
}
