import SwiftUI
import UserNotifications
import XCTest
@testable import Beetle

/// Sending a call to another device, and video in one: what Beetle says of them, read and put into words.
@MainActor
final class CallVideoTests: XCTestCase {
    private let offer = JSON.of([
        "ringid": "ring_1", "with": JSON.of(["id": "c:ana", "name": "Ana Ruiz"]), "video": true, "expires_in_ms": 42_000,
        "from": JSON.of(["id": "d1", "name": "MacBook Pro", "platform": "macos", "app": "Beetle"]), "to": JSON.of(["id": "d2", "name": "iPhone 17e", "platform": "ios", "app": "Beetle"]),
    ])

    func testAnOfferIsReadAndSaid() {
        let o = CallOffer(offer)
        XCTAssertEqual(o.ringid, "ring_1"); XCTAssertTrue(o.video); XCTAssertEqual(o.expiresInMs, 42_000)
        XCTAssertEqual(o.from.shape, .laptop); XCTAssertEqual(o.to.shape, .phone)
        let e = CallElsewhere(o)
        XCTAssertEqual(e.title, "Ana Ruiz"); XCTAssertEqual(e.device, "MacBook Pro")
        // Never shown longer than the minute Ring gives it.
        XCTAssertEqual(CallOffer(offer.merging(.of(["expires_in_ms": 900_000]))).expiresInMs, 60_000)
        XCTAssertEqual(CallOfferEnd.words("declined", "iPad"), "Not taken on iPad.")
        XCTAssertEqual(CallOfferEnd.words("expired", "iPad"), "No answer on iPad.")
        for quiet in ["taken", "withdrawn", "ended", "replaced", nil] { XCTAssertNil(CallOfferEnd.words(quiet, "iPad")) }
    }

    func testTheNotificationSaysWhoItIsWithAndHasTwoAnswers() {
        let c = NotifyKit.call(UNMutableNotificationContent(), CallOffer(offer))
        XCTAssertEqual(c.title, "Take your call here?")
        XCTAssertEqual(c.body, "Video call with Ana Ruiz, on MacBook Pro")
        XCTAssertEqual(c.threadIdentifier, "call-ring_1")
        let category = NotifyKit.categories().first { $0.identifier == c.categoryIdentifier }
        XCTAssertEqual(category?.actions.map(\.title), ["Take", "Not here"])
        XCTAssertTrue(category?.actions.first?.options.contains(.foreground) == true, "the microphone starts only in an app that is open")
    }

    func testDevicesAreToldApart() {
        let ring = CallDevice(.of(["id": "a", "name": "iPhone 17e", "platform": "ios", "app": "Ring", "reachable": true]))
        XCTAssertEqual(ring.label, "iPhone 17e (Ring)")
        XCTAssertEqual(CallDevice(.of(["id": "b", "name": "", "platform": "windows"])).label, "Another device")
        XCTAssertEqual(CallDevice(.of(["name": "Galaxy Tab S9", "platform": "android"])).shape, .tablet)
        XCTAssertEqual(CallDevice(.of(["name": "Chrome", "platform": "web"])).shape, .web)
    }

    func testARingWithoutVideoSaysNothingOfIt() {
        XCTAssertNil(RingCall(.of(["ringid": "r", "state": "active"])).video)
        XCTAssertEqual(RingCall(.of(["ringid": "r", "state": "active", "video": false])).video, false)
        let c = RingCall(.of(["ringid": "r", "state": "active", "video": true, "participants": JSON.array([.of(["account": JSON.of(["id": "c:ana", "uuid": "u1"]), "state": "joined", "media_identity": "carbon:u1:d9"])])]))
        XCTAssertEqual(c.participants.first?.media, "carbon:u1:d9")
        let p = PlacedCall(.of(["call": JSON.of(["ringid": "r"]), "handoff": JSON.of(["from": JSON.of(["name": "MacBook Pro"]), "muted": true, "camera": true])]))
        XCTAssertEqual(p.handoff?.from, "MacBook Pro"); XCTAssertEqual(p.handoff?.muted, true); XCTAssertEqual(p.handoff?.camera, true)
        XCTAssertNil(PlacedCall(.of(["call": JSON.of(["ringid": "r"])])).handoff)
    }

