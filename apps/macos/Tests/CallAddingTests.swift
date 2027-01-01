import XCTest
#if os(iOS)
@testable import Beetle     // The iPhone's tests take this file too.
#endif

/// Who comes to a call that is on and who leaves it: what is asked, who shows, who may take whom off it, and what is said.
final class CallAddingTests: XCTestCase {
    
    private static func person(_ id: String) -> JSON {
        let silicon = ["scout", "wren"].contains(id)
        return .of(["id": "\(silicon ? "si" : "c"):\(id)", "uuid": "u-\(id)", "kind": silicon ? "silicon" : "carbon", "display_name": id.capitalized])
    }
    private func who(_ id: String) -> Who { RingAccount(Self.person(id)).who }

    /// A call placed by `by`: who is on it, and who was rung, in order, each with how that went.
    private func call(_ state: String = "active", by: String = "me", on: [String], rung: KeyValuePairs<String, String>) -> RingCall {
        RingCall(.of([
            "ringid": "ring_1", "state": state, "created_by": Self.person(by), "video": true,
            "participants": JSON.array(on.map { .of(["account": Self.person($0), "state": "joined"]) }),
            "invitations": JSON.array(rung.enumerated().map { i, r in .of(["invitation_id": "inv_\(i)", "to": Self.person(r.key), "state": r.value]) }),
        ]))
    }
    private var bo: CallTitle { CallTitle(who: who("bo"), title: "Bo from work") }

    func testACallOfTwoStaysAsItIs() {
        for c in [call("ringing", on: ["me"], rung: ["bo": "ringing"]), call(on: ["me", "bo"], rung: ["bo": "accepted"]), call("voicemail", on: ["me"], rung: ["bo": "missed"])] {
            let s = c.seated(me: "u-me", began: bo)
            XCTAssertEqual(s.people, []); XCTAssertEqual(s.name, bo)
        }
    }

    func testAThirdShowsAtOnceThenAsRungThenOnIt() {
        // Before Beetle has answered, and when what is read meanwhile has them already: once.
        let asked = call(on: ["me", "bo"], rung: ["bo": "accepted"]).seated(me: "u-me", asking: [Who(id: "si:scout", name: "Scout")], began: bo)
        let rung = call(on: ["me", "bo"], rung: ["bo": "accepted", "scout": "ringing"]).seated(me: "u-me", asking: [Who(id: "si:scout", name: "Scout")], began: bo)
        for s in [asked, rung] {
            XCTAssertEqual(s.people.map(\.who.label), ["Bo", "Scout"]); XCTAssertEqual(s.people.map(\.on), [true, false])
            XCTAssertEqual(s.name?.title, "Bo and Scout"); XCTAssertEqual(s.name?.group, true)
        }
        let on = call(on: ["me", "bo", "scout"], rung: ["bo": "accepted", "scout": "accepted"]).seated(me: "u-me", began: bo)
        XCTAssertEqual(on.people.map(\.on), [true, true])
    }

    func testACallGoesByWhoeverIsLeft() {
        // The one who was added is gone again: as it was before, with the name the chat had.
        let back = call(on: ["me", "bo"], rung: ["bo": "accepted", "scout": "declined"]).seated(me: "u-me", began: bo)
        XCTAssertEqual(back.people, []); XCTAssertEqual(back.name, bo)
        // The first one left: it is a call with the one who was added.
        let other = call(on: ["me", "ana"], rung: ["bo": "accepted", "ana": "accepted"]).seated(me: "u-me", began: bo)
        XCTAssertEqual(other.people, []); XCTAssertEqual(other.name, CallTitle(who: who("ana"), title: "Ana"))
        // Nobody but one who doesn't answer yet: that shows.
        let alone = call(on: ["me"], rung: ["bo": "accepted", "ana": "ringing"]).seated(me: "u-me", began: bo)
        XCTAssertEqual(alone.people.map(\.on), [false]); XCTAssertEqual(alone.name?.title, "Ana")
        // Nobody at all, as it ends: its name stays.
        XCTAssertNil(call(on: ["me"], rung: ["bo": "accepted", "ana": "declined"]).seated(me: "u-me", began: bo).name)
    }

    func testTheOneWhoWasAddedSeesEverybody() {
        let s = call(by: "ana", on: ["ana", "bo", "me"], rung: ["bo": "accepted", "me": "accepted"]).seated(me: "u-me", began: CallTitle(who: who("ana"), title: "Ana", group: true))
        XCTAssertEqual(s.people.map(\.who.label), ["Ana", "Bo"]); XCTAssertEqual(s.name?.title, "Ana and Bo")
    }

