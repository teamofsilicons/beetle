import XCTest

/// The calls of a chat: where they go among its messages, what is kept of them here, and one of them opened.
final class CallLogTests: XCTestCase {
    private func call(_ id: String, _ at: String, _ how: String = "answered", text: String = "", state: String = "ended") -> ChatCall {
        ChatCall(.of(["ringid": id, "at": "2026-12-31T\(at):00.000Z", "how": how, "text": text, "state": state, "back": "Call back"]))
    }
    private func time(_ at: String) -> String { "2026-12-31T\(at):00.000Z" }

    func testTheyGoWhereTheyHappened() {
        let calls = [call("a", "09:00"), call("b", "10:30"), call("c", "10:31"), call("d", "12:00")]
        let among = CallLog.among(calls, [time("10:00"), nil, time("11:00"), time("11:30")])
        XCTAssertEqual(among[0]?.map(\.ringid), ["a"])
        XCTAssertEqual(among[2]?.map(\.ringid), ["b", "c"])
        XCTAssertEqual(among[4]?.map(\.ringid), ["d"], "after the last message")
        XCTAssertEqual(among.count, 3)
        XCTAssertEqual(CallLog.among(calls, [])[0]?.count, 4, "a chat with calls only")
        XCTAssertTrue(CallLog.among([], [time("10:00")]).isEmpty)
    }

    func testWhatBeetleSaysOfAStretchIsAllThereIsOfIt() {
        let had = [call("a", "09:00"), call("b", "10:00"), call("c", "11:00")]
        XCTAssertEqual(CallLog.with([call("x", "10:30")], from: time("09:30"), until: time("11:00"), in: had).map(\.ringid), ["a", "x", "c"])
        XCTAssertEqual(CallLog.with([], from: "", until: nil, in: had), [])
        let now = CallLog.with([call("b", "10:00", "missed")], in: had)
        XCTAssertEqual(now.map(\.ringid), ["a", "b", "c"]); XCTAssertEqual(now[1].how, "missed")
    }

    func testTheCardOffersToCallWhenNobodyTalked() {
        XCTAssertEqual(call("a", "09:00", "missed").offers, "Call back")
        XCTAssertNil(call("a", "09:00").offers); XCTAssertNil(call("a", "09:00", "going").offers)
        let c = ChatCall(.of(["ringid": "r", "at": "x", "how": "going", "state": "active", "join": true, "text": "Ana called the group", "note": "Ana is on it"]))
        XCTAssertEqual(ChatCall(c.json), c); XCTAssertFalse(c.over); XCTAssertEqual(c.words, "Ana called the group, Ana is on it")
    }

    private let past = CallPast(.of([
        "call": JSON.of(["ringid": "r", "at": "2026-12-31T10:00:00.000Z", "text": "Ana called you", "note": "25 min"]),
        "people": JSON.array([
            .of(["id": "c:ana", "name": "Ana Ruiz", "placed": true, "stays": JSON.array([.of(["from": "2026-12-31T10:00:00.000Z", "to": "2026-12-31T10:25:00.000Z"])])]),
            .of(["id": "c:me", "name": "Me Too", "me": true, "stays": JSON.array([])  , "note": "No answer"]),
        ]),
        "recording": JSON.of(["state": "archived", "ms": 1_500_000]),
        "lines": JSON.array([
            .of(["id": 1, "ms": 4_000, "from": JSON.of(["id": "c:ana", "name": "Ana Ruiz"]), "text": "Did you book the train?"]),
            .of(["id": 2, "ms": 3_845_000, "from": JSON.of(["id": "c:me", "name": "Me Too", "me": true]), "text": "Yes, the early TRAIN, train 7."]),
        ]),
    ]))

