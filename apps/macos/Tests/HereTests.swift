import XCTest

/// One place makes the noise: what this Mac tells Beetle of who is there, and what it does as told.
@MainActor
final class HereTests: XCTestCase {
    private var clock = Date(timeIntervalSince1970: 1_800_000_000)
    private var desk = Here.Desk()
    private var speaks = true
    private var sent: [Here.Word] = []
    private var slow: Duration?
    private var lost = false

    private func here() -> Here {
        Here(now: { self.clock }, desk: { self.desk }, mayNotify: { self.speaks }) { w in
            self.sent.append(w)
            if let s = self.slow { try? await Task.sleep(for: s) }
            return !self.lost
        }
    }
    /// A second goes by, as the app looks once in each; with input, or without.
    private func pass(_ h: Here, _ seconds: Int, touched: Bool = false) async {
        for _ in 0..<seconds { clock += 1; desk.idle = touched ? 0 : desk.idle + 1; h.look(); await h.told() }
    }

    func testNothingIsSaidBeforeTheFeedIsOpen() async {
        let h = here()
        await pass(h, 40, touched: true)
        XCTAssertTrue(sent.isEmpty)
        desk = .init(idle: 7, open: true, front: true)
        h.opened(); await h.told()
        XCTAssertEqual(sent, [.init(here: true, idle: 7, speaks: true, front: true)])
        XCTAssertEqual(sent.last?.json, JSON.of(["here": true, "idle": 7, "speaks": true, "front": true, "items": true]))
    }

    func testEveryHalfMinuteWhileSomebodyIsHere() async {
        let h = here()
        h.opened(); await h.told()
        await pass(h, 29, touched: true)
        XCTAssertEqual(sent.count, 1)
        await pass(h, 1, touched: true)
        XCTAssertEqual(sent.count, 2)
        // Nobody touches it: still said, with how long it has been, until ten minutes are over. Then once more, that nobody is here.
        await pass(h, 600)
        XCTAssertEqual(sent.last?.here, true)
        XCTAssertGreaterThan(sent.last?.idle ?? 0, 560)
        await pass(h, 40)
        XCTAssertEqual(sent.last?.here, false)
        let n = sent.count
        await pass(h, 300)
        XCTAssertEqual(sent.count, n, "Beetle knows")
        XCTAssertEqual(sent.filter { !$0.here }.count, 1)
    }

    func testInputThatComesBackIsToldAtOnce() async {
        let h = here()
        h.opened(); await h.told()
        await pass(h, 9)
        await pass(h, 1, touched: true)
        XCTAssertEqual(sent.count, 1, "a short pause is no news")
        await pass(h, 12)
        await pass(h, 1, touched: true)
        XCTAssertEqual(sent.count, 2)
        XCTAssertEqual(sent.last?.idle, 0)
        await pass(h, 2000)
        let n = sent.count
        await pass(h, 1, touched: true)
        XCTAssertEqual(sent.count, n + 1)
        XCTAssertEqual(sent.last?.here, true)
    }

    func testALockIsToldAtOnceAndOnce() async {
        let h = here()
        desk.front = true
        h.opened(); await h.told()
        XCTAssertTrue(h.looking)
        desk.open = false
        h.look(); h.look(); await h.told()
        XCTAssertEqual(sent.last, .init(here: false, idle: 0, speaks: true, front: false))
        XCTAssertEqual(sent.count, 2)
        XCTAssertFalse(h.looking, "behind the lock no chat is on screen")
        await pass(h, 120, touched: true)
        XCTAssertEqual(sent.count, 2, "typing the password is nobody at Beetle")
        desk.open = true
        h.look(); await h.told()
        XCTAssertEqual(sent.last?.here, true)
    }

    func testBeetleHearsWhatIsInFront() async {
        let h = here()
        var turns = 0
        h.turned = { turns += 1 }
        h.opened(); await h.told()
        desk.front = true
        h.look(); await h.told()
        XCTAssertEqual(sent.map(\.front), [false, true])
        XCTAssertEqual(turns, 1)
        desk.open = false
        h.look()
        XCTAssertEqual(turns, 2)
    }

    func testALostWordIsSaidAgainAtTheNextBeat() async {
        let h = here()
        h.opened(); await h.told()
        lost = true
        desk.open = false
        h.look(); await h.told()
        await pass(h, 65)
        XCTAssertEqual(sent.filter { !$0.here }.count, 3, "at once, and at each beat")
        lost = false
        await pass(h, 200)
        XCTAssertEqual(sent.filter { !$0.here }.count, 4, "heard: no more of it")
    }

    func testAFeedThatComesBackIsToldAnew() async {
        let h = here()
        h.opened(); await h.told()
        await pass(h, 5)
        h.opened(); await h.told()
        XCTAssertEqual(sent.map(\.idle), [0, 5])
    }

