import PhotosUI
import UserNotifications
import XCTest
@testable import Beetle

/// More than one window on an iPad: what each one's going behind, or being closed, does to a chat, a call and what
/// silicons ask. Beetle is out of reach here (nothing listens at that address).
@MainActor
final class WindowsTests: XCTestCase {
    private var repo: Repo { Beetle.repo }

    override func setUp() async throws {
        UserDefaults.standard.set("http://127.0.0.1:9", forKey: "beetle-backend-url")
        repo.adopt(SignIn(base: "http://127.0.0.1:9", sid: "none", accountId: "c:windows"))
        Beetle.foreground = true
    }

    override func tearDown() async throws {
        Windows.pretendMainShows = nil
        repo.focus(nil, cid: nil)
        UserDefaults.standard.removeObject(forKey: "beetle-backend-url")
    }

    // ---------- a chat ----------

    func testAChatIsLookedAtOnlyWhereItsWindowIsInFront() {
        let x = ChatModel.of("c:x"), y = ChatModel.of("c:y")
        let main = ChatPageMark(), own = ChatPageMark(), other = ChatPageMark()
        x.start(own)
        XCTAssertTrue(repo.showing("c:x"))
        x.hid(own)
        XCTAssertFalse(repo.showing("c:x"), "its window went behind")

        // Another chat opened and left in the window in front does not bring it back.
        y.start(other)
        y.stop(other)
        XCTAssertFalse(repo.showing("c:x"))
        XCTAssertFalse(repo.showing("c:y"))
        x.resumed(own)
        XCTAssertTrue(repo.showing("c:x"), "in front again")

        // The same chat beside the list and in its own window: one of the two in front is enough.
        x.start(main)
        x.hid(main)
        XCTAssertTrue(repo.showing("c:x"))
        x.hid(own)
        XCTAssertFalse(repo.showing("c:x"))
        x.resumed(main)
        x.stop(main)
        XCTAssertFalse(repo.showing("c:x"), "what is left of it is behind")
        x.resumed(main)
        XCTAssertFalse(repo.showing("c:x"), "another page is over that one")
        XCTAssertTrue(x.visible)
        x.stop(own)
        XCTAssertFalse(x.visible)
    }

    func testAChatOpenedInAWindowBehindIsNotLookedAt() {
        let x = ChatModel.of("c:x"), page = ChatPageMark(behind: true)
        x.start(page)
        XCTAssertFalse(repo.showing("c:x"))
        x.resumed(page)
        XCTAssertTrue(repo.showing("c:x"))
        x.stop(page)
        XCTAssertFalse(repo.showing("c:x"))
    }

    /// iOS need not say that a page went with its window.
    func testAWindowThatWasClosedCountsNoMore() {
        let x = ChatModel.of("c:x")
        var own: ChatPageMark? = ChatPageMark()
        x.start(own!)
        x.hid(own!)
        own = nil
        let main = ChatPageMark()
        x.start(main)
        XCTAssertTrue(repo.showing("c:x"))
        x.stop(main)
        XCTAssertFalse(repo.showing("c:x"), "back at the list")
        XCTAssertFalse(x.visible)

        var again: ChatPageMark? = ChatPageMark()
        x.start(again!)
        again = nil
        ChatModel.windowClosed()
        XCTAssertFalse(x.visible, "followed no more")
        XCTAssertFalse(repo.showing("c:x"))
    }

    // ---------- a reply from outside a chat ----------

    func testAReplyFromANotificationIsKeptBesideWhatTheChatSends() async throws {
        let key = "c:replies", drafts = Beetle.drafts
        drafts.saveOutbox(key, [])
        let m = ChatModel.of(key), page = ChatPageMark()
        m.outbox.forEach { m.discard($0) }
        m.start(page)
        m.say("Written here")
        m.stop(page)
        // Out of reach, with the chat's own message still being tried.
        let reply = Task { await Outbox.send(key: key, text: "From the notification") }
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(drafts.outbox(key).map(\.text), ["Written here", "From the notification"])
        let went = await reply.value
        XCTAssertFalse(went)
        // The chat's own gives up, and saves what it holds.
        for _ in 0..<80 where drafts.outbox(key).first?.waiting != true { try await Task.sleep(for: .milliseconds(250)) }
        XCTAssertEqual(drafts.outbox(key).map(\.waiting), [true, true])

        m.start(page)
        XCTAssertEqual(m.outbox.map(\.text), ["Written here", "From the notification"], "shown in the chat")
        m.say("And one more")
        XCTAssertEqual(drafts.outbox(key).map(\.text), ["Written here", "From the notification", "And one more"])
        m.stop(page)
        for o in m.outbox { m.discard(o) }
        XCTAssertEqual(drafts.outbox(key), [])
    }

    // ---------- a call ----------

