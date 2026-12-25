import SwiftUI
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

    // ---------- joining again, and what the person does meanwhile ----------

    /// The room before, which takes its time to be let go of.
    @MainActor private final class OldRoom {
        let turn = CallTurn()
        private var waits: [CheckedContinuation<Void, Never>] = []
        var isWaiting: Bool { !waits.isEmpty }
        func leave() async { turn.out(); await withCheckedContinuation { waits.append($0) } }
        func gone() { let w = waits; waits = []; w.forEach { $0.resume() } }
        func waiting() async { while !isWaiting { await Task.yield() } }
    }

    @MainActor func testAJoinGoesOnWhenNothingHappensMeanwhile() async throws {
        let r = OldRoom()
        let join = Task { try await r.turn.join(muted: true) { await r.leave() } }
        await r.waiting(); r.gone()
        try await join.value
        XCTAssertTrue(r.turn.muted)
    }

    @MainActor func testHangingUpWhileTheOldRoomIsLetGoOfEndsTheJoin() async {
        let r = OldRoom()
        let join = Task { try await r.turn.join(muted: false) { await r.leave() } }
        await r.waiting()
        r.turn.out()
        r.gone()
        do { try await join.value; XCTFail("the microphone would go into a call that is over") } catch { XCTAssertTrue(error is CancellationError) }
    }

    @MainActor func testOnlyTheLastOfTwoJoinsGoesOn() async throws {
        let r = OldRoom()
        let old = Task { try await r.turn.join(muted: false) { await r.leave() } }
        await r.waiting()
        // Another call is answered: it finds nothing left to wait for.
        try await r.turn.join(muted: true) { r.turn.out() }
        r.gone()
        do { try await old.value; XCTFail("two calls would be joined") } catch { XCTAssertTrue(error is CancellationError) }
        XCTAssertTrue(r.turn.muted, "as the call that is on has it")
    }

    @MainActor func testMutingWhileTheOldRoomIsLetGoOfStands() async throws {
        let r = OldRoom()
        let join = Task { try await r.turn.join(muted: false) { await r.leave() } }
        await r.waiting()
        r.turn.muted = true
        r.gone()
        try await join.value
        XCTAssertTrue(r.turn.muted)
    }

    @MainActor func testAWayInCountsOnlyWhileItsCallIsOn() async throws {
        // As Calls counts them: each call has its number, and one that is hung up or followed by another is not on.
        var on = 1, asked = 0
        let ring: @MainActor (@escaping @MainActor () -> Void) async throws -> String = { meanwhile in
            try await CallTurn.asked(while: { on == 1 }) { asked += 1; await Task.yield(); meanwhile(); return "a way in" }
        }
        let got = try await ring {}
        XCTAssertEqual(got, "a way in")
        for what in ["hung up": 0, "another answered": 2] {
            on = 1
            do { _ = try await ring { on = what.value }; XCTFail(what.key) } catch { XCTAssertTrue(error is CancellationError, what.key) }
        }
        XCTAssertEqual(asked, 3)
    }

    // ---------- what is around a face ----------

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
            let w = widths(Shapes.AvatarRim(out: out).path(in: face))
            XCTAssertGreaterThan(w.count, 90)
            XCTAssertLessThan((w.max() ?? 99) - (w.min() ?? 0), 0.6, "\(out)")
            XCTAssertEqual(w.min() ?? 0, out, accuracy: 0.6)
        }
        // The same shape, only bigger, is not.
        let bigger = widths(Shapes.avatar.path(in: face.insetBy(dx: -16, dy: -16)))
        XCTAssertGreaterThan((bigger.max() ?? 0) - (bigger.min() ?? 0), 2)
    }
}
