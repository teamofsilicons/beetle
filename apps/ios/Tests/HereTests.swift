import UserNotifications
import XCTest
@testable import Beetle

/// One place makes the noise: what this phone tells Beetle of who is there, and what it does as told.
@MainActor
final class HereTests: XCTestCase {
    private var clock = Date(timeIntervalSince1970: 1_800_000_000)
    private var sent: [Here.Word] = []
    private var slow: Duration?
    private var lost = false

    private func here(every: TimeInterval = 30, speaks: Bool = true) -> Here {
        Here(every: every, now: { self.clock }, mayNotify: { speaks }, send: { w in
            self.sent.append(w)
            if let s = self.slow { try? await Task.sleep(for: s) }
            return !self.lost
        })
    }

    func testWhatItSays() async throws {
        let h = here()
        h.opened()
        await h.told()
        XCTAssertEqual(sent.map(\.here), [false], "the feed is open with Beetle behind other apps")
        h.came()
        await h.settle()
        XCTAssertEqual(sent.last, .init(here: true, idle: 0, speaks: true))
        XCTAssertEqual(sent.last?.json, JSON.of(["here": true, "idle": 0, "speaks": true, "notices": "on", "front": true, "items": true]))

        // Touches in a row are no news; the first after a while is.
        clock += 4; h.touch(); clock += 9; h.touch()
        await h.settle()
        XCTAssertEqual(sent.count, 2)
        clock += 10; h.touch()
        await h.settle()
        XCTAssertEqual(sent.count, 3)
        XCTAssertEqual(sent.last?.idle, 0)

        // The feed was cut off and is back: said again, with how long nobody touched it.
        clock += 47; h.opened()
        await h.told()
        XCTAssertEqual(sent.last, .init(here: true, idle: 47, speaks: true))

        // Locked, or another app: at once, and once.
        clock += 3; h.left(); h.left()
        await h.told()
        XCTAssertEqual(sent.last, .init(here: false, idle: 50, speaks: true))
        XCTAssertEqual(sent.count, 5)
        clock += 60; h.touch()
        await h.settle()
        XCTAssertEqual(sent.count, 5, "nothing while it is not in front")
        h.came()
        await h.settle()
        XCTAssertEqual(sent.last, .init(here: true, idle: 0, speaks: true))
        h.forget()
    }

    func testItGoesOnSayingSoWhileInFront() async throws {
        let h = here(every: 0.05, speaks: false)
        h.came()
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertGreaterThan(sent.count, 2)
        XCTAssertEqual(sent.last?.speaks, false)
        h.left()
        await h.told()
        let n = sent.count
        XCTAssertEqual(sent.last?.here, false)
        try await Task.sleep(for: .milliseconds(250))
        XCTAssertEqual(sent.count, n)
    }

    /// A word that did not get there goes again at the next beat, until it does: also that nobody is here.
    func testALostWordIsSaidAgain() async throws {
        let h = here(every: 0.08)
        h.came()
        await h.told()
        lost = true
        h.left()
        await h.told()
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertGreaterThan(sent.filter { !$0.here }.count, 2)
        lost = false
        try await Task.sleep(for: .milliseconds(160))
        let n = sent.count
        try await Task.sleep(for: .milliseconds(300))
        XCTAssertEqual(sent.count, n, "heard: no more of it")
        XCTAssertEqual(sent.last?.here, false)
    }

    /// Left while the first word is still on its way: the last one Beetle hears is that nobody is here.
    func testTheNewestWordIsTheLastToArrive() async throws {
        slow = .milliseconds(120)
        let h = here()
        h.came()
        await h.settle(30)
        h.touch(); h.left()
        await h.told()
        XCTAssertEqual(sent.map(\.here), [true, false])
    }

    func testAPhoneLeftOnADeskIsNotAttended() {
        let h = here()
        XCTAssertFalse(h.attended)
        h.came()
        XCTAssertTrue(h.attended)
        clock += 119
        XCTAssertTrue(h.attended)
        clock += 2
        XCTAssertFalse(h.attended, "the chat on it is not seen")
        h.touch()
        XCTAssertTrue(h.attended)
        h.left()
        XCTAssertFalse(h.attended)
    }