    func testACallLeavesAWindowThatIsBehindAnother() {
        XCTAssertTrue(CallStage.moves(from: .background, others: [.foregroundActive]))
        XCTAssertFalse(CallStage.moves(from: .background, others: [.background]), "all of Beetle is behind")
        XCTAssertFalse(CallStage.moves(from: .background, others: []))
        XCTAssertFalse(CallStage.moves(from: .foregroundInactive, others: [.foregroundActive]), "both are on screen")
        XCTAssertFalse(CallStage.moves(from: .foregroundActive, others: [.foregroundActive]))
        XCTAssertTrue(CallStage.moves(from: .unattached, others: [.background]), "closed")
        XCTAssertTrue(CallStage.moves(from: nil, others: []))
    }

    func testWhatOpensComesUpInTheWindowInUse() {
        let ranks = [Windows.rank(.foregroundActive, .active), Windows.rank(.foregroundActive, .inactive), Windows.rank(.foregroundInactive, .unspecified),
                     Windows.rank(.background, .unspecified), Windows.rank(.unattached, .unspecified)]
        XCTAssertEqual(ranks, [0, 1, 2, 3, 4], "the one in use, one beside it, one going, one behind, one closed")
        XCTAssertEqual(Windows.rank(.foregroundActive, .unspecified), 0, "an iPhone's")
        XCTAssertNotNil(Windows.keyWindow)
    }

    func testAChatPickedBesideAnotherTakesItsPlace() {
        let nav = Nav()
        nav.openSilicon("c:ana", unfinished: false)
        nav.go(.info("c:ana"))
        nav.openSilicon("g:trip", unfinished: false)
        XCTAssertEqual(nav.path, [.chat("g:trip")])
        nav.openSilicon("s:nova", unfinished: true)
        XCTAssertEqual(nav.path, [.newSilicon(resume: "nova")])
        nav.openSilicon("c:ana", unfinished: false)
        XCTAssertEqual(nav.path, [.chat("c:ana")])
    }

    func testAMinimisedCallLeavesTheListAndTheNameFree() {
        XCTAssertEqual(CallStage.spot(.pill, width: 390, list: 0, pad: false), CGPoint(x: 195, y: 2), "an iPhone")
        XCTAssertEqual(CallStage.spot(.offer, width: 390, list: 0, pad: false), CGPoint(x: 195, y: 50), "under the way back")
        XCTAssertEqual(CallStage.spot(.pill, width: 375, list: 0, pad: true), CGPoint(x: 187.5, y: 50), "a narrow window on an iPad, under its own buttons")
        for width in [744, 1032, 1376] as [CGFloat] {
            let list = WideShell.list(in: width), at = CallStage.spot(.pill, width: width, list: list, pad: true)
            XCTAssertGreaterThan(at.x - 170, list, "clear of the list at \(width)")
            XCTAssertLessThan(at.x + 170, width)
            XCTAssertEqual(at.y, 50, "under the page's bar")
        }
    }

    // ---------- what silicons ask ----------

    func testWhatIsAskedStaysANotificationWhileTheMainWindowIsBehind() async {
        XCTAssertTrue(Windows.shows(.foregroundActive))
        XCTAssertTrue(Windows.shows(.foregroundInactive))
        XCTAssertFalse(Windows.shows(.background))
        XCTAssertFalse(Windows.shows(.unattached))
        XCTAssertFalse(Windows.shows(nil))
        XCTAssertTrue(Windows.mainShows, "an iPhone has one window")

        func shown(_ type: String) async -> UNNotificationPresentationOptions {
            await Beetle.notifier.present(.init(id: "n-\(type)", beetle: .of(["type": type, "id": "windows-\(type)"]), thread: "", pushed: true, passive: false))
        }
        for type in ["access", "setup", "computer", "phone"] {
            Windows.pretendMainShows = true
            let over = await shown(type)
            XCTAssertEqual(over, [], "\(type) is asked over the page")
            Windows.pretendMainShows = false
            let behind = await shown(type)
            // (A push that says only "something" is still read here, and shown as what it is.)
            XCTAssertEqual(behind.contains(.banner), type != "phone", type)
        }
    }

    func testAPickerThatGoesWithoutAWordIsNoPhoto() async throws {
        let root = try XCTUnwrap(Windows.frontScene?.windows.first(where: \.isKeyWindow)?.rootViewController ?? Windows.frontScene?.windows.first?.rootViewController)
        func up() -> Bool {
            var top = root
            while let over = top.presentedViewController { top = over }
            return top is PHPickerViewController
        }
        // Twice: the first must not stand in the second's way.
        for _ in 0..<2 {
            root.present(UIViewController(), animated: false)
            let asked = Task { await PhotoAsk.pick(most: 1) }
            for _ in 0..<100 where !up() { try await Task.sleep(for: .milliseconds(100)) }
            XCTAssertTrue(up(), "the picker came up")
            // What is under it goes, and the picker with it.
            root.dismiss(animated: false)
            let done = expectation(description: "answered")
            Task { let got = await asked.value; XCTAssertEqual(got, []); done.fulfill() }
            await fulfillment(of: [done], timeout: 15)
            for _ in 0..<50 where root.presentedViewController != nil { try await Task.sleep(for: .milliseconds(100)) }
        }
    }
}
