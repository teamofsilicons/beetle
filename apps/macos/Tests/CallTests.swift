import XCTest

/// Sending a call to another device, and video in one: what Beetle says of them, read and put into words.
final class CallTests: XCTestCase {
    private let offer = JSON.of([
        "ringid": "ring_1", "with": JSON.of(["id": "c:ana", "name": "Ana Ruiz"]), "video": true, "expires_in_ms": 42_000,
        "from": JSON.of(["id": "d1", "name": "iPhone 17", "platform": "ios", "app": "Beetle"]), "to": JSON.of(["id": "d2", "name": "MacBook Pro", "platform": "macos", "app": "Beetle"]),
    ])

    func testAnOfferIsReadAndSaid() {
        let o = CallOffer(offer)
        XCTAssertEqual(o.ringid, "ring_1"); XCTAssertTrue(o.video); XCTAssertEqual(o.expiresInMs, 42_000)
        XCTAssertEqual(o.from.shape, .phone); XCTAssertEqual(o.to.shape, .laptop)
        // Never shown longer than the minute Ring gives it.
        XCTAssertEqual(CallOffer(offer.merging(.of(["expires_in_ms": 900_000]))).expiresInMs, 60_000)
        XCTAssertEqual(CallOfferEnd.words("declined", "iPad"), "Not taken on iPad.")
        XCTAssertEqual(CallOfferEnd.words("expired", "iPad"), "No answer on iPad.")
        for quiet in ["taken", "withdrawn", "ended", "replaced", nil] { XCTAssertNil(CallOfferEnd.words(quiet, "iPad")) }
    }

    func testDevicesAreToldApart() {
        let ring = CallDevice(.of(["id": "a", "name": "MacBook Pro", "platform": "macos", "app": "Ring", "reachable": true]))
        XCTAssertEqual(ring.label, "MacBook Pro (Ring)"); XCTAssertTrue(ring.reachable)
        XCTAssertEqual(CallDevice(.of(["id": "b", "name": "", "platform": "windows"])).label, "Another device")
        XCTAssertFalse(CallDevice(.of(["id": "b"])).reachable, "one that says nothing of it can't be asked")
        XCTAssertEqual(CallDevice(.of(["name": "Galaxy Tab S9", "platform": "android"])).shape, .tablet)
        XCTAssertEqual(CallDevice(.of(["name": "Chrome", "platform": "web"])).shape, .web)
    }

    func testARingWithoutVideoSaysNothingOfIt() {
        XCTAssertNil(RingCall(.of(["ringid": "r", "state": "active"])).video)
        XCTAssertEqual(RingCall(.of(["ringid": "r", "state": "active", "video": false])).video, false)
        let c = RingCall(.of(["ringid": "r", "state": "active", "video": true, "participants": JSON.array([.of(["account": JSON.of(["id": "c:ana", "uuid": "u1"]), "state": "joined", "media_identity": "carbon:u1:d9"])])]))
        XCTAssertEqual(c.participants.first?.media, "carbon:u1:d9")
    }

    func testTheCameraWaitsForThePersonWhenASiliconPicksUpFirst() {
        func rung(_ id: String, _ kind: String, _ state: String) -> JSON { .of(["to": JSON.of(["id": id, "kind": kind]), "state": state]) }
        func call(_ state: String, _ bo: String, video: Bool? = true) -> RingCall {
            RingCall(.of(["ringid": "ring_1", "state": state, "video": video, "invitations": JSON.array([rung("si:scout", "silicon", "accepted"), rung("c:bo", "carbon", bo)])]))
        }
        let scout = Who(.of(["id": "si:scout", "kind": "silicon", "name": "Scout"])), bo = Who(.of(["id": "c:bo", "kind": "carbon", "name": "Bo"]))
        XCTAssertTrue(scout.isSilicon); XCTAssertFalse(bo.isSilicon)
        XCTAssertTrue(call("ringing", "ringing").hasEyes(on: [], calling: true))
        XCTAssertFalse(call("ringing", "ringing").hasEyes(on: [], calling: false))
        XCTAssertTrue(call("active", "ringing").hasEyes(on: [scout], calling: true))
        XCTAssertFalse(call("active", "ringing").hasEyes(on: [scout], calling: false))
        XCTAssertFalse(call("active", "declined").hasEyes(on: [scout], calling: true))
        XCTAssertTrue(call("active", "accepted").hasEyes(on: [scout, bo], calling: false))
        XCTAssertFalse(call("voicemail", "missed").hasEyes(on: [bo], calling: true))
        XCTAssertFalse(call("active", "accepted", video: nil).hasEyes(on: [bo], calling: true))
    }

    func testACallMovedHereIsAsItWas() {
        let p = PlacedCall(.of(["call": JSON.of(["ringid": "r"]), "handoff": JSON.of(["from": JSON.of(["name": "iPhone 17"]), "muted": true, "camera": true])]))
        XCTAssertEqual(p.handoff?.from, "iPhone 17"); XCTAssertEqual(p.handoff?.muted, true); XCTAssertEqual(p.handoff?.camera, true)
        XCTAssertNil(PlacedCall(.of(["call": JSON.of(["ringid": "r"])])).handoff)
    }

    func testACallElsewhereIsOfferedUntilItIsPutAside() {
        let on = [OnCall(.of(["ringid": "r1", "state": "active", "client": "me", "with": JSON.of(["id": "c:ana"])])),
                  OnCall(.of(["ringid": "r2", "state": "active", "client": "phone", "video": true, "here": true, "with": JSON.of(["id": "c:bo"]), "device": JSON.of(["name": "iPhone 17"])]))]
        XCTAssertEqual(OnCall.offered(on, client: "me", left: [])?.ringid, "r2")
        XCTAssertNil(OnCall.offered(on, client: "me", left: ["r2"]))
        XCTAssertTrue(on[1].here); XCTAssertTrue(on[1].video); XCTAssertFalse(on[0].here)
    }

    func testTilesComeOutEven() {
        let wide = CGSize(width: 800, height: 480), tall = CGSize(width: 460, height: 700), big = CGSize(width: 1400, height: 900)
        XCTAssertEqual(CallTiles.across(1, wide), 1); XCTAssertEqual(CallTiles.across(2, wide), 2); XCTAssertEqual(CallTiles.across(2, tall), 1)
        XCTAssertEqual(CallTiles.across(4, wide), 2); XCTAssertEqual(CallTiles.across(4, big), 2); XCTAssertEqual(CallTiles.across(9, big), 3)
        for n in 1...30 { XCTAssertTrue((1...n).contains(CallTiles.across(n, wide))) }
    }

    func testAnUprightPictureShowsWholeInAWideWindow() {
        XCTAssertTrue(CallTiles.fills(CGSize(width: 1280, height: 720), CGSize(width: 800, height: 520)))
        XCTAssertFalse(CallTiles.fills(CGSize(width: 720, height: 1280), CGSize(width: 800, height: 520)))
        XCTAssertTrue(CallTiles.fills(CGSize(width: 720, height: 1280), CGSize(width: 146, height: 260)))
    }
}
