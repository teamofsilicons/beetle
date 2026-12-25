import SwiftUI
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

    func testACallOnAnotherDeviceIsOfferedHere() {
        func on(_ id: String, _ client: String?, state: String = "active", device: String? = "iPhone 17") -> OnCall {
            OnCall(.of([
                "ringid": id, "state": state, "client": client, "beetle": true, "device": device.map { JSON.of(["name": $0]) } ?? .null,
                "with": JSON.of(["id": "si:scout", "kind": "silicon", "name": "Scout"]),
            ]))
        }
        let there = on("r1", "ios-9")
        XCTAssertEqual(there.device, "iPhone 17")
        XCTAssertEqual(there.with.label, "Scout")
        XCTAssertEqual(OnCall.offered([there], client: "mine", left: [])?.ringid, "r1")
        // This phone's own, one that only rings yet, and one put aside are not.
        XCTAssertNil(OnCall.offered([on("r1", "mine"), on("r2", "ios-9", state: "ringing")], client: "mine", left: []))
        XCTAssertEqual(OnCall.offered([there, on("r3", nil, device: nil)], client: "mine", left: ["r1"])?.ringid, "r3")
    }

    func testRingRingsOnlyWhereItWould() {
        // No Ring app here: Beetle, whatever was said before it was removed.
        XCTAssertTrue(WhoRings.beetle(chosen: nil, ringApp: false, last: nil))
        XCTAssertTrue(WhoRings.beetle(chosen: nil, ringApp: false, last: "ring"))
        // Ring's app is here: it rings, unless Beetle said nobody is signed in there, or it is silenced.
        XCTAssertFalse(WhoRings.beetle(chosen: nil, ringApp: true, last: nil))
        XCTAssertFalse(WhoRings.beetle(chosen: nil, ringApp: true, last: "ring"))
        XCTAssertTrue(WhoRings.beetle(chosen: nil, ringApp: true, last: "beetle"))
        // What the carbon chose comes first.
        XCTAssertFalse(WhoRings.beetle(chosen: false, ringApp: false, last: "beetle"))
        XCTAssertTrue(WhoRings.beetle(chosen: true, ringApp: true, last: "ring"))
    }

    func testThisDeviceHasANamePeopleKnow() {
        XCTAssertEqual(DeviceName.of("iPhone18,3"), "iPhone 17")
        XCTAssertNil(DeviceName.of("iPhone99,1"))
        XCTAssertFalse(EverywhereDevice.name.isEmpty)
        XCTAssertLessThanOrEqual(Calls.client.count, 64)
    }

    /// Ring says who calls by name and uuid; the creature people know the silicon by comes from its chat.
    func testASiliconCallsWithItsOwnFace() {
        let items = [RailItem(["key": "c:g:launch", "kind": "group", "id": "si:scout"]),
                     RailItem(["key": "s:scout", "kind": "silicon", "id": "si:scout", "uuid": "u-1", "seed": "pebble"]),
                     RailItem(["key": "c:c:ana::c:bo", "kind": "direct", "id": "c:ana", "pfp": "https://example.test/a.png"])]
        let scout = Repo.faced(Who(id: "si:scout", name: "Scout", kind: "silicon", uuid: "u-ring"), in: items)
        XCTAssertEqual(scout.creature, "pebble")
        XCTAssertEqual(scout.creature, items[1].who.creature, "as the list draws it")
        XCTAssertEqual(scout.name, "Scout")
        let other = Who(id: "si:nova", name: "Nova", kind: "silicon", uuid: "u-2")
        XCTAssertEqual(Repo.faced(other, in: items), other, "one with no chat here")
        let ana = Who(id: "c:ana", name: "Ana")
        XCTAssertEqual(Repo.faced(ana, in: items), ana, "a person is as Ring says")
    }

    func testPretendCallsAreToldApart() {
        XCTAssertTrue(Calls.isPretend("pretend-out"))
        XCTAssertFalse(Calls.isPretend("ring_8f2c"))
    }

    func testARimIsAsWideAllTheWayRound() {
        let face = CGRect(x: 40, y: 40, width: 132, height: 132)
        func points(_ p: Path) -> [CGPoint] {
            var all: [CGPoint] = []
            p.forEach { e in switch e { case .move(let to), .line(let to): all.append(to); default: break } }
            return all
        }
        /// How far a point is from the line between two others.
        func far(_ p: CGPoint, _ a: CGPoint, _ b: CGPoint) -> CGFloat {
            let dx: CGFloat = b.x - a.x, dy: CGFloat = b.y - a.y
            let l: CGFloat = dx * dx + dy * dy
            let along: CGFloat = (p.x - a.x) * dx + (p.y - a.y) * dy
            let t: CGFloat = l > 0 ? min(1, max(0, along / l)) : 0
            return hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
        }
        let edge = points(Shapes.avatar.path(in: face))
        func widths(_ rim: Path) -> [CGFloat] {
            points(rim).map { p in
                var least = CGFloat.greatestFiniteMagnitude
                for i in edge.indices { least = min(least, far(p, edge[i], edge[(i + 1) % edge.count])) }
                return least
            }
        }
        for out in [CGFloat(3), 6.6, 16, 55] {
            let w = widths(AvatarRim(out: out).path(in: face))
            XCTAssertGreaterThan(w.count, 90)
            XCTAssertLessThan((w.max() ?? 99) - (w.min() ?? 0), 0.6, "\(out)")
            XCTAssertEqual(w.min() ?? 0, out, accuracy: 0.6)
        }
        // The same shape, only bigger, is not.
        let bigger = widths(Shapes.avatar.path(in: face.insetBy(dx: -16, dy: -16)))
        XCTAssertGreaterThan((bigger.max() ?? 0) - (bigger.min() ?? 0), 2)
    }
}