    /// Locked while the first word is still on its way: the last one Beetle hears is that nobody is here.
    func testTheNewestWordIsTheLastToArrive() async {
        slow = .milliseconds(80)
        let h = here()
        h.opened()
        try? await Task.sleep(for: .milliseconds(20))
        desk.front = true; h.look()
        desk.open = false; h.look()
        await h.told()
        XCTAssertEqual(sent.map(\.here), [true, false])
    }

    func testAsleepAndAwake() async {
        let h = here()
        h.opened(); await h.told()
        h.leave(); await h.told()
        XCTAssertEqual(sent.last?.here, false)
        XCTAssertEqual(h.goodbye?.here, false)
        h.came(); await h.told()
        XCTAssertEqual(sent.last?.here, true)
        h.closed()
        XCTAssertNil(h.goodbye, "signed out: nobody to tell")
    }

    func testWhetherItMayNotifyIsReadEachTime() async {
        let h = here()
        speaks = false
        h.opened(); await h.told()
        speaks = true
        await pass(h, 30, touched: true)
        XCTAssertEqual(sent.map(\.speaks), [false, true])
    }

    func testAChatLeftOpenAtAnEmptyDesk() {
        let h = here()
        desk = .init(idle: 3, open: true, front: true)
        h.look()
        XCTAssertTrue(h.attended)
        desk.idle = 46; h.look()
        XCTAssertTrue(h.looking, "it is on screen")
        XCTAssertFalse(h.attended, "and nobody sees it: read again, it stays unread")
        desk.idle = 0; h.look()
        XCTAssertTrue(h.attended)
        desk.front = false; h.look()
        XCTAssertFalse(h.attended)
    }

    func testHowItIsToNotify() {
        let h = here()
        XCTAssertFalse(h.quiet, "until Beetle has said")
        XCTAssertFalse(h.knows)
        for (how, quiet) in [("quiet", true), ("not", true), ("aloud", false), ("quiet", true)] {
            h.heard(.of(["type": "attention", "how": how, "rings": true]))
            XCTAssertEqual(h.quiet, quiet, how)
            XCTAssertTrue(h.knows)
        }
        h.closed()
        XCTAssertFalse(h.quiet, "nobody says so any more")
        XCTAssertFalse(h.knows)
    }

    // ---------- the notifications ----------

    func testSeveralAtOnceMakeOneSound() {
        var last = Date.distantPast
        let t = Date()
        XCTAssertEqual(Telling.voice(quiet: true, sounded: &last, now: t), .quiet)
        XCTAssertEqual(Telling.voice(quiet: false, sounded: &last, now: t), .aloud, "a quiet one was no sound")
        XCTAssertEqual(Telling.voice(quiet: false, sounded: &last, now: t + 1), .soft)
        XCTAssertEqual(Telling.voice(quiet: false, sounded: &last, now: t + 2.9), .soft)
        XCTAssertEqual(Telling.voice(quiet: false, sounded: &last, now: t + 3.1), .aloud)
        XCTAssertEqual(Telling.voice(quiet: false, sounded: &last, now: t - 3600), .aloud, "the clock was set back")
    }

    private func chat(_ key: String, unread: Int, at: String, mine: Bool = false, muted: Bool = false) -> RailItem {
        RailItem(.of(["key": key, "unread": unread, "muted": muted, "last": JSON.of(["text": "Hello", "at": at, "mine": mine])]))
    }

    func testWhatIsReadOrGoneIsSweptAway() {
        let asked = Date()
        let list = [chat("s:pebble", unread: 2, at: "2026-12-25T10:00:00Z"), chat("c:bo", unread: 0, at: "2026-12-25T10:00:00Z")]
        let up = [Telling.Shown(id: "a", key: "s:pebble", at: asked - 60), .init(id: "b", key: "c:bo", at: asked - 60), .init(id: "c", key: "c:gone", at: asked - 60), .init(id: "d", key: "c:bo", at: asked + 1)]
        XCTAssertEqual(Telling.over(up, list: list, asked: asked), ["b", "c"], "one that came after the list was asked for is newer than it")
    }

    func testWhatCameWhileItWasCutOff() {
        let old = [chat("s:pebble", unread: 1, at: "2026-12-25T10:00:00Z"), chat("c:bo", unread: 0, at: "2026-12-25T10:00:00Z")]
        let new = [chat("s:pebble", unread: 1, at: "2026-12-25T10:00:00Z"), chat("c:bo", unread: 1, at: "2026-12-25T10:05:00Z"), chat("c:new", unread: 1, at: "2026-12-25T10:06:00Z"),
                   chat("c:loud", unread: 4, at: "2026-12-25T10:06:00Z", muted: true), chat("c:me", unread: 0, at: "2026-12-25T10:06:00Z", mine: true)]
        XCTAssertEqual(Telling.news(in: new, since: old).map(\.key), ["c:bo", "c:new"])
        XCTAssertTrue(Telling.news(in: new, since: new).isEmpty, "told once")
    }

    // ---------- what silicons send ----------