    func testAVideoCallComingInSaysSo() {
        func ring(_ more: KeyValuePairs<String, Any?>) -> Ringing { Ringing(JSON.of(["ringid": "r", "from": JSON.of(["id": "c:ana", "name": "Ana"])]).merging(JSON.of(more))) }
        XCTAssertEqual(Calls.wordsFor(ring(["video": true])), "Video call")
        XCTAssertEqual(Calls.wordsFor(ring([:])), "Calling…")
        XCTAssertEqual(Calls.wordsFor(ring(["video": true, "group": true, "others": JSON.array([.of(["id": "c:bo", "name": "Bo Chen"])])])), "Group video call with Bo")
    }

    func testTilesComeOutEven() {
        let phone = CGSize(width: 390, height: 700), side = CGSize(width: 800, height: 380), pad = CGSize(width: 1180, height: 760)
        XCTAssertEqual(CallPictures.across(2, phone), 1); XCTAssertEqual(CallPictures.across(2, side), 2); XCTAssertEqual(CallPictures.across(4, phone), 2)
        XCTAssertEqual(CallPictures.across(3, side), 3); XCTAssertEqual(CallPictures.across(4, pad), 2); XCTAssertEqual(CallPictures.across(9, pad), 3)
        // A minimised call stays whole on the screen, in whichever corner.
        for x in [0.0, 1.0] { for y in [0.0, 1.0] { XCTAssertTrue(CGRect(origin: .zero, size: phone).contains(CallStage.tile(in: phone, UnitPoint(x: x, y: y)))) } }
    }
}

/// A silicon sees a carbon's camera only with that carbon's own yes to the call notice as it reads today: what is asked
/// of Beetle with it and without, and what the call shows. (The room of a call here turns everybody away, so the call is
/// joined again and again, each time with a new grant.)
@MainActor
final class SiliconVideoTests: XCTestCase {
    private var server: LocalServer!
    private var calls: Calls { Beetle.calls }
    /// What Beetle answers: whether a chat can be called with video, and whether silicons see by the next grant.
    private var video = true, sees = true
    private var others = [SiliconVideoTests.scout]
    private var oldYes = false

    private static let scout = JSON.of(["id": "si:scout", "uuid": "u-scout", "kind": "silicon", "display_name": "Scout"])
    private static let ana = JSON.of(["id": "c:ana", "uuid": "u-ana", "kind": "carbon", "display_name": "Ana"])
    private let who = Who(id: "si:scout", name: "Scout", kind: "silicon")

    override func setUp() async throws {
        server = try await LocalServer()
        server.answer = { [weak self] a in self?.says(a) ?? (404, "{}") }
        UserDefaults.standard.set(server.url, forKey: "beetle_url")
        Calls.noMic = true
        Beetle.foreground = true
        oldYes = Beetle.prefs.recordingConsent
        Beetle.prefs.recordingConsent = false
        for a in ["c:one", "c:two"] { signIn(a); Beetle.prefs.agreeToCalls(Beetle.store.owner, false) }
        signIn("c:one")
    }

    override func tearDown() async throws {
        calls.notNow()
        try await over()
        for a in ["c:one", "c:two"] { signIn(a); Beetle.prefs.agreeToCalls(Beetle.store.owner, false) }
        Beetle.prefs.recordingConsent = oldYes
        Calls.noMic = false
        server.close()
        UserDefaults.standard.removeObject(forKey: "beetle_url")
    }

    private func signIn(_ account: String) { Beetle.repo.adopt(SignIn(base: server.url, sid: "none", accountId: account)) }

