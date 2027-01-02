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

    // ---------- events for an account that isn't known yet ----------

    private func ev(_ type: String, _ n: Int = 0) -> JSON { .of(["type": type, "n": n]) }

    func testACallForAnAccountNobodyKnowsYetWaitsAndKeepsItsPlace() {
        var here: Set<String> = ["c:alex"], e = EarlyEvents()
        let known = { (id: String) in here.contains(id) }
        XCTAssertFalse(e.holds(ev("message"), of: "c:alex", known: known), "one that is known is handled at once")
        XCTAssertTrue(e.holds(ev("call.ring", 1), of: "c:alex.acme", known: known))
        // The account came meanwhile, and the earlier one still waits: the next one goes behind it.
        here.insert("c:alex.acme")
        XCTAssertTrue(e.holds(ev("call.gone", 2), of: "c:alex.acme", known: known))
        XCTAssertFalse(e.holds(ev("message"), of: "c:alex", known: known), "another account’s don’t wait for it")
        XCTAssertFalse(e.unknown(known))
        XCTAssertEqual(e.release(known).map { $0.ev.i("n") }, [1, 2])
        XCTAssertFalse(e.holds(ev("message", 3), of: "c:alex.acme", known: known), "and from then on nothing waits")
    }

    func testWhatIsForNobodyHereIsDroppedAndNotGivenToTheOneInUse() {
        var e = EarlyEvents()
        XCTAssertTrue(e.holds(ev("call.ring"), of: "c:gone", known: { _ in false }))
        XCTAssertTrue(e.unknown { _ in false })
        XCTAssertTrue(e.release { _ in false }.isEmpty)
        XCTAssertTrue(e.waiting.isEmpty)
    }

    // ---------- which machine it is ----------

    func testOneMachineSaysTheSameForAnAccountAndSomethingElseForAnother() throws {
        let a = try XCTUnwrap(Machine.mark("u1", machine: "m"))
        XCTAssertEqual(a, Machine.mark("u1", machine: "m"), "another install on the same machine")
        XCTAssertNotEqual(a, Machine.mark("u2", machine: "m"))
        XCTAssertNotEqual(a, Machine.mark("u1", machine: "n"))
        // sha256("beetle-machine-1|u1|m|"), as the server and the other apps have it.
        XCTAssertEqual(a, "89844576a6a3fd307a1f8f46a0c4bf4dbe66beb059c289a266563eef5eb0c5a9")
        XCTAssertNil(Machine.mark("u1", machine: nil)); XCTAssertNil(Machine.mark(nil, machine: "m"))
    }

    func testABuildForTryingThingsNeverSaysWhichMachineItIs() {
        XCTAssertFalse(Machine.tells(debug: true, url: Config.live), "it would sign the person out of their real Beetle")
        XCTAssertFalse(Machine.tells(debug: false, url: "http://localhost:4770"))
        XCTAssertTrue(Machine.tells(debug: false, url: Config.live))
        XCTAssertFalse(Machine.tells(), "this very build")
        XCTAssertNil(Machine.mark("u1"))
    }

    // (With a stand-in for the Keychain: a test has another signature than Beetle, and what it made there Beetle couldn't read.)
    func testAMachineKeepsTheIdItHas() {
        var kept: Data?, made = 0
        let add = { (d: Data) in kept = d; made += 1; return true }
        let find = { kept == nil ? (errSecItemNotFound, nil) : (errSecSuccess, kept) }
        let first = Machine.id(find: find, add: add)
        XCTAssertNotNil(first)
        XCTAssertEqual(first, Machine.id(find: find, add: add), "installed or signed in to anew")
        XCTAssertEqual(made, 1)
        for closed in [errSecInteractionNotAllowed, errSecAuthFailed, errSecNotAvailable] {
            XCTAssertNil(Machine.id(find: { (closed, nil) }, add: add), "it can’t be read now: left out")
        }
        XCTAssertEqual(made, 1, "and no second one is made")
        XCTAssertNil(Machine.id(find: { (errSecItemNotFound, nil) }, add: { _ in false }))
    }

    // ---------- how loud an account is ----------

    func testQuietHoursCountTheDaysFromMondayAsBeetleDoes() {
        let r = NotifyRules(.of(["mute": JSON.null, "quiet": JSON.of(["days": [1, 7], "from": "23:30", "to": "06:00", "tz": "Europe/Vienna", "calls": true])]))
        XCTAssertNil(r.mute); XCTAssertEqual(r.quiet?.days, [1, 7]); XCTAssertEqual(r.quiet?.calls, true)
        XCTAssertEqual(NotifyRules.json(r.quiet)["days"].array.compactMap(\.int), [1, 7])
        XCTAssertEqual(NotifyRules.Quiet().days, Array(1...7), "every day, unless they choose")
        XCTAssertEqual(NotifyRules.Quiet().calls, false); XCTAssertEqual(NotifyRules.Mute().calls, true)
    }

    func testAMuteIsOverAtItsTime() {
        XCTAssertTrue(NotifyRules.Mute(until: nil).holds())
        XCTAssertTrue(NotifyRules.Mute(until: When.iso(Date().addingTimeInterval(60))).holds())
        XCTAssertFalse(NotifyRules.Mute(until: When.iso(Date().addingTimeInterval(-60))).holds())
    }

    func testWhereANotificationOfAnOrganizationLeads() {
        XCTAssertEqual(WebPlace("/#/org/invites"), .org(OrgRoute(.invites)))
        XCTAssertEqual(WebPlace("/#/s/pebble.acme/settings/who"), .who("pebble.acme"))
        XCTAssertEqual(WebPlace("/#/s/pebble.acme"), .chat("s:pebble.acme"))
        XCTAssertEqual(WebPlace("/#/accounts/add"), .addAccount)
        XCTAssertEqual(WebPlace("/#/"), .list)
        XCTAssertNil(WebPlace("/#/org/nothing")); XCTAssertNil(WebPlace("https://example.com/"))
    }
}