    func testHowItIsToNotify() {
        let h = here()
        XCTAssertFalse(h.quiet, "until Beetle has said")
        XCTAssertFalse(h.knows)
        h.heard(.of(["type": "attention", "how": "quiet", "rings": true]))
        XCTAssertTrue(h.quiet)
        XCTAssertTrue(h.knows)
        h.heard(.of(["type": "attention", "how": "not"]))
        XCTAssertTrue(h.quiet)
        h.heard(.of(["type": "attention", "how": "aloud"]))
        XCTAssertFalse(h.quiet)
        h.heard(.of(["type": "attention", "how": "quiet"]))
        h.closed()
        XCTAssertFalse(h.quiet, "nobody says so any more")
        XCTAssertFalse(h.knows)
    }

    // ---------- the sound ----------

    func testSeveralAtOnceMakeOneSound() throws {
        let d = try XCTUnwrap(UserDefaults(suiteName: "here-tests"))
        d.removePersistentDomain(forName: "here-tests")
        let t = Date()
        XCTAssertEqual(NotifyKit.voice(quiet: true, now: t, in: d), .quiet)
        XCTAssertEqual(NotifyKit.voice(quiet: false, now: t, in: d), .aloud, "a quiet one was no sound")
        XCTAssertEqual(NotifyKit.voice(quiet: false, now: t + 1, in: d), .soft)
        XCTAssertEqual(NotifyKit.voice(quiet: false, now: t + 2.9, in: d), .soft)
        XCTAssertEqual(NotifyKit.voice(quiet: false, now: t + 3.1, in: d), .aloud)
        // The clock was set back: it does not keep the phone silent.
        XCTAssertEqual(NotifyKit.voice(quiet: false, now: t - 3600, in: d), .aloud)
        d.removePersistentDomain(forName: "here-tests")
    }

    private func push(_ pairs: KeyValuePairs<String, Any?> = [:]) -> UNMutableNotificationContent {
        // As Beetle sends it (server/apns.js): a quiet one comes without a sound.
        let c = UNMutableNotificationContent()
        c.title = "Beetle"; c.body = "New message"
        var b: [String: Any] = ["type": "message", "key": "c:c:ana::c:bo", "for": "c:bo"]
        for (k, v) in pairs { b[k] = v }
        if b["quiet"] == nil { c.sound = .default } else { c.interruptionLevel = .passive }
        // Through JSON, as from Apple.
        let whole = try! JSONSerialization.jsonObject(with: JSONSerialization.data(withJSONObject: ["beetle": b])) as! [String: Any]
        c.userInfo = whole
        return c
    }

    private func rail(unread: Int = 1, muted: Bool = false, mine: Bool = false, stale: Bool = false, hidden: Bool = false) -> Rail {
        let item = JSON.of(["key": "c:c:ana::c:bo", "kind": "carbon", "id": "c:ana", "title": "Ana Ruiz", "unread": unread, "muted": muted ? true : nil,
                            "last": JSON.of(["text": "Can we talk?", "at": "2026-12-25T03:00:00.000Z", "mine": mine, "from": JSON.of(["id": mine ? "c:bo" : "c:ana", "name": mine ? "Bo Chen" : "Ana Ruiz"])])])
        return Rail(.of(["items": JSON.array(hidden ? [] : [item]), "hidden": JSON.array(hidden ? [item] : []), "stale": stale]))
    }

    /// What the notification extension makes of a push. Never without words: iOS would show the push as it came, with its sound.
    func testAPushIsAloudOrQuiet() async {
        let key = "c:c:ana::c:bo"
        func sounded() { Config.defaults.removeObject(forKey: "sounded") }
        sounded()
        let aloud = await NotifyKit.message(push(), key: key, rail: rail())
        XCTAssertNotNil(aloud.sound)
        XCTAssertEqual(aloud.interruptionLevel, .active)
        XCTAssertEqual(aloud.body, "Can we talk?")
        // (With what is unread in the other accounts of whoever uses this simulator.)
        XCTAssertEqual(aloud.badge, NSNumber(value: 1 + AccountHere.elsewhere(but: SessionStore.shared.owner)))
        let next = await NotifyKit.message(push(), key: key, rail: rail())
        XCTAssertNil(next.sound, "right after the other one")
        XCTAssertEqual(next.interruptionLevel, .active, "but it comes up")

        for (why, content, list) in [
            ("asked for by Beetle", push(["quiet": true]), rail()), ("read elsewhere", push(), rail(unread: 0)), ("muted", push(), rail(muted: true)),
            ("off the list", push(), rail(hidden: true)), ("their own", push(), rail(unread: 0, mine: true)), ("gone", push(), Rail(.of(["items": JSON.array([])]))),
            ("quiet, and Silicon DM is away", push(["quiet": true]), rail(unread: 0, stale: true)),
        ] {
            sounded()
            let c = await NotifyKit.message(content, key: key, rail: list)
            XCTAssertNil(c.sound, why)
            XCTAssertEqual(c.interruptionLevel, .passive, why)
            XCTAssertFalse(c.body.isBlank, why)
            XCTAssertFalse(c.title.isBlank, why)
        }
        // The list is from before the message: nothing says it was read.
        sounded()
        let old = await NotifyKit.message(push(), key: key, rail: rail(unread: 0, stale: true))
        XCTAssertNotNil(old.sound)
        XCTAssertEqual(old.title, "Ana Ruiz")
        sounded()
    }

