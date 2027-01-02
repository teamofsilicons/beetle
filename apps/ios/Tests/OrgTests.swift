import UserNotifications
import XCTest
@testable import Beetle

/// The pages of an organization: which there are for whom, where they are, and what they say. Somebody without one has none of it.
final class OrgTests: XCTestCase {
    private func me(_ role: String?, _ can: [String: JSON] = [:]) -> Me {
        var j: [String: JSON] = ["account": .of(["id": role == nil ? "c:ana" : "c:ana.acme", "uuid": "u1", "display_name": "Ana"]), "can": .object(can), "member": true]
        if let role { j["org"] = .of(["org_id": "acme", "name": "Acme", "role": role]); j["space"] = .of(["kind": "organization", "name": "Acme", "org_id": "acme"]) }
        return Me(.object(j))
    }
    private func there(_ m: Me?, offered: Bool = false) -> [OrgSection] { OrgSection.allCases.filter { $0.there(m, offered: offered) } }

    func testWhoHasNoOrganizationHasNoneOfItsPages() {
        XCTAssertEqual(there(me(nil, ["settings": true, "invite": true, "owners": true, "security": true])), [])
        XCTAssertEqual(there(nil), [])
    }

    func testPagesGoByWhatOneMayDoAndNotByTheRole() {
        XCTAssertEqual(there(me("member", ["activity": "own"])), [.overview, .profile, .members, .teams, .silicons, .leave])
        // Somebody who looks after a team.
        XCTAssertEqual(there(me("member", ["activity": "teams", "invite": true])), [.overview, .profile, .members, .teams, .invites, .silicons, .activity, .leave])
        XCTAssertFalse(there(me("owner", ["activity": "own"])).contains(.home))
        // Ownership that is offered to somebody who has no other right.
        XCTAssertTrue(there(me("member", ["activity": "own"]), offered: true).contains(.owners))
    }

    func testAddresses() {
        XCTAssertEqual(OrgRoute(path: []), OrgRoute(.overview))
        XCTAssertEqual(OrgRoute(path: ["members", "u9"]), OrgRoute(.members, "u9"))
        XCTAssertEqual(OrgRoute(path: ["security", "u9"]), OrgRoute(.security))
        XCTAssertEqual(OrgRoute(path: ["something-newer"]), OrgRoute(.overview))
    }

    @MainActor func testWhoHasARightAndWhy() {
        let people = [["u1", "owner"], ["u2", "member"], ["u3", "member"], ["u4", "member"]].map { OrgMember(.of(["uuid": $0[0], "id": "c:\($0[0]).acme", "name": $0[0], "role": $0[1]])) }
        let teams = [OrgTeam(.of(["id": "t1", "name": "Design", "members": ["u3"]]))]
        let rights = JSON.object(["home": .of(["teams": [String](), "people": ["u2"]]), "configure": .of(["teams": ["t1"], "people": [String]()])])
        XCTAssertEqual(OrgRight.home.now(rights, teams: teams, people: people).map { "\($0.who.uuid) \($0.why)" }, ["u1 Owner", "u2 Chosen", "u3 Design"], "who may change the Home sees it too")
        XCTAssertEqual(OrgRight.make.now(rights, teams: teams, people: people).map(\.who.uuid), ["u1"])
    }

    private func silicon(guests: Bool, org: Bool = true, stage: String = "deployed") -> SiliconSpec {
        SiliconSpec(.object(["handle": "pebble.acme", "id": "si:pebble.acme", "stage": .string(stage), "org": org ? .of(["org_id": "acme", "name": "Acme"]) : .null, "can": .of(["guests": guests])]))
    }
    @MainActor func testLettingInAsksOnlyWhoMayDoBoth() {
        XCTAssertEqual(OrgShare.from(silicon(guests: true), mayInvite: true, guests: false), .question(silicon: "pebble.acme"))
        XCTAssertEqual(OrgShare.from(silicon(guests: true), mayInvite: false, guests: false), .guests("pebble.acme"))
        XCTAssertEqual(OrgShare.from(silicon(guests: false), mayInvite: true, guests: false), .people(team: nil))
        XCTAssertEqual(OrgShare.from(silicon(guests: false), mayInvite: false, guests: false), .ask)
        XCTAssertEqual(OrgShare.from(silicon(guests: true), mayInvite: true, guests: true), .guests("pebble.acme"))
        XCTAssertEqual(OrgShare.from(silicon(guests: true, stage: "made"), mayInvite: false, guests: false), .ask)
    }

