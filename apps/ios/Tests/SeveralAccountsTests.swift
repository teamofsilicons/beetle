import XCTest
@testable import Beetle

/// Several accounts on one phone: each has its own, work for one goes on while another shows, and nothing goes out as somebody else.
@MainActor
final class SeveralAccountsTests: XCTestCase {
    private var server: LocalServer!
    private var accounts: Accounts { .shared }
    private func owner(_ id: String) -> Owner { Owner(base: server.url, accountId: id) }

    override func setUp() async throws {
        server = try await LocalServer()
        UserDefaults.standard.set(server.url, forKey: "beetle_url")
        accounts.alone(SignIn(base: server.url, sid: "1", accountId: "c:dev"))
        accounts.adopt("c:dev=1,c:dev.acme=2")
    }

    override func tearDown() async throws {
        for s in SessionStore.shared.all { accounts.forget(s.owner) }
        accounts.asking = nil
        server.close()
        UserDefaults.standard.removeObject(forKey: "beetle_url")
    }

    func testEachHasItsOwnListDraftsAndNames() async {
        XCTAssertEqual(accounts.now, owner("c:dev"))
        server.answer = { a in a.path.hasPrefix("/api/rail") && a.account == "c:dev" ? (200, #"{"items":[{"key":"c:ana","kind":"direct","title":"Ana"}]}"#) : (404, "{}") }
        await Beetle.repo.loadRail()
        var s = DraftState(); s.edit(Draft(text: "for Ana"))
        XCTAssertTrue(Beetle.drafts.save("c:ana", s))
        Beetle.prefs.askKey = "s:scout"

        accounts.use(owner("c:dev.acme"))
        XCTAssertEqual(Beetle.repo.owner, owner("c:dev.acme"))
        XCTAssertTrue(Beetle.repo.items.isEmpty)
        XCTAssertNil(Beetle.drafts.state("c:ana").draft)
        XCTAssertNil(Beetle.prefs.askKey)
        XCTAssertTrue(ChatModel.of("c:ana") !== Acting.on(owner("c:dev")) { ChatModel.of("c:ana") }, "the same chat in two accounts is two")

        accounts.use(owner("c:dev"))
        XCTAssertEqual(Beetle.repo.items.map(\.key), ["c:ana"], "there again at once, as it was left")
        XCTAssertEqual(Beetle.drafts.state("c:ana").draft?.text, "for Ana")
        XCTAssertEqual(Beetle.prefs.askKey, "s:scout")
    }

    // ---------- opening Beetle, and Esc ----------

    func testEscClosesTheChatAndKeepsWhatWasTyped() {
        let nav = Nav()
        nav.openChat("c:ana")
        nav.go(.info("c:ana"))
        nav.leave("c:ana")
        XCTAssertEqual(nav.path, [.chat("c:ana"), .info("c:ana")], "its page is on top: that one closes first")
        nav.back()
        let m = ChatModel.of("c:ana"), page = ChatPageMark()
        m.start(page)
        m.edited("half a", cursor: 6)
        nav.leave("c:ana")
        m.stop(page)
        XCTAssertEqual(nav.path, [])
        XCTAssertEqual(nav.left, "c:ana", "the list has the keys, on it")
        XCTAssertEqual(Beetle.drafts.state("c:ana").draft?.text, "half a")
        XCTAssertEqual(Nav.step("b", in: ["a", "b", "c"], by: 1), "c")
        XCTAssertEqual(Nav.step("c", in: ["a", "b", "c"], by: 1), "c", "at the end it stays")
        XCTAssertEqual(Nav.step("gone", in: ["a", "b", "c"], by: -1), "a")
        XCTAssertFalse(Screen.terminal("t").escapes, "its programs have an Esc of their own")
        XCTAssertFalse(Screen.newSilicon(resume: nil).escapes, "nothing that was written is lost")
    }

    func testOpeningShowsTheListMarksNothingReadAndALinkOpensItsChat() async {
        let list = #"{"items":[{"key":"c:ana","kind":"direct","title":"Ana","unread":2}]}"#
        server.answer = { a in a.path.hasPrefix("/api/me") ? (200, #"{"account":{"id":"c:dev","uuid":"u1","name":"Dev"},"can":{}}"#) : a.path.hasPrefix("/api/rail") ? (200, list) : (404, "{}") }
        _ = await Beetle.repo.load()
        AppHooks.ready()
        await Beetle.repo.loadRail()
        try? await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(Beetle.nav.path, [])
        XCTAssertEqual(Beetle.repo.items.map(\.unread), [2])
        XCTAssertEqual(server.asked.filter { $0.path.contains("ana") && !$0.path.contains("peek=1") || $0.path.contains("/read") }.map(\.path), [], "nothing was read")
        XCTAssertFalse(ChatWindow.Given.shared.has("c:dev c:ana"), "a window iPadOS brings back shows the chats")
        XCTAssertTrue(ChatWindow.Given.shared.has(ChatWindow.Given.shared.add("c:dev c:ana")), "one that was asked for shows its chat")

        Links.open(NamedChat("c:ana", of: owner("c:dev")).url)
        XCTAssertEqual(Beetle.nav.path, [.chat("c:ana")])

        accounts.use(owner("c:dev.acme"))
        XCTAssertEqual(Beetle.nav.path, [])
        accounts.use(owner("c:dev"))
        XCTAssertEqual(Beetle.nav.path, [], "after switching: the list, and no chat")
    }

    func testAMessageUnderWayGoesOutAsWhoWroteItAfterSwitching() async throws {
        server.answer = { a in a.path.contains("/chat?") ? (200, #"{"id":"m"}"#) : (404, "{}") }
        Beetle.drafts.saveOutbox("c:ana", [Outgoing(nonce: ChatModel.nonce(), text: "hello", waiting: true)])
        accounts.use(owner("c:dev.acme"))
        _ = await Outbox.flush()
        let sent = server.asked.filter { $0.method == "POST" && $0.path.contains("/chat?") }
        XCTAssertEqual(sent.map(\.account), ["c:dev"])
        XCTAssertEqual(sent.map(\.sid), ["1"])
        XCTAssertTrue(Acting.on(owner("c:dev")) { Beetle.drafts.outbox("c:ana") }.isEmpty)
    }

    func testSigningOutOfOneLeavesTheOther() {
        var s = DraftState(); s.edit(Draft(text: "mine"))
        XCTAssertTrue(Beetle.drafts.save("c:ana", s))
        accounts.use(owner("c:dev.acme"))
        XCTAssertTrue(Beetle.drafts.save("c:bea", s))
        accounts.forget(owner("c:dev.acme"))
        XCTAssertEqual(accounts.now, owner("c:dev"))
        XCTAssertEqual(accounts.here.map(\.owner), [owner("c:dev")])
        XCTAssertFalse(accounts.several)
        XCTAssertEqual(Beetle.drafts.state("c:ana").draft?.text, "mine")
    }

    func testOneThatEndedStaysInTheListAndOneThatIsNoLongerTheirsDoesNot() {
        accounts.ended(owner("c:dev.acme"), why: "by_admin", name: "Acme")
        XCTAssertEqual(accounts.here.map(\.state), [.ok, .ended])
        XCTAssertNil(accounts.asking, "it wasn't the one in use: its row says so")
        XCTAssertEqual(accounts.now, owner("c:dev"))

        accounts.adopt("c:dev=1,c:dev.acme=2")
        XCTAssertEqual(accounts.here.map(\.state), [.ok, .ok])
        accounts.ended(owner("c:dev.acme"), why: "removed", name: "Acme")
        XCTAssertEqual(accounts.here.count, 1)
        guard case .over(let o)? = accounts.asking else { return XCTFail("they are told") }
        XCTAssertTrue(o.left); XCTAssertEqual(o.name, "Acme")
    }

    func testAnEventOfAnotherAccountCountsThere() {
        accounts.beside(.of(["type": "rail.unread", "chats": 2, "calls": 1]), of: "c:dev.acme")
        XCTAssertEqual(accounts.row(owner("c:dev.acme"))?.unread, 3)
        XCTAssertEqual(accounts.elsewhere, 3)
        accounts.use(owner("c:dev.acme"))
        XCTAssertEqual(accounts.elsewhere, 0)
    }

    func testWhatIOSKeepsNamesTheAccountOnlyWhereItMust() {
        XCTAssertEqual(NamedChat("s:scout", of: SessionStore.shared.all.first { Prefs.plain($0.owner) }?.owner).name, "s:scout", "the first account's are named as they always were")
        let other = SessionStore.shared.all.first { !Prefs.plain($0.owner) }!.owner
        let n = NamedChat("s:pebble.acme", of: other)
        XCTAssertEqual(n.name, "@\(other.accountId)|s:pebble.acme")
        XCTAssertEqual(NamedChat(n.name), n)
        XCTAssertEqual(URLComponents(url: n.url, resolvingAgainstBaseURL: false)?.queryItems?.first?.value, other.accountId)
    }

    func testALinkOpensTheAccountItIsFor() {
        accounts.turn(to: NamedChat("s:pebble.acme", of: owner("c:dev.acme")).url)
        XCTAssertEqual(accounts.now, owner("c:dev.acme"))
        accounts.turn(to: URL(string: "beetle://chat/s%3Anobody-has-it")!)
        XCTAssertEqual(accounts.now, owner("c:dev.acme"), "one that nobody has changes nothing")
    }

    /// Nothing of several accounts is said while there is one.
    func testWithOneAccountNothingIsSaidOfIt() {
        accounts.alone(SignIn(base: server.url, sid: "1", accountId: "c:dev"))
        XCTAssertFalse(accounts.several)
        XCTAssertNil(accounts.says(accounts.now))
        XCTAssertNil(AccountHere.says(accounts.now))
        XCTAssertEqual(accounts.elsewhere, 0)
    }
}