    /// Beetle pushes a moment before its list has the message: the line before it, or the carbon's own, is not what came.
    func testALineFromBeforeIsNeverToldAsTheNewOne() async {
        let key = "c:c:ana::c:bo", said = 1_798_167_600_000.0          // 2026-12-25T03:00:00Z, the list's newest line
        func sounded() { Config.defaults.removeObject(forKey: "sounded") }
        XCTAssertTrue(NotifyKit.has(rail(), key, at: said))
        XCTAssertTrue(NotifyKit.has(rail(), key, at: said + 900), "told by two clocks")
        XCTAssertTrue(NotifyKit.has(rail(), key, at: nil), "a push that doesn't say when")
        XCTAssertFalse(NotifyKit.has(rail(), key, at: said + 60_000))
        XCTAssertFalse(NotifyKit.has(rail(), "c:other", at: said))
        for list in [rail(), rail(unread: 0), rail(unread: 0, mine: true)] {
            sounded()
            let c = await NotifyKit.message(push(["at": said + 60_000]), key: key, rail: list)
            XCTAssertEqual(c.title, "Ana Ruiz")
            XCTAssertEqual(c.body, "New message")
            XCTAssertNotNil(c.sound)
        }
        sounded()
        let now = await NotifyKit.message(push(["at": said]), key: key, rail: rail())
        XCTAssertEqual(now.body, "Can we talk?")
        let muted = await NotifyKit.message(push(["at": said + 60_000]), key: key, rail: rail(muted: true))
        XCTAssertNil(muted.sound)
        sounded()
    }

    func testWhatASiliconSendsIsAloudOrQuiet() async {
        let item = InboxItem(.of(["id": "i1", "seq": 4, "kind": "ask", "title": "Book the 9:40?", "options": ["Yes", "No"], "silicon": JSON.of(["id": "si:scout", "name": "Scout", "kind": "silicon"])]))
        for (voice, sounds, level) in [(NotifyKit.Voice.aloud, true, UNNotificationInterruptionLevel.active), (.soft, false, .active), (.quiet, false, .passive)] {
            let c = await NotifyKit.fill(UNMutableNotificationContent(), item: item, state: PhoneState(), deviceId: "d", placed: nil, voice: voice)
            XCTAssertEqual(c?.sound != nil, sounds)
            XCTAssertEqual(c?.interruptionLevel, level)
            XCTAssertEqual(c?.body.contains("Book the 9:40?"), true)
        }
    }

    // ---------- what is taken away ----------

    private func shown(_ id: String, _ type: String = "message", key: String? = nil, item: String? = nil, seq: Int = 0, ago: TimeInterval = 60) -> NotifyKit.Shown {
        .init(id: id, type: type, key: key, item: item, seq: seq, date: clock - ago)
    }

    func testReadMessagesAreSweptAway() {
        let list = [("a", 2, false), ("b", 0, false), ("m", 3, true)].map { k, n, muted in RailItem(.of(["key": k, "unread": n, "muted": muted])) }
        let all = [
            shown("1", key: "a"), shown("2", key: "b"), shown("3", key: "b", ago: -1), shown("4", key: "gone"), shown("5", key: "m"),
            shown("waiting:b", key: "b"), shown("6", "ask", key: "b", item: "i1", seq: 3), shown("7"),
        ]
        XCTAssertEqual(NotifyKit.read(all, in: list, asked: clock), ["2", "4", "5"], "not one that came after the list was asked for, nor what waits to be sent, nor what a silicon asks")
    }