    private func says(_ a: LocalServer.Asked) -> (Int, String)? {
        if a.path.hasPrefix("/rtc") { return (401, "{}") }
        let me = JSON.of(["id": Beetle.store.owner?.accountId, "uuid": "u-me", "kind": "carbon", "display_name": "Me"])
        let call = JSON.of([
            "ringid": "ring_1", "state": "active", "video": true, "created_by": me,
            "participants": JSON.array(([me] + others).map { .of(["account": $0, "state": "joined"]) }),
            "invitations": JSON.array(others.map { .of(["invitation_id": "inv", "to": $0, "state": "accepted"]) }),
        ])
        if a.path.contains("/call?") { return (200, JSON.of(["available": true, "video": video ? true : nil]).text) }
        if a.method == "POST", ["/call", "/answer", "/media"].contains(where: a.path.hasSuffix) {
            return (200, JSON.of(["call": call, "media": JSON.of(["url": "ws://127.0.0.1:\(server.port)", "token": "none", "silicon_video": sees])]).text)
        }
        if a.path.hasPrefix("/api/calls/ring_1") { return (200, JSON.of(["call": call]).text) }
        return (404, "{}")
    }

    /// The requests that hand back a grant, oldest first: each with whether it said that silicons may see.
    private var grants: [String] {
        server.asked.filter { a in a.method == "POST" && ["/call", "/answer", "/media"].contains(where: a.path.hasSuffix) }.map { a in
            let what = a.body.b("take") ? "move" : String(a.path.split(separator: "/").last ?? "")
            return "\(what) \(a.body["silicon_video"].isNull ? "without" : a.body.b("silicon_video") ? "with" : "?")"
        }
    }

    private func until(_ what: String, file: StaticString = #filePath, line: UInt = #line, _ ok: () -> Bool) async throws {
        let end = Date().addingTimeInterval(15)
        while !ok() {
            if Date() > end { XCTFail("still not: \(what)", file: file, line: line); throw CancellationError() }
            try await Task.sleep(for: .milliseconds(50))
        }
    }

    private func over() async throws {
        if calls.busy { calls.end() }
        try await until("the call is away") { self.calls.now == nil }
    }

    private func place(video: Bool = false) { calls.place(key: "s:scout", title: "Scout", who: who, group: false, video: video) }
    private func ring() -> Ringing { Ringing(.of(["ringid": "ring_1", "invitation": "inv", "from": JSON.of(["id": "si:scout", "name": "Scout", "kind": "silicon"])])) }
    /// The call is joined again with a new grant.
    private func again() async throws {
        let n = grants.count
        try await until("a new grant") { self.calls.media.onLost?(); return self.grants.count > n && self.calls.siliconsSee == self.sees }
    }
    /// Answered on the system's call screen, where nothing can be asked.
    private func answeredThere() async throws {
        let n = grants.count
        calls.systemRings(ring())
        XCTAssertTrue(calls.systemAnswered(Calls.uuid(for: "ring_1")))
        try await until("answered") { self.grants.count > n }
    }

    func testTheNoticeIsTheOneThatWasAgreedTo() {
        // Changed words are another notice: they need another number, and everybody is asked again.
        XCTAssertEqual(CallNotice.version, 2)
        XCTAssertEqual(CallNotice.words, [
            "Silicon Ring records and transcribes every call. Everyone on it can play it back and read the transcript. Video is not recorded.",
            "Deepgram transcribes what is said. When a silicon is on the call, OpenAI hears it, and sees your video while your camera is on.",
        ])
        XCTAssertEqual(CallNotice.changed, "This has changed: silicons can now see video on calls.")
    }