    func testAChatsOwnCallKeepsItsName() {
        let s = call(on: ["me", "bo", "ana", "scout"], rung: ["bo": "accepted", "ana": "accepted", "scout": "accepted"]).seated(me: "u-me", began: nil)
        XCTAssertNil(s.name); XCTAssertEqual(s.people.count, 3)
    }

    func testOnlyThoseNotOnItAndNotRungCanBeAdded() {
        // One who declined, missed it or left can be rung again.
        XCTAssertEqual(call(on: ["me", "bo"], rung: ["bo": "accepted", "scout": "ringing", "ana": "declined", "cy": "missed", "dee": "accepted"]).there, ["c:me", "c:bo", "si:scout"])
        let twice = call(on: ["me", "bo"], rung: ["bo": "accepted", "ana": "declined", "ana": "ringing"])
        XCTAssertTrue(twice.there.contains("c:ana")); XCTAssertEqual(twice.seats(me: "u-me").map(\.who.label), ["Bo", "Ana"])
    }

    func testWhatIsAsked() {
        let a = CallAdded.ask("ring_1", [who("scout"), who("ana")], key: "key-0001")
        XCTAssertEqual(a.path, "/api/calls/ring_1/invite")
        XCTAssertEqual(a.body, ["to": ["si:scout", "c:ana"], "key": "key-0001"])
    }

    private func answer(_ c: JSON, _ notRung: [JSON]) -> CallAdded { CallAdded(.of(["call": c, "notRung": JSON.array(notRung)])) }
    private func raw(_ rung: [(String, String)]) -> JSON {
        .of(["ringid": "ring_1", "state": "active", "invitations": JSON.array(rung.enumerated().map { i, r in .of(["invitation_id": "inv_\(i)", "to": Self.person(r.0), "state": r.1]) })])
    }

    func testThoseNotRungAreSaidOnce() {
        let busy = JSON.of(["id": "si:scout", "name": "Scout", "code": "busy", "message": "Scout is on another call."])
        // Ring keeps a busy silicon's invitation: it is said from the answer, and not once more as the call is read.
        let got = answer(raw([("bo", "accepted"), ("scout", "busy"), ("ana", "ringing")]), [busy])
        XCTAssertEqual(CallWords.notRung(got.notRung), "Scout is on another call.")
        XCTAssertEqual(got.rung([who("scout"), who("ana")]).keys.sorted(), ["inv_2"])
        // Asked again after a break, or added by somebody else meanwhile: rung all the same, so nothing is wrong.
        XCTAssertEqual(answer(raw([("ana", "ringing")]), [.of(["id": "c:ana", "name": "Ana", "code": "conflict", "message": "c:ana is already being rung."])]).notRung, [])
    }

    func testNotRungInWords() {
        func n(_ name: String, _ code: String, _ message: String = "") -> NotRung { NotRung(.of(["id": "c:\(name.lowercased())", "name": name, "code": code, "message": message])) }
        XCTAssertNil(CallWords.notRung([]))
        XCTAssertEqual(CallWords.notRung([n("Scout", "busy"), n("Wren", "busy")]), "Scout and Wren are on another call.")
        XCTAssertEqual(CallWords.notRung([n("Ana", "account_not_found", "No such account.")]), "Couldn’t ring Ana. No such account.")
        XCTAssertEqual(CallWords.notRung([n("Scout", "busy"), n("Ana", "x", "One."), n("Cy", "y", "Two.")]), "Scout is on another call. Couldn’t ring Ana and Cy.")
    }

    func testThoseWhoDoNotComeAreSaidAndTheOthersNot() {
        let added = ["inv_1": who("ana"), "inv_2": who("cy"), "inv_3": who("dee"), "inv_4": who("scout")]
        let over = call(on: ["me", "bo", "dee"], rung: ["bo": "declined", "ana": "declined", "cy": "missed", "dee": "accepted", "scout": "ringing"]).settled(added)
        XCTAssertEqual(Set(over.map(\.id)), ["inv_1", "inv_2", "inv_3"], "not one still rung, nor one who was not added from here")
        XCTAssertEqual(CallWords.didNotCome(over), "Ana declined. Cy didn’t pick up.")
        XCTAssertNil(CallWords.didNotCome(over.filter { $0.state == "accepted" }))
        XCTAssertNil(CallWords.didNotCome([("inv_9", who("ana"), "cancelled")]))
    }

