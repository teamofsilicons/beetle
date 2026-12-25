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
