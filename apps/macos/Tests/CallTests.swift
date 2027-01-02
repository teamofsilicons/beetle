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

    func testASharedScreenKeepsItsShapeAndIsNeverMadeLarger() {
        func fits(_ w: CGFloat, _ h: CGFloat, _ scale: CGFloat) -> CGSize { CallTiles.screen(CGSize(width: w, height: h), scale) }
        XCTAssertEqual(fits(1920, 1080, 2), CGSize(width: 1920, height: 1080))
        XCTAssertEqual(fits(1512, 982, 2), CGSize(width: 1662, height: 1080))
        XCTAssertEqual(fits(600, 900, 2), CGSize(width: 720, height: 1080))
        XCTAssertEqual(fits(301, 203, 1), CGSize(width: 300, height: 202), "even on both sides, and no larger than it is")
        XCTAssertEqual(fits(0, 0, 2), CallTiles.most)
    }

    func testAnUprightPictureShowsWholeInAWideWindow() {
        XCTAssertTrue(CallTiles.fills(CGSize(width: 1280, height: 720), CGSize(width: 800, height: 520)))
        XCTAssertFalse(CallTiles.fills(CGSize(width: 720, height: 1280), CGSize(width: 800, height: 520)))
        XCTAssertTrue(CallTiles.fills(CGSize(width: 720, height: 1280), CGSize(width: 146, height: 260)))
    }

    // ---------- silicons see video: only with a yes to today's notice ----------

    private func shelf() -> Shelf { Shelf(FileManager.default.temporaryDirectory.appendingPathComponent("beetle-notice-\(UUID().uuidString).json")) }
    /// The three requests that hand back a way into a call, joining again and moving it here both.
    private func asks(_ kept: Shelf, _ account: String?) -> [String: CallWays.Ask] {
        let w = CallWays(client: "me", name: "Mac", agreed: CallYes(kept: kept, account: account).agreed)
        return ["place": w.place("/api/silicons/scout", key: "k1", video: true), "place with sound": w.place("/api/chats/7", key: "k2", video: false),
                "answer": w.answer("ring_1", invitation: "inv_1"), "join again": w.media("ring_1"), "move here": w.media("ring_1", take: true)]
    }
    private func says(_ kept: Shelf, _ account: String?, _ word: JSON, _ why: String, line: UInt = #line) {
        for (what, a) in asks(kept, account) { XCTAssertEqual(a.body["silicon_video"], word, "\(what), \(why)", line: line) }
    }

    func testSiliconsAreLetToSeeOnlyWithAYesToTodaysNotice() {
        let kept = shelf()
        says(kept, "c:ana", .null, "nothing agreed to")
        kept.set(true, forKey: "recording_consent")
        says(kept, "c:ana", .null, "only the notice before agreed to")
        for odd in [JSON.number(3), .bool(true), ["c:ana": true], ["c:ana": 1], ["c:ana": 2], ["c:ana": 4], ["": 3]] {
            kept["call_notice"] = odd
            says(kept, "c:ana", .null, "kept: \(odd.text)")
            says(kept, "", .null, "nobody is known"); says(kept, nil, .null, "nobody is signed in")
        }
        CallYes(kept: kept, account: nil).agree()
        says(kept, "c:ana", .null, "a yes of nobody")
        CallYes(kept: kept, account: "c:bo").agree()
        says(kept, "c:bo", true, "agreed")
        says(kept, "c:ana", .null, "another account agreed")
        CallYes(kept: kept, account: "c:ana").agree()
        says(kept, "c:ana", true, "agreed"); says(kept, "c:bo", true, "still agreed")
        XCTAssertEqual(kept.bool(forKey: "recording_consent"), true, "the yes to the one before stays as it was")
    }

    func testAYesIsKeptAndTheNoticeBeforeIsKnown() {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("beetle-notice-\(UUID().uuidString).json")
        CallYes(kept: Shelf(file), account: "c:ana").agree()
        let later = CallYes(kept: Shelf(file), account: "c:ana")
        XCTAssertTrue(later.agreed); XCTAssertFalse(later.agreedBefore)
        XCTAssertFalse(CallYes(kept: Shelf(file), account: "c:bo").agreed)
        let old = shelf(); old.set(true, forKey: "recording_consent")
        XCTAssertTrue(CallYes(kept: old, account: "c:ana").agreedBefore); XCTAssertFalse(CallYes(kept: old, account: "c:ana").agreed)
        let second = shelf(); second["call_notice"] = ["c:ana": 2]
        XCTAssertTrue(CallYes(kept: second, account: "c:ana").agreedBefore, "the one that said nothing of a shared screen"); XCTAssertFalse(CallYes(kept: second, account: "c:bo").agreedBefore)
    }

    func testTheRestOfWhatIsAskedIsAsItWas() {
        let all = asks(shelf(), "c:ana")
        XCTAssertEqual(all["place"], .init(path: "/api/silicons/scout/call", body: ["client": "me", "name": "Mac", "key": "k1", "video": true]))
        XCTAssertEqual(all["place with sound"], .init(path: "/api/chats/7/call", body: ["client": "me", "name": "Mac", "key": "k2"]))
        XCTAssertEqual(all["answer"], .init(path: "/api/calls/ring_1/answer", body: ["client": "me", "name": "Mac", "invitation": "inv_1"]))
        XCTAssertEqual(all["join again"], .init(path: "/api/calls/ring_1/media", body: ["client": "me", "name": "Mac"]))
        XCTAssertEqual(all["move here"], .init(path: "/api/calls/ring_1/media", body: ["client": "me", "name": "Mac", "take": true]))
    }

    func testTheVideoButtonComesAndGoesWithWhatBeetleSays() {
        XCTAssertEqual(CallChoice.path("/api/silicons/scout"), "/api/silicons/scout/call?silicon_video=1")
        XCTAssertTrue(CallChoice(["available": true, "video": true]).video)
        XCTAssertFalse(CallChoice(["available": true]).video)
        XCTAssertFalse(CallChoice(["available": false, "video": true]).video)
        XCTAssertFalse(CallChoice(.null).available)
    }

    func testTheLineFollowsTheNewestGrant() {
        let scout = Who(id: "si:scout", name: "Scout"), ana = Who(id: "si:ana", name: "Ana"), bo = Who(id: "c:bo", name: "Bo")
        func line(_ grant: JSON, _ who: [Who]) -> String? { CallWords.sight(who, see: MediaGrant(grant).siliconVideo) }
        XCTAssertEqual(line(["silicon_video": true], [scout]), "Scout can see your video")
        XCTAssertEqual(line(["silicon_video": false], [scout]), "Scout can’t see your video")
        XCTAssertEqual(line(["url": "wss://ring"], [scout]), "Scout can’t see your video", "an older Ring says nothing of it")
        XCTAssertEqual(line(["silicon_video": true], [scout, ana]), "Scout and Ana can see your video")
        XCTAssertNil(line(["silicon_video": true], []))
        let c = RingCall(.of(["state": "active", "invitations": JSON.array([.of(["to": JSON.of(["id": "si:ana", "display_name": "Ana"]), "state": "ringing"]), .of(["to": JSON.of(["id": "si:max"]), "state": "declined"])])]))
        XCTAssertEqual(c.silicons(on: [scout, bo]).map(\.id), ["si:scout", "si:ana"], "one still rung is named before it picks up")
    }

    func testTheCameraWithASiliconAloneFollowsTheGrant() {
        let scout = Who(id: "si:scout", name: "Scout"), bo = Who(id: "c:bo", name: "Bo")
        func call(_ state: String, _ to: String = "ringing", video: Bool? = false) -> RingCall {
            RingCall(.of(["ringid": "ring_1", "state": state, "video": video, "invitations": JSON.array([.of(["to": JSON.of(["id": "si:scout", "kind": "silicon"]), "state": to])])]))
        }
        for see in [true, false] {
            XCTAssertEqual(call("active", "accepted").hasEyes(on: [scout], calling: false, silicons: see), see)
            XCTAssertEqual(call("active", "accepted", video: true).hasEyes(on: [scout], calling: true, silicons: see), see)
            XCTAssertEqual(call("ringing").hasEyes(on: [], calling: true, silicons: see), see, "placed with video, and still rung")
            XCTAssertTrue(call("active", "accepted").hasEyes(on: [scout, bo], calling: false, silicons: see), "with a person on it, as before")
            XCTAssertFalse(call("voicemail").hasEyes(on: [], calling: true, silicons: see))
            XCTAssertFalse(call("active", "accepted", video: nil).hasEyes(on: [scout], calling: true, silicons: see), "a Ring without video")
        }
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