    func testACallOpened() {
        XCTAssertEqual(past.people.map(\.name), ["Ana Ruiz", "You"])
        XCTAssertTrue(past.people[0].words.hasPrefix("Called · ")); XCTAssertTrue(past.people[0].words.contains(" – ")); XCTAssertEqual(past.people[1].words, "No answer")
        XCTAssertEqual(past.recording?.words, "The recording is in Silicon Ring’s archive. Getting it back takes up to 12 hours.")
        XCTAssertNil(CallRecording(.of(["state": "ready"])).words)
        XCTAssertNil(past.voicemail)
        XCTAssertTrue(past.copied.hasPrefix("Ana called you\n")); XCTAssertTrue(past.copied.hasSuffix("\n\n[0:04] Ana Ruiz: Did you book the train?\n[1:04:05] Me Too: Yes, the early TRAIN, train 7.\n"))
        XCTAssertEqual(past.file("Ana"), "Call with Ana 2026-12-31")
    }

    func testWhatWasSaidIsSearched() {
        XCTAssertEqual(past.found("").count, 2)
        XCTAssertEqual(past.found("train").map(\.words.at), [[17..<22], [15..<20, 22..<27]])
        XCTAssertEqual(past.found("you early").map(\.line.id), [2], "by who said it too")
        XCTAssertTrue(past.found("plane").isEmpty)
    }

    func testAMissedCallIsNoMessage() {
        let item = RailItem(.of(["key": "c:1", "unread": 1, "at": "3", "said": "1", "last": JSON.of(["text": "Missed call from Ana", "at": "3", "call": JSON.of(["ringid": "r"])])]))
        XCTAssertTrue(item.last!.call); XCTAssertEqual(item.wrote, "1")
        XCTAssertEqual(RailItem(.of(["key": "c:1", "at": "2", "last": JSON.of(["at": "3"])])).wrote, "3")
        XCTAssertEqual(RailItem(.of(["key": "c:1", "at": "2"])).wrote, "2")
    }

    func testTheyAreKeptHere() async {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let owner = Owner(base: "0", accountId: "1"), chat = "c:1"
        var a = ChatArchive(root: { root }, current: { owner })
        let never = await a.allCalls(chat)
        XCTAssertFalse(never)
        await a.call(chat, call("live", "12:00", "going", state: "active"), owner: owner)
        await a.calls(chat, are: [call("a", "09:00"), call("b", "10:00")], from: "", until: time("12:00"), owner: owner)
        _ = await a.past(chat, "a", owner: owner, is: .of(["call": JSON.of(["ringid": "a"])]))
        // Opened once more: as it was left.
        a = ChatArchive(root: { root }, current: { owner })
        let all = await a.calls(chat, owner: owner), known = await a.allCalls(chat), late = await a.calls(chat, from: time("10:00"), owner: owner)
        XCTAssertEqual(all.map(\.ringid), ["a", "b", "live"]); XCTAssertTrue(known); XCTAssertEqual(late.map(\.ringid), ["b", "live"])
        // It is over, and Beetle knows nothing of `b`. What was opened stays.
        await a.call(chat, call("live", "12:00"), owner: owner)
        await a.calls(chat, are: [call("a", "09:00", text: "Ana called you")], from: time("09:00"), until: time("12:00"), owner: owner)
        let now = await a.calls(chat, owner: owner), opened = await a.past(chat, "a", owner: owner), none = await a.past(chat, "live", owner: owner)
        XCTAssertEqual(now.map(\.ringid), ["a", "live"]); XCTAssertEqual(now[0].text, "Ana called you"); XCTAssertTrue(now[1].over)
        XCTAssertEqual(opened?["call"].so("ringid"), "a"); XCTAssertNil(none)
        let other = await a.calls(chat, owner: Owner(base: "0", accountId: "2"))
        XCTAssertTrue(other.isEmpty)
        await a.forget(chat)
        let gone = await a.calls(chat, owner: owner), asked = await a.allCalls(chat)
        XCTAssertTrue(gone.isEmpty); XCTAssertFalse(asked, "a chat that comes back is read again")
    }
}