    func testAnsweredItemsAreTakenAway() {
        let inbox = [JSON.of(["id": "i2", "seq": 2, "kind": "ask", "answered": JSON.of(["choice": "Yes"])]), .of(["id": "i3", "seq": 3, "kind": "notify"]),
                     .of(["id": "q4", "seq": 4, "kind": "access"]), .of(["id": "q5", "seq": 5, "kind": "access"])]
        let all = [
            shown("answered", "ask", item: "i2", seq: 2), shown("stays", "notify", item: "i3", seq: 3), shown("allowed on the web", "access", item: "q4", seq: 4),
            shown("asked still", "access", item: "q5", seq: 5), shown("taken back", "ask", item: "i6", seq: 6), shown("came since", "ask", item: "i7", seq: 7, ago: -1),
            shown("rule:1", "notify", item: "rule:1"), shown("m", key: "a"),
        ]
        XCTAssertEqual(NotifyKit.from(all), 1)
        XCTAssertNil(NotifyKit.from([shown("rule:1", "notify", item: "rule:1"), shown("m", key: "a")]))
        let requests = [AccessRequest(.of(["id": "q5"]))]
        XCTAssertEqual(NotifyKit.over(all, inbox: inbox, requests: requests, asked: clock), ["answered", "allowed on the web", "taken back"])
        // Beetle gives fifty at a time: one further on is not taken for gone.
        let page = (1...50).map { JSON.of(["id": "p\($0)", "seq": $0, "kind": "notify"]) }
        XCTAssertEqual(NotifyKit.over([shown("later", "ask", item: "i60", seq: 60)], inbox: page, requests: [], asked: clock), [])
    }

    // ---------- after the feed was cut off ----------

    func testWhatCameWhileTheFeedWasOff() {
        func item(_ key: String, _ unread: Int, _ at: String, mine: Bool = false, muted: Bool = false, request: Bool = false) -> RailItem {
            RailItem(.of(["key": key, "unread": unread, "muted": muted, "request": request, "last": JSON.of(["text": "x", "at": at, "mine": mine])]))
        }
        let old = [item("a", 1, "10"), item("b", 0, "10"), item("c", 0, "10"), item("d", 0, "10"), item("e", 2, "10")]
        let now = [item("a", 2, "20"), item("b", 0, "20"), item("c", 1, "20", muted: true), item("d", 1, "20", mine: true), item("e", 2, "10"), item("new", 1, "20"), item("q", 1, "20", request: true)]
        XCTAssertEqual(RailItem.news(in: now, since: old).map(\.key), ["a", "new"])
        XCTAssertEqual(RailItem.news(in: now, since: now), [], "told once")
    }

    // ---------- the setting, and what this phone says of itself ----------

    func testTheSetting() {
        XCTAssertNil(PhoneState(.of(["devices": JSON.array([])])).waits, "an older Beetle: no such row")
        XCTAssertEqual(PhoneState(.of(["attention": JSON.of(["phone": "waits"])])).waits, true)
        XCTAssertEqual(PhoneState(.of(["attention": JSON.of(["phone": "always"])])).waits, false)
    }

    // ---------- dragged into a chat ----------

    func testWhatIsTakenWhenItIsDropped() {
        func kind(_ t: [String], named: Bool = false) -> String? { ChatDrag.kind(t, named: named)?.identifier }
        XCTAssertEqual(kind(["public.heic", "public.jpeg"]), "public.jpeg", "one that every device shows")
        XCTAssertEqual(kind(["public.png", "public.url"]), "public.png", "a picture out of a page")
        XCTAssertEqual(kind(["com.adobe.pdf"], named: true), "com.adobe.pdf")
        XCTAssertEqual(kind(["public.plain-text"], named: true), "public.plain-text", "a text file, by its name")
        XCTAssertNil(kind(["public.utf8-plain-text"]), "words go into the message box")
        XCTAssertNil(kind(["public.url"], named: true), "and so does a link")
    }

    func testThisPhoneSaysThatItHushes() async {
        let d = await Beetle.phone.device()
        XCTAssertEqual(d["hushes"], .bool(true))
    }
}

private extension Here {
    /// What was just begun has had time to go out.
    func settle(_ ms: Int = 60) async {
        try? await Task.sleep(for: .milliseconds(ms))
        if ms >= 60 { await told() }
    }
}

/// The same against a Beetle, with the carbon's browser beside this phone (StageCase).
@MainActor
final class HereStageTests: StageCase {
    private let ana = "c:c:ana::c:bo"