    func testNothingIsPlacedAnsweredOrMovedBeforeAYes() async throws {
        let move = CallOffer(.of(["ringid": "ring_1", "with": JSON.of(["id": "si:scout", "name": "Scout"]), "from": JSON.of(["name": "Mac"]), "expires_in_ms": 60_000]))
        for old in [false, true] {
            Beetle.prefs.recordingConsent = old
            place(video: true)
            guard case .notice(.place) = calls.card else { return XCTFail("the notice, placing") }
            calls.notNow()
            calls.systemRings(ring())
            calls.answer(ring())
            guard case .notice(.answer) = calls.card else { return XCTFail("the notice, answering") }
            calls.notNow()
            XCTAssertEqual(calls.ringing.map(\.ringid), ["ring_1"], "it keeps ringing")
            calls.gone("ring_1")
            calls.offerCame(move, here: true)
            calls.takeOffer()
            guard case .notice(.move) = calls.card else { return XCTFail("the notice, moving") }
            calls.notNow()
        }
        XCTAssertFalse(calls.busy)
        XCTAssertEqual(grants, [])
        XCTAssertTrue(Beetle.prefs.recordingConsent, "the old yes is kept")
    }

    func testWithoutTodaysYesTheWordIsNeverSent() async throws {
        XCTAssertTrue(Calls.ways.media("r1").body["silicon_video"].isNull)
        // No yes at all, answered on the system's screen: on, and unheard.
        try await answeredThere()
        XCTAssertTrue(calls.held)
        try await over()
        // The old yes: heard as before, and not seen. Joining again says no more than answering did.
        Beetle.prefs.recordingConsent = true
        sees = false
        try await answeredThere()
        XCTAssertFalse(calls.held)
        try await again()
        try await over()
        // Another account's yes on this very phone.
        Beetle.prefs.agreeToCalls(Beetle.store.owner)
        XCTAssertTrue(Calls.agreed)
        signIn("c:two")
        XCTAssertFalse(Calls.agreed)
        try await answeredThere()
        try await over()
        place()
        guard case .notice = calls.card else { return XCTFail("asked itself") }
        calls.notNow()
        XCTAssertEqual(Set(grants), ["answer without", "media without"])
        signIn("c:one")
        XCTAssertTrue(Calls.agreed, "the first one is not asked again")
    }

    func testWithTodaysYesTheWordGoesWithEveryGrant() async throws {
        place()
        XCTAssertEqual(grants, [])
        calls.agree()
        XCTAssertTrue(Calls.agreed)
        try await until("placed") { self.grants.first == "call with" }
        try await again()
        try await again()
        try await over()
        calls.systemRings(ring())
        calls.answer(ring())
        try await until("answered") { self.grants.contains("answer with") }
        try await over()
        try await answeredThere()
        try await over()
        calls.offerCame(CallOffer(.of(["ringid": "ring_1", "with": JSON.of(["id": "si:scout", "name": "Scout"]), "from": JSON.of(["name": "Mac"]), "expires_in_ms": 60_000])), here: true)
        calls.takeOffer()
        try await until("moved here") { self.grants.contains("move with") }
        XCTAssertEqual(Set(grants), ["call with", "answer with", "media with", "move with"], "the first time and every time after")
    }

    func testTheButtonForASiliconComesAndGoesWithWhatBeetleSays() async throws {
        await calls.askVideo("s:scout")
        XCTAssertTrue(calls.videoChats.contains("s:scout"), "asked whether or not they agreed yet")
        XCTAssertTrue(server.asked.contains { $0.path == "/api/silicons/scout/call?silicon_video=1" })
        video = false
        await calls.askVideo("s:scout")
        XCTAssertFalse(calls.videoChats.contains("s:scout"))
        XCTAssertEqual(grants, [])
    }

    func testTheCameraButtonWithOnlyASiliconFollowsTheGrant() async throws {
        Beetle.prefs.agreeToCalls(Beetle.store.owner)
        place()
        try await until("Scout sees: it is there") { self.calls.now?.canVideo == true }
        XCTAssertFalse(calls.camera, "and off until it is pressed")
        XCTAssertNil(calls.sight)
        sees = false
        try await again()
        try await until("Scout sees no longer: it is gone") { self.calls.now?.canVideo == false }
        try await over()
        // Placed with video, and the grant says no: the camera goes off again.
        place(video: true)
        XCTAssertTrue(calls.camera)
        try await until("placed") { self.calls.now?.ringid != nil }
        XCTAssertFalse(calls.camera)
        XCTAssertEqual(calls.now?.canVideo, false)
    }

