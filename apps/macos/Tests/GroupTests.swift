import XCTest

/// How many are in a group, who may do what there, its link, and why a file won't open (GroupRules.swift).
final class GroupTests: XCTestCase {
    private func who(_ id: String, _ more: [String: Any] = [:]) -> JSON {
        let name: String = String(id.dropFirst(2)).capitalized      // typed: an older Swift takes it for the function of that name
        return JSON(any: ["id": id, "name": name, "kind": id.hasPrefix("si:") ? "silicon" : "carbon"].merging(more) { $1 } as [String: Any?])
    }
    private func info(_ members: [JSON], _ more: KeyValuePairs<String, Any?> = [:]) -> ChatInfo { ChatInfo(JSON.of(["id": "g", "kind": "group", "title": "Garden", "named": true, "members": JSON.array(members)]).merging(.of(more))) }

    func testTheCountIsBeetlesOwn() {
        let i = info([who("c:me", ["me": true]), who("c:ana", ["pending": true])], ["count": JSON.of(["all": 7, "people": 5, "silicons": 2])])
        XCTAssertEqual(i.count.words, "5 people, 2 silicons")
        XCTAssertEqual(i.count.all, 7)
    }

    func testAnOlderBeetleIsCountedTheSameWay() {
        let i = info([who("c:me", ["me": true]), who("c:ana"), who("c:bo", ["pending": true]), who("c:cy", ["deleted": true]), who("c:di", ["legacy": true]), who("si:scout")])
        XCTAssertEqual(i.count, GroupCount(people: 2, silicons: 1))
        XCTAssertEqual(i.count.words, "2 people, 1 silicon")
        XCTAssertEqual(i.invited.map(\.id), ["c:bo"])
        XCTAssertFalse(i.inside.contains { $0.id == "c:bo" })
        XCTAssertEqual(GroupCount(people: 1).words, "1 person")
        XCTAssertEqual(GroupCount(silicons: 2).words, "2 silicons")
        XCTAssertEqual(GroupCount().words, "Nobody")
    }

    func testYouThenOwnersThenWhoIsThere() {
        let i = info([who("c:zoe"), who("c:bo"), who("c:ana"), who("c:old", ["owner": true]), who("c:me", ["me": true])])
        XCTAssertEqual(i.sorted(here: ["c:zoe"]).map(\.id), ["c:me", "c:old", "c:zoe", "c:ana", "c:bo"])
    }

    func testWhatTheyMayDo() {
        let plain = info([who("c:me", ["me": true])], ["canManage": true])
        XCTAssertTrue(plain.mayName && plain.mayPicture && plain.mayInvite && plain.mayTakeOut && plain.mayLeave)
        // Nothing an older Beetle can't do is offered.
        XCTAssertFalse(plain.mayManage || plain.mayDescribe)
        XCTAssertNil(plain.more.owners)
        let member = info([who("c:me", ["me": true])], ["canManage": false, "may": JSON.of(["name": false, "description": true, "picture": false, "invite": true, "manage": false, "leave": true]), "permissions": JSON.of(["name": "owners", "description": "everyone", "picture": "owners", "invite": "everyone"])])
        XCTAssertTrue(member.mayDescribe && member.mayInvite && member.mayLeave)
        XCTAssertFalse(member.mayName || member.mayPicture || member.mayManage || member.mayTakeOut)
        XCTAssertEqual(member.more.owners, [.name, .picture])
    }

    func testWhoCanOwnItNext() {
        let i = info([who("c:me", ["me": true, "owner": true]), who("c:ana"), who("c:bo", ["pending": true]), who("c:cy", ["deleted": true]), who("si:scout")])
        XCTAssertEqual(i.heirs.map(\.id), ["c:ana", "si:scout"])
        XCTAssertEqual(i.owners, 1)
    }

    func testItsLink() {
        let t = String(repeating: "0a", count: 20)
        XCTAssertEqual(GroupJoin.token("/join/\(t)"), t)
        for bad in ["/join/", "/join/\(t)0", "/join/\(t.uppercased())", "/c/\(t)", "/join/\(t)/x"] { XCTAssertNil(GroupJoin.token(bad), bad) }
        XCTAssertNil(GroupJoin.token(nil))
        let l = GroupLink(.of(["link": "https://b/#/join/\(t)", "ask": true, "requests": JSON.array([.of(["id": "r1", "who": who("c:zed")])])]))
        XCTAssertTrue(l.ask)
        XCTAssertEqual(l.requests.first?.who.label, "Zed")
        XCTAssertNil(GroupLink(.of(["link": ""])).link)
        let j = GroupJoin(.of(["group": JSON.of(["title": "Garden", "count": JSON.of(["people": 3])]), "by": JSON.of(["name": "Ana"]), "ask": false, "me": JSON.of(["state": "in"]), "chat": JSON.of(["id": "g1"])]))
        XCTAssertEqual(j.state, .inside)
        XCTAssertEqual(j.chat, "g1")
        XCTAssertEqual(GroupJoin(.of([:])).state, .out)
    }

    func testWhyAFileDoesNotOpen() {
        let body = Data(#"{"error":{"code":"sender_away","message":"Ana sent this before you joined.","hint":"It opens once Ana is signed in to Beetle again."}}"#.utf8)
        let why = FileRefusal(body, status: 403)
        XCTAssertEqual(why?.words, "Ana sent this before you joined. It opens once Ana is signed in to Beetle again.")
        XCTAssertEqual(why?.over, false)
        XCTAssertEqual(FileRefusal(ApiError(status: 404, code: "file_gone", message: "This file was deleted."))?.over, true)
        // A Beetle that is out of reach, or any other trouble, says nothing about the file.
        XCTAssertNil(FileRefusal(.unreachable))
        XCTAssertNil(FileRefusal(Data("<html>".utf8), status: 502))
        XCTAssertNil(FileRefusal(Data(#"{"error":{"code":"unauthorized","message":"Sign in."}}"#.utf8), status: 401))
    }

    @MainActor
    func testAFileIsAskedForAgain() async {
        let shut = FileShut.shared, a = "http://b/api/media?u=1", gone = "http://b/api/media?u=2"
        FileShut.heard(a, FileRefusal(ApiError(status: 403, code: "file_closed", message: "Closed.")))
        FileShut.heard(gone, FileRefusal(ApiError(status: 404, code: "file_gone", message: "Gone.")))
        for _ in 0..<50 where shut.why(gone) == nil { await Task.yield(); try? await Task.sleep(nanoseconds: 2_000_000) }
        XCTAssertEqual(shut.why(a)?.words, "Closed.")
        // Just refused: seeing it again does not ask again, pressing it does.
        shut.seen(a)
        XCTAssertNotNil(shut.why(a))
        XCTAssertTrue(shut.again(a))
        XCTAssertNil(shut.why(a))
        XCTAssertEqual(shut.tries[a], 1)
        XCTAssertFalse(shut.again(a))
        // One that is gone stays so.
        XCTAssertTrue(shut.again(gone))
        XCTAssertNotNil(shut.why(gone))
    }
}
