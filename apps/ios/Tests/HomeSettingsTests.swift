import XCTest
@testable import Beetle

/// The Home and Settings on a phone: what they say of an account, how a sign-in goes, and where a setting is found.
final class HomeSettingsTests: XCTestCase {
    private func account(_ name: String, on: Bool = true, _ meters: [(String, Double, Double?)] = []) -> JSON {
        .of(["id": name.lowercased(), "name": name, "connected": on, "meters": JSON.array(meters.map { .of(["label": $0.0, "used": $0.1, "windowSecs": $0.2]) })])
    }
    private func home(_ accounts: [JSON], more: KeyValuePairs<String, Any?> = [:]) -> HomeView {
        HomeView(JSON.of(["ready": true, "providers": JSON.array([.of(["id": "claude", "name": "Claude", "known": true, "ready": true, "accounts": JSON.array(accounts)])])]).merging(.of(more)))
    }

    func testRingsAreTheShortestAndTheLongestWindow() {
        let a = HomeAccount(account("Claude", [("Session", 0.2, 18000), ("Weekly", 0.5, 604800), ("Weekly Opus", 0.9, 604800), ("Daily", 0.1, 86400)]))
        XCTAssertEqual(a.rings.map(\.label), ["Session", "Weekly Opus"])
        XCTAssertEqual(a.rings.map(\.left), [80, 10])
        XCTAssertEqual(a.usageWords, "Claude, Session 80% left, Weekly Opus 10% left")
        XCTAssertTrue(HomeAccount(account("Claude")).rings.isEmpty)
    }

    func testTheFootSaysWhatMattersMost() {
        XCTAssertNil(HomeWords.short(nil))
        XCTAssertEqual(HomeWords.short(home([])), "Connect an AI account")
        XCTAssertEqual(HomeWords.short(home([account("Work", on: false), account("Mine")])), "An account is signed out")
        XCTAssertEqual(HomeWords.short(home([account("Work", on: false), account("Mine", on: false)])), "2 accounts are signed out")
        XCTAssertEqual(HomeWords.short(home([account("Mine", [("Weekly", 0.9, nil)]), account("Work", [("Weekly", 0.1, nil)])])), "Mine: 10% left")
        XCTAssertEqual(HomeWords.short(home([account("Mine", [("Weekly", 0.3, nil)])])), "70% left")
        XCTAssertEqual(HomeWords.short(home([account("Mine"), account("Work", [("Weekly", 0.1, nil)])])), "2 accounts, all fine")
    }

    func testRemovingTheLastAccountSaysWhatItMeans() {
        let one = home([account("Mine"), account("Work", on: false)]), mine = one.accounts[0]
        XCTAssertTrue(HomeWords.removing(mine, of: one, silicons: true).contains("only account"))
        XCTAssertFalse(HomeWords.removing(mine, of: one, silicons: false).contains("only account"))
        XCTAssertFalse(HomeWords.removing(one.accounts[1], of: one, silicons: true).contains("only account"))
    }

    func testTheHomeSaysWhatIsWrongWithIt() {
        XCTAssertNil(HomeWords.note(home([account("Mine")]), nil))
        XCTAssertEqual(HomeWords.note(home([], more: ["omni": false, "live": false]), nil)?.0.contains("Omni isn’t installed"), true)
        XCTAssertEqual(HomeWords.note(home([], more: ["live": false]), nil)?.0.contains("offline"), true)
        XCTAssertEqual(HomeWords.note(home([], more: ["limitsAvailable": false]), nil)?.0.contains("limits"), true)
        XCTAssertEqual(HomeWords.note(home([]), "Can’t reach Beetle.")?.0.contains("read last"), true)
    }

    func testAKindOfWorkInOneLine() {
        XCTAssertEqual(HomeLaneWords.tries([]), "Picked for you, from every account")
        XCTAssertEqual(HomeLaneWords.tries(["Opus"]), "Opus")
        XCTAssertEqual(HomeLaneWords.tries(["Opus", "Sonnet"]), "Opus, then Sonnet")
        XCTAssertEqual(HomeLaneWords.tries(["Opus", "Sonnet", "Haiku", "GPT-5"]), "Opus, then Sonnet and 2 more")
    }