    @MainActor func testManyDaysAreShownByWeekWithTheLastOneWhole() {
        func days(_ n: Int) -> [ActDay] { (0..<n).map { ActDay(.of(["day": "d\($0)", "sent": 1, "calls": 0, "seconds": 0])) } }
        XCTAssertEqual(DayChart.cols(days(30)).count, 30)
        let weeks = DayChart.cols(days(90))
        XCTAssertEqual(weeks.count, 13)
        XCTAssertEqual(weeks.last?.sent, 7); XCTAssertEqual(weeks.last?.to, "d89"); XCTAssertEqual(weeks.first?.sent, 6)
        XCTAssertEqual(weeks.reduce(0) { $0 + $1.sent }, 90)
        XCTAssertEqual(DayChart.cols([]).count, 0)
        // Who steps through the days stays on theirs when a day is added, and when its number changes.
        let a = DayChart.cols(days(30)), b = Array(a.dropFirst())
        XCTAssertEqual(DayChart.stays(5, a, b), 4); XCTAssertEqual(DayChart.stays(5, a, a), 5)
        XCTAssertNil(DayChart.stays(0, a, b)); XCTAssertNil(DayChart.stays(nil, a, b))
    }

    @MainActor func testMinutes() {
        XCTAssertEqual(ActWords.minutes(30), "under a minute"); XCTAssertEqual(ActWords.minutes(1500), "25 min"); XCTAssertEqual(ActWords.minutes(7200), "2 h")
    }

    // ---------- what a push of an organization says ----------

    /// Sealed by server/sealed.js with a key of 32 sevens.
    private static let sealed = "RgBXNoH8YPAbqRu6yE3TKA8Dt7gUrNYKCakQeps9aMl1J9fchHjt97IaMRB5ZHC52vijzdWPeVAmIDILybPujC7rEmzTie8cGmbSoPHNJ8uE5LhINqSdtAaQ"

    func testAnOrganizationsPushOpensOnlyWithItsKeyAndForItsAccount() throws {
        let key = Data(repeating: 7, count: 32)
        let w = try XCTUnwrap(SealedWords.open(Self.sealed, key: key, who: "c:alex.acme", what: "asked", at: "1767350000000"))
        XCTAssertEqual(w.title, "Robin wants to join Acme"); XCTAssertEqual(w.text, "We met on Monday")
        XCTAssertNil(SealedWords.open(Self.sealed, key: key, who: "c:alex", what: "asked", at: "1767350000000"), "another account’s")
        XCTAssertNil(SealedWords.open(Self.sealed, key: Data(repeating: 8, count: 32), who: "c:alex.acme", what: "asked", at: "1767350000000"))
        XCTAssertEqual(SealedWords.told(key)?.count, 43)
    }

    func testAnOrganizationsPushSaysASentenceOfItsOwnWithoutTheKey() {
        func made(_ key: Data?, quiet: Bool = false) -> UNNotificationContent {
            let c = UNMutableNotificationContent()
            let b: [String: Any] = ["type": "org", "for": "c:alex.acme", "what": "asked", "open": "/#/org/invites", "at": 1767350000000, "quiet": quiet, "words": Self.sealed]
            c.userInfo = ["beetle": b]
            return NotifyKit.org(c, NotifyKit.beetle(c.userInfo), key: key)
        }
        XCTAssertEqual(made(nil).body, "Someone asks to come in")
        let open = made(Data(repeating: 7, count: 32), quiet: true)
        XCTAssertEqual(open.title, "Robin wants to join Acme"); XCTAssertEqual(open.body, "We met on Monday")
        XCTAssertNil(open.sound); XCTAssertEqual(open.interruptionLevel, .passive)
        XCTAssertEqual(NotifyKit.beetle(open.userInfo).s("open"), "/#/org/invites")
        XCTAssertNil(NotifyKit.beetle(open.userInfo).so("words"))
    }
}

