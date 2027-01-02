import XCTest
#if os(iOS)
@testable import Beetle
#endif

/// The sign-ins of a device, and what each account keeps to itself. What was written before there could be several is still there.
final class AccountsTests: XCTestCase {
    private let base = "https://x.example"
    private func one(_ id: String, _ sid: String = "s") -> SignIn { SignIn(base: base, sid: sid, accountId: id) }
    private func owner(_ id: String) -> Owner { Owner(base: base, accountId: id) }

    // ---------- the list ----------

    func testTheSignInFromBeforeIsAListOfOne() throws {
        // Exactly what Beetle wrote until now.
        let before = #"{"accountId":"c:alex","base":"https://x.example","sid":"abc"}"#
        let l = try XCTUnwrap(SignIns(JSON.parse(before)!))
        XCTAssertEqual(l.all, [one("c:alex", "abc")])
        XCTAssertEqual(l.now, one("c:alex", "abc"))
        XCTAssertEqual(l.json, JSON.parse(before), "one account is written as it always was, so a Beetle from before reads it too")
    }

    func testSeveralAreKeptInOrderWithTheOneInUse() throws {
        var l = SignIns([one("c:alex", "1")])
        l.add(one("c:alex.acme", "2")); l.add(one("c:alex.globex", "3"))
        l.use(owner("c:alex.globex"))
        let back = try XCTUnwrap(SignIns(JSON.parse(XCTUnwrap(l.json).text)!))
        XCTAssertEqual(back.all.map(\.accountId), ["c:alex", "c:alex.acme", "c:alex.globex"])
        XCTAssertEqual(back.now?.sid, "3")
        XCTAssertEqual(back.before, [owner("c:alex")])
        // A Beetle from before reads the one in use.
        XCTAssertEqual(l.json?.s("accountId"), "c:alex.globex")
        XCTAssertEqual(l.json?.s("sid"), "3")
    }

    func testSigningOutGoesBackToTheOneUsedBefore() {
        var l = SignIns([one("c:a"), one("c:b"), one("c:c")])
        l.use(owner("c:b")); l.use(owner("c:c"))
        l.drop(owner("c:c"))
        XCTAssertEqual(l.inUse, owner("c:b"))
        l.drop(owner("c:a"))
        XCTAssertEqual(l.inUse, owner("c:b"), "another one that goes changes nothing")
        l.drop(owner("c:b"))
        XCTAssertNil(l.now)
        XCTAssertNil(l.json)
    }

    func testSigningInAgainReplacesItsSessionInPlace() {
        var l = SignIns([one("c:a", "old"), one("c:b")])
        l.add(one("c:a", "new"))
        XCTAssertEqual(l.all.map(\.sid), ["new", "s"])
    }

    func testAnAccountWhoseIdChangedGoesOn() {
        var l = SignIns([one("c:a"), one("c:bea.acme", "k")])
        l.use(owner("c:bea.acme"))
        l.rename(owner("c:bea.acme"), owner("c:b.acme"))
        XCTAssertEqual(l.now, one("c:b.acme", "k"))
        l.use(owner("c:a"))
        XCTAssertEqual(l.before, [owner("c:b.acme")])
    }

    // ---------- what is kept ----------

    private func shelf() -> Config.Kept {
        #if os(iOS)
        let name = "accounts-test-\(UUID().uuidString)"
        addTeardownBlock { UserDefaults().removePersistentDomain(forName: name) }
        return UserDefaults(suiteName: name)!
        #else
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("accounts-test-\(UUID().uuidString).json")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        return Shelf(file)
        #endif
    }

    func testTheFirstAccountKeepsThePlainNamesForGood() {
        let d = shelf()
        XCTAssertEqual(Prefs.mark(owner("c:alex"), d), "", "before the app was opened once, a notification reads what was there")
        Prefs.claim(owner("c:alex"), d)
        Prefs.claim(owner("c:alex.acme"), d)
        XCTAssertEqual(Prefs.mark(owner("c:alex"), d), "")
        XCTAssertEqual(Prefs.mark(owner("c:alex.acme"), d), "@https://x.example|c:alex.acme")
        XCTAssertNotEqual(Prefs.mark(Owner(base: "http://other", accountId: "c:alex"), d), "", "the same name at another Beetle is another account")
    }

    func testWhatIsKeptGoesOnUnderANewId() {
        let d = shelf()
        Prefs.claim(owner("c:alex"), d)
        d.set("list", forKey: "rail_cache" + Prefs.mark(owner("c:bea.acme"), d))
        Prefs.rename(owner("c:bea.acme"), owner("c:b.acme"), d)
        XCTAssertEqual(d.string(forKey: "rail_cache@https://x.example|c:b.acme"), "list")
        XCTAssertNil(d.string(forKey: "rail_cache@https://x.example|c:bea.acme"))
        // The first one's plain names are the new id's then.
        d.set("mine", forKey: "rail_cache")
        Prefs.rename(owner("c:alex"), owner("c:al"), d)
        XCTAssertEqual(Prefs.mark(owner("c:al"), d), "")
        XCTAssertEqual(d.string(forKey: "rail_cache"), "mine")
    }

    // ---------- what Beetle says of them ----------

    func testAnAccountReadsBackAsItWasKept() {
        let j = JSON.parse(#"{"account":{"id":"c:alex.acme","uuid":"u1","display_name":"Alex","pfp_url":null,"kind":"carbon"},"space":{"kind":"organization","org_id":"acme","name":"Acme","logo_url":null},"role":"owner","state":"ok","unread":{"chats":3,"calls":1},"notify":{"muted":true,"muted_until":"2026-11-01T10:00:00.000Z","quiet_now":false}}"#)!
        let a = AccountHere(j, base: base)
        XCTAssertEqual(a.place, "Acme"); XCTAssertEqual(a.detail, "Acme · Owner"); XCTAssertEqual(a.unread, 4); XCTAssertTrue(a.muted)
        XCTAssertEqual(AccountHere(a.json, base: base), a)
        let alone = AccountHere(owner: owner("c:alex"))
        XCTAssertEqual(alone.detail, "Individual")
    }

    func testABeetleFromBeforeOrganizationsSaysWhatOneMayDo() {
        let old = Can(JSON.parse(#"{"member":true}"#)!)
        XCTAssertTrue(old.home && old.make && old.configure && old.usage)
        XCTAssertFalse(old.invite || old.settings || old.ask)
        let guest = Can(JSON.parse(#"{"member":false}"#)!)
        XCTAssertFalse(guest.home || guest.make)
        let member = Can(JSON.parse(#"{"member":true,"can":{"home":false,"ask":true,"make":false}}"#)!)
        XCTAssertFalse(member.home); XCTAssertTrue(member.ask)
    }
}