    private let noon = When.parse("2026-12-25T12:00:00Z")!
    private func item(_ seq: Int, _ id: String, _ kind: String = "ask", ago: TimeInterval = 5, more: String = "") -> SentItem {
        SentItem(JSON.parse(#"{"seq":\#(seq),"id":"\#(id)","kind":"\#(kind)","handle":"pebble","title":"Tea or coffee?","at":"\#(When.iso(noon - ago))"\#(more)}"#)!)
    }

    func testAQuestionIsToldOnceAndTakenAwayWhenAnswered() {
        var r = InboxRead()
        let first = r.take([item(1, "old", ago: 4000), item(2, "q"), item(3, "n", "notify"), item(4, "p", "photo"), item(5, "done", more: #","answered":{"choice":"Tea"}"#)], from: 0, seq: 5, now: noon)
        XCTAssertEqual(first.new.map(\.id), ["q", "n"])
        XCTAssertTrue(first.over.isEmpty)
        XCTAssertEqual(r.after, 1, "what is up is looked at again")
        // The same page again says nothing new.
        XCTAssertTrue(r.take([item(2, "q"), item(3, "n", "notify")], from: 1, seq: 5, now: noon).new.isEmpty)
        // Answered on the phone, and the other taken back by its silicon.
        let then = r.take([item(2, "q", more: #","answered":{"choice":"Coffee"}"#), item(6, "next")], from: 1, seq: 6, now: noon)
        XCTAssertEqual(then.over, ["n", "q"])
        XCTAssertEqual(then.new.map(\.id), ["next"])
        XCTAssertEqual(InboxRead(r.json), r)
        XCTAssertEqual(r.after, 5)
    }

    func testAPermitWaitsLongerThanNews() {
        var r = InboxRead()
        let more = #","part":"apps","target":"m1","text":"Which apps there are""#
        XCTAssertEqual(r.take([item(1, "old", "permit", ago: 13 * 3600), item(2, "p", "permit", ago: 3 * 3600)], from: 0, seq: 2, now: noon).new.map(\.id), ["p"])
        XCTAssertEqual(r.after, 1, "it is read again until it is answered")
        XCTAssertEqual(r.take([], from: 1, seq: 2, now: noon).over, ["p"])
        // What is asked, and of which device.
        let i = item(2, "p", "permit", more: more)
        XCTAssertEqual(i.target, "m1")
        XCTAssertEqual(i.part, "apps")
    }

    func testAListInPagesTakesNothingAwayThatIsOnAnother() {
        var r = InboxRead(last: 10, up: ["a": 4, "b": 60])
        XCTAssertEqual(r.after, 3)
        XCTAssertTrue(r.take([item(4, "a")], from: 3, seq: 50, now: noon).over.isEmpty, "b comes on the next page")
        XCTAssertTrue(r.take([item(60, "b")], from: 50, seq: 60, now: noon).over.isEmpty, "and a was on the last one")
    }

    func testTheAnswersOfAQuestion() {
        XCTAssertEqual(item(1, "q").choices, ["Yes", "No"])
        XCTAssertEqual(item(1, "q", more: #","options":["Tea","Coffee","Water","Milk"]"#).choices, ["Tea", "Coffee", "Water"])
    }

    func testWhatASiliconDoes() {
        XCTAssertEqual(Doing(.of(["say": "Using git", "since": "2026-12-25T12:00:00Z"]))?.say, "Using git")
        XCTAssertNil(Doing(.null))
        XCTAssertNil(Doing(.of(["say": ""])))
    }

    // ---------- chats that wait in Requests ----------

    func testAChatInRequestsIsReadWithoutTellingWhoWrote() {
        let request = Invitation(.of(["kind": "request", "id": "cid-1", "cid": "cid-1", "title": "Hal"]))
        let group = Invitation(.of(["kind": "group", "id": "g-1", "cid": "cid-2", "title": "Friends"]))
        // They come with the list of chats, beside what Silicon DM holds back, which has no chat yet.
        let list = Rail(.of(["dm": true, "items": JSON.array([]), "invitations": JSON.array([.of(["kind": "request", "id": "cid-1", "cid": "cid-1"]), .of(["kind": "request", "id": "r-9"])])])).invitations
        XCTAssertEqual(list.map(\.cid), ["cid-1", nil])
        var s = Strangers()
        XCTAssertTrue(s.isEmpty)
        s.heard([request, group])
        XCTAssertTrue(s.wait(cid: "cid-1", listed: []))
        XCTAssertFalse(s.wait(cid: "cid-2", listed: []), "an invitation to a group is no chat of a stranger's")
        XCTAssertFalse(s.wait(cid: "cid-3", listed: []), "a chat that is only new")
        XCTAssertFalse(s.wait(cid: nil, listed: []))
        // Answered, it is out of Requests: declined it still tells nobody, accepted it is in the list.
        s.heard([])
        XCTAssertTrue(s.wait(cid: "cid-1", listed: []))
        XCTAssertFalse(s.wait(cid: "cid-1", listed: [RailItem(.of(["key": "c:cid-1", "cid": "cid-1"]))]))
    }
}