    func testTheLineFollowsTheNewestGrant() async throws {
        Beetle.prefs.agreeToCalls(Beetle.store.owner)
        place(video: true)
        try await until("said with the camera") { self.calls.sight == "Scout can see your video" }
        try await over()
        // With a person on it too, the camera stays whatever silicons see.
        others = [Self.ana, Self.scout, .of(["id": "si:wren", "uuid": "u-wren", "kind": "silicon", "display_name": "Wren"])]
        place(video: true)
        try await until("both") { self.calls.sight == "Scout and Wren can see your video" }
        sees = false
        try await again()
        XCTAssertEqual(calls.sight, "Scout and Wren can’t see your video")
        sees = true
        try await again()
        XCTAssertEqual(calls.sight, "Scout and Wren can see your video")
        calls.setCamera(false)
        XCTAssertNil(calls.sight, "nobody's camera is on")
        XCTAssertEqual(calls.now?.canVideo, true)
    }

    func testAnOlderRingSaysNothingOfIt() {
        XCTAssertFalse(MediaGrant(.of(["url": "wss://x", "token": "t"])).siliconVideo)
        XCTAssertTrue(MediaGrant(.of(["url": "wss://x", "token": "t", "silicon_video": true])).siliconVideo)
    }
}

/// Words follow the reader's text size while a screen is open.
@MainActor
final class TextSizeTests: XCTestCase {
    private struct Page: View {
        var body: some View {
            VStack(alignment: .leading, spacing: 0) {
                Text("One line").type(Txt.body)
                Text("Another", Txt.body)
            }
            .fixedSize()
        }
    }

    func testAnOpenScreenIsDrawnAgainAtTheNewSizeAndBack() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let host = UIHostingController(rootView: Page())
        host.safeAreaRegions = []
        let window = UIWindow(windowScene: scene)
        window.rootViewController = host
        window.isHidden = false
        let was = TextSize.shared.now
        defer { TextSize.shared.set(was); window.isHidden = true; window.rootViewController = nil }
        // What iOS does when the setting changes: the screen's traits, and the word that it did.
        func height(_ size: UIContentSizeCategory) async -> CGFloat {
            window.traitOverrides.preferredContentSizeCategory = size
            NotificationCenter.default.post(name: UIContentSizeCategory.didChangeNotification, object: nil, userInfo: [UIContentSizeCategory.newValueUserInfoKey: size])
            try? await Task.sleep(for: .milliseconds(250))
            window.layoutIfNeeded()
            return host.sizeThatFits(in: CGSize(width: 1000, height: 1000)).height
        }
        let small = await height(.large), big = await height(.accessibilityExtraExtraExtraLarge), again = await height(.large)
        XCTAssertGreaterThan(big, small * 1.4, "both lines grow, the one made of Text alone too")
        XCTAssertEqual(again, small, accuracy: 0.5)
    }

    func testEachFontIsMadeOnce() {
        let style = Txt.bubble.weight(650)
        XCTAssertTrue(style.uiFont(at: .large) === style.uiFont(at: .large))
        XCTAssertGreaterThan(style.uiFont(at: .accessibilityLarge).pointSize, style.uiFont(at: .large).pointSize)
        XCTAssertEqual(style.uiFont(at: .accessibilityExtraExtraExtraLarge).pointSize, 16 * 1.6, accuracy: 0.6)
        func took(_ work: () -> Void) -> Double { let t = CACurrentMediaTime(); work(); return (CACurrentMediaTime() - t) * 1000 }
        let anew = took { for _ in 0..<2000 { _ = TypeFonts.make(.init(size: 16, weight: 400, mono: false, style: .body, reader: .large)) } }
        let kept = took { for _ in 0..<2000 { _ = Txt.bubble.uiFont() } }
        print("fonts for 2000 lines: made anew \(anew) ms, kept \(kept) ms")
        XCTAssertLessThan(kept, anew)
    }
}