    func testASiliconIsNamedAsOneThatSeesBeforeItIsRung() {
        let c = call(on: ["me", "bo"], rung: ["bo": "accepted"])
        let asked = Who(id: "si:scout", name: "Scout", kind: "silicon")
        XCTAssertEqual(c.silicons(on: [who("bo")], asking: [asked, who("ana")]).map(\.id), ["si:scout"])
        let rung = call(on: ["me", "bo"], rung: ["bo": "accepted", "scout": "ringing"])
        XCTAssertEqual(rung.silicons(on: [who("bo")], asking: [asked]).map(\.label), ["Scout"], "once, though only Ring says its uuid")
    }

    func testAnOlderBeetleSaysNothingOfIt() {
        let old = Features(.of(["dm": true])), new = Features(.of(["addToCall": true, "removeFromCall": true, "joinCall": true, "shareScreen": true]))
        XCTAssertFalse(old.addToCall || old.removeFromCall || old.joinCall || old.shareScreen)
        XCTAssertTrue(new.addToCall && new.removeFromCall && new.joinCall && new.shareScreen)
    }

    func testWhoPlacedItTakesAnybodyOffAndTheOthersThoseTheyAdded() {
        let c = RingCall(.of([
            "ringid": "ring_1", "state": "active", "created_by": Self.person("ana"),
            "participants": JSON.array(["ana", "me", "scout"].map { .of(["account": Self.person($0), "state": "joined"]) }),
            "invitations": JSON.array([("me", "ana", "accepted"), ("scout", "me", "accepted"), ("bo", "ana", "ringing")].map {
                .of(["invitation_id": "inv_\($0.0)", "to": Self.person($0.0), "from": Self.person($0.1), "state": $0.2])
            }),
        ]))
        XCTAssertEqual(["ana", "me", "scout", "bo"].map { c.mayRemove(who($0), me: "u-me") }, [false, false, true, false])
        XCTAssertEqual(["ana", "me", "scout", "bo"].map { c.mayRemove(who($0), me: "u-ana") }, [false, true, true, true])
        XCTAssertFalse(c.mayRemove(who("scout"), me: ""), "who they are is not known yet")
    }

    func testBeingTakenOffIsNoHangingUp() {
        func mine(_ state: String, _ removed: Bool?) -> RingCall {
            RingCall(.of(["ringid": "ring_1", "state": "active", "participants": JSON.array([.of(["account": Self.person("me"), "state": state, "removed": removed])])]))
        }
        XCTAssertTrue(mine("left", true).wasRemoved(me: "u-me"))
        XCTAssertFalse(mine("left", nil).wasRemoved(me: "u-me"))
        XCTAssertFalse(mine("joined", true).wasRemoved(me: "u-me"), "asked back, and on it again")
        XCTAssertFalse(mine("left", true).wasRemoved(me: "u-ana"))
    }

    func testAGroupsCallSaysWhoIsOnIt() {
        func g(_ names: [String], count: Int? = nil) -> GroupCall {
            GroupCall(.of(["ringid": "ring_1", "cid": "g:trip", "count": count, "on": JSON.array(names.map { .of(["id": $0 == "Scout Two" ? "si:scout" : "c:\($0)", "kind": $0 == "Scout Two" ? "silicon" : "carbon", "name": $0]) })]))
        }
        XCTAssertEqual(g(["Ana Ruiz"]).key, "c:g:trip")
        XCTAssertEqual(g(["Ana Ruiz"]).words, "Ana is on a call")
        XCTAssertEqual(g(["Ana Ruiz", "Scout Two"]).words, "Ana and Scout Two are on a call", "a silicon keeps its whole name")
        XCTAssertEqual(g(["Ana", "Bo", "Cy", "Dee"]).words, "Ana, Bo and 2 others are on a call")
        XCTAssertEqual(g(["Ana", "Bo"], count: 3).words, "Ana, Bo and 1 other are on a call")
        XCTAssertEqual(g([]).words, "A call is going on")
    }

    func testWhatIsSaidOfAScreen() {
        XCTAssertEqual(CallWords.sharing([], see: true), "You’re sharing your screen")
        XCTAssertEqual(CallWords.sharing([who("scout")], see: true), "You’re sharing your screen. Scout can see it")
        XCTAssertEqual(CallWords.sharing([who("scout"), who("wren")], see: false), "You’re sharing your screen. Scout and Wren can’t see it")
    }

    func testJoiningOneOfAGroupSaysWhetherSiliconsMaySee() {
        let yes = CallWays(client: "x", name: "Mac", agreed: true).join("ring 1"), no = CallWays(client: "x", name: "Mac", agreed: false).join("ring_1")
        XCTAssertEqual(yes.path, "/api/calls/ring%201/join"); XCTAssertEqual(yes.body, .of(["client": "x", "name": "Mac", "silicon_video": true]))
        XCTAssertEqual(no.body, .of(["client": "x", "name": "Mac"]))
    }
}