    // ---------- signing in ----------

    @MainActor func testASignInStartsWithTheWayWhereThereAreSeveral() {
        let ways = JSON.array([.of(["slot": "openrouter", "method": "api_key", "name": "OpenRouter API Key"]), .of(["slot": "openai", "method": "oauth", "name": "ChatGPT (OAuth)"]), .of(["slot": "openai", "method": "device_code", "name": "ChatGPT"])])
        let many = ConnectSteps(Provider(.of(["id": "pi", "name": "Pi", "ready": true, "ways": ways])))
        XCTAssertEqual(many.kind, .choose)
        XCTAssertEqual(many.provider.choices.map(\.label), ["OpenRouter key", "ChatGPT subscription"])
        XCTAssertEqual(ConnectSteps(Provider(.of(["id": "claude", "name": "Claude", "known": true, "ready": true]))).kind, .starting)
    }

    @MainActor func testWhySaysWhatToDoNext() {
        XCTAssertEqual(ConnectSteps.why(.of(["status": "failed", "message": "That code was used."]), "Claude"), "That code was used.")
        XCTAssertTrue(ConnectSteps.why(.of(["status": "expired"]), "Claude").contains("ran out"))
        XCTAssertTrue(ConnectSteps.why(.of(["status": "access_denied"]), "Claude").contains("Claude turned it down"))
        XCTAssertEqual(ConnectSteps.why(.of(["status": "odd"]), "Claude"), "That sign-in didn’t go through.")
    }

    // ---------- Settings ----------

    @MainActor func testEverySectionHasItsPlace() {
        let listed = SettingsPart.groups.flatMap(\.1)
        XCTAssertEqual(listed.count, SettingsPart.allCases.count)
        XCTAssertEqual(Set(listed), Set(SettingsPart.allCases))
        XCTAssertEqual(listed.map(\.label), ["General", "Notifications", "Calls", "Storage", "Home", "Your silicons", "Widgets", "What silicons may do", "Account", "Devices", "Updates and apps", "Help"])
    }

    @MainActor func testASettingIsFoundByOtherWords() {
        XCTAssertEqual(SettingsFind.find("  "), [])
        XCTAssertEqual(SettingsFind.find("mute computer").first?.title, "Quiet while I’m at a computer")
        XCTAssertEqual(SettingsFind.find("log out").first?.part, .account)
        XCTAssertEqual(SettingsFind.find("version").first?.title, "Version")
        XCTAssertTrue(SettingsFind.find("qqzz").isEmpty)
    }

    @MainActor func testSettingsOpensWithItsListUnderItOrBesideIt() {
        XCTAssertEqual(Nav.opening(.home, on: [], wide: false), [.settings, .settingsPart(.home)])
        XCTAssertEqual(Nav.opening(.home, on: [.settings, .settingsPart(.calls)], wide: false), [.settings, .settingsPart(.home)])
        XCTAssertEqual(Nav.opening(.computer, on: [.chat("s:a")], wide: false), [.chat("s:a"), .phoneTools])
        XCTAssertEqual(Nav.opening(.home, on: [.chat("s:a")], wide: true), [.settingsPart(.home)])
        // The gear over an open chat: with the sections beside it, or there is no way to the others.
        let nav = Nav()
        nav.path = [.chat("s:a")]; nav.wide = true; nav.go(.settings)
        XCTAssertEqual(nav.path, [.settings])
        nav.path = [.chat("s:a")]; nav.wide = false; nav.go(.settings)
        XCTAssertEqual(nav.path, [.chat("s:a"), .settings])
        XCTAssertEqual(Nav.settled([.settings, .settingsPart(.home), .homeModels], wide: true), [.settingsPart(.home), .homeModels])
        XCTAssertEqual(Nav.settled([.settingsPart(.home)], wide: false), [.settings, .settingsPart(.home)])
        XCTAssertEqual(Nav.settled([.chat("s:a")], wide: false), [.chat("s:a")])
    }
}