    override func tearDown() async throws {
        Beetle.repo.focus(nil, cid: nil)
        Beetle.here.left()
        await Beetle.here.told()
        try await super.tearDown()
    }

    private func anaWrites(_ words: String) async throws {
        try await run("const dm = st.dms.get(st.ring.accounts.get('c:bo').uuid); dm.say(dm.direct('c:ana'), 'c:ana', '\(words)'); return true")
        try await until("“\(words)” is here") { Beetle.repo.item(self.ana)?.last?.text == words }
    }

    private func unread(_ n: Int, _ why: String) async throws {
        var last = -1
        for _ in 0..<40 {
            last = Rail(try await Beetle.api.get("/api/rail")).items.first { $0.key == ana }?.unread ?? -1
            if last == n, Beetle.repo.item(ana)?.unread == n { return }
            try await Task.sleep(for: .milliseconds(150))
        }
        XCTFail("\(why): \(last) unread at Beetle, \(Beetle.repo.item(ana)?.unread ?? -1) here")
    }

    func testAChatIsReadOnlyWhileSomebodyIsThere() async throws {
        let item = try XCTUnwrap(Beetle.repo.item(ana))
        Beetle.here.came()
        Beetle.repo.focus(ana, cid: item.cid)
        await Beetle.here.told(); await Beetle.repo.focusTold()
        try await unread(0, "opened")
        try await anaWrites("One")
        try await unread(0, "seen as it came")

        // Locked with the chat open.
        Beetle.foreground = false
        Beetle.here.left(); Beetle.repo.tellFocus()
        await Beetle.here.told(); await Beetle.repo.focusTold()
        try await anaWrites("Two")
        try await unread(1, "nobody saw it")
        Beetle.foreground = true
        Beetle.here.came(); Beetle.repo.tellFocus()
        try await unread(0, "back in front of it")

        // Left open on a desk: nobody has touched the phone for four minutes.
        await Beetle.here.told()
        Beetle.here.forget()
        let start = Date()
        var clock = start
        let desk = Here(now: { clock })
        desk.came()
        clock = start + 240
        desk.opened()
        await desk.told()
        try await Task.sleep(for: .milliseconds(300))
        let model = ChatModel.of(ana)
        await model.load()
        try await anaWrites("Three")
        await model.load()
        try await Task.sleep(for: .milliseconds(500))
        let left = Rail(try await Beetle.api.get("/api/rail")).items.first { $0.key == self.ana }?.unread
        XCTAssertEqual(left, 1, "an empty desk reads nothing, and a refresh does not either")
        XCTAssertEqual(Beetle.repo.item(ana)?.unread, 1, "nor does this phone's own list, with its chat open")
        desk.touch()
        try await unread(0, "touched again")
        desk.forget()
    }

    /// On an iPad: the chat's own window goes behind Beetle's main one, where somebody goes on touching the screen.
    func testAChatInAWindowBehindIsNotRead() async throws {
        Beetle.here.came()
        let model = ChatModel.of(ana), page = ChatPageMark()
        model.start(page)
        await Beetle.here.told(); await Beetle.repo.focusTold()
        try await unread(0, "opened")
        try await anaWrites("In front")
        try await unread(0, "seen as it came")
        model.hid(page)
        Beetle.here.touch()
        await Beetle.repo.focusTold(); await Beetle.here.told()
        try await anaWrites("Behind")
        await model.load()
        try await unread(1, "nobody saw it there")
        model.resumed(page)
        try await unread(0, "in front again")
        model.stop(page)
        await Beetle.repo.focusTold()
        try await anaWrites("Closed")
        try await unread(1, "its page is gone")
        Beetle.here.forget()
    }

    func testThePlaceUsedLastSpeaks() async throws {
        let may = Beetle.here.mayNotify
        Beetle.here.mayNotify = { true }
        defer { Beetle.here.mayNotify = may }
        Beetle.here.came()
        await Beetle.here.told()
        try await until("this phone sounds") { !Beetle.here.quiet }
        try await run("pages.other ||= await st.open('other', { face: null, name: 'other' }); await pages.other.move(200, 200); await wait(300); await pages.other.move(260, 240); await pages.other.press(5, 5); return true")
        try await until("they went to their browser: this phone is quiet") { Beetle.here.quiet }
        // Back to the phone.
        Beetle.here.left()
        await Beetle.here.told()
        try await Task.sleep(for: .seconds(1))
        Beetle.here.came()
        try await until("and is where they are again") { !Beetle.here.quiet }
    }
}
