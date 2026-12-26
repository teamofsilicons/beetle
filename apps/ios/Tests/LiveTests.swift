import XCTest
@testable import Beetle

/// The app itself against a Beetle that runs here (BEETLE_DEV=1) with its stand-in Silicon DM: only when
/// BEETLE_LIVE says where it is (TEST_RUNNER_BEETLE_LIVE for xcodebuild), and only on this machine.
/// A silicon called scout, whose login is the pretend one the server's own tests use, asks things of this phone.
@MainActor
final class LiveTests: XCTestCase {
    private var base = ""

    override func setUp() async throws {
        guard let at = ProcessInfo.processInfo.environment["BEETLE_LIVE"], at.hasPrefix("http://127.0.0.1:") else { throw XCTSkip("No Beetle to try this on") }
        base = at
        UserDefaults.standard.set(at, forKey: "beetle-backend-url")
        Beetle.repo.adopt(SignIn(base: at, sid: "dev", accountId: "c:dev"))
        Beetle.foreground = true
    }

    override func tearDown() async throws { UserDefaults.standard.removeObject(forKey: "beetle-backend-url") }

    private func silicon(_ method: String, _ path: String, _ body: JSON? = nil) async throws -> (Int, JSON) {
        var req = URLRequest(url: URL(string: base + "/api/interface/v1" + path)!)
        req.httpMethod = method
        req.timeoutInterval = 60
        req.setValue("Bearer bif_" + String(repeating: "a", count: 48), forHTTPHeaderField: "Authorization")
        if let body { req.setValue("application/json", forHTTPHeaderField: "Content-Type"); req.httpBody = Data(body.text.utf8) }
        let (d, r) = try await URLSession.shared.data(for: req)
        return ((r as! HTTPURLResponse).statusCode, JSON.parse(String(decoding: d, as: UTF8.self)) ?? .null)
    }

    private func until(_ what: String, _ seconds: Double = 25, _ ok: () -> Bool) async throws {
        let end = Date().addingTimeInterval(seconds)
        while !ok() {
            if Date() > end { return XCTFail("still not: \(what)") }
            try await Task.sleep(nanoseconds: 200_000_000)
        }
    }

    /// This phone registered, with these parts allowed for scout.
    private func ready(_ parts: [String]) async throws -> String {
        Beetle.repo.startFeed()
        Beetle.phone.restore()
        // What iOS is asked before this phone says it is here: each has to answer, or be given up on.
        await Beetle.phone.sync()
        try await until("this phone is among the devices") { Beetle.phone.state.devices.contains { $0.this } }
        let id = Beetle.prefs.deviceId
        try await Beetle.api.put("/api/phone/access/silicons/scout", Beetle.phone.marks(Dictionary(uniqueKeysWithValues: parts.map { ($0, "yes") })))
        await Beetle.phone.sync()
        // A part this device doesn't have (a simulator has no motion sensors) is not among them at all.
        let marks = Beetle.phone.state.silicons.first { $0.handle == "scout" }?.access
        for p in parts { XCTAssertEqual(marks?[p], p == "sensors" && !PhoneSignals.hasSensors ? nil : "yes", p) }
        return id
    }

    // ---------- the phone's parts and rules ----------

    func testASiliconUsesThePartsItMay() async throws {
        _ = try await ready(["clipboard", "device", "apps", "sensors", "calendar"])
        let wrote = try await silicon("POST", "/phone/actions", .of(["carbon": "c:dev", "part": "clipboard", "action": "write", "args": JSON.of(["text": "the code is 4417"]), "wait": 20]))
        XCTAssertEqual(wrote.1.s("state"), "done", wrote.1.text)
        XCTAssertTrue(UIPasteboard.general.hasStrings)
        let how = try await silicon("POST", "/phone/actions", .of(["carbon": "c:dev", "part": "device", "action": "state", "wait": 20]))
        XCTAssertEqual(how.1.s("state"), "done", how.1.text)
        XCTAssertNotNil(how.1["result"].object)
        let apps = try await silicon("POST", "/phone/actions", .of(["carbon": "c:dev", "part": "apps", "action": "list", "wait": 20]))
        XCTAssertEqual(apps.1.s("state"), "done", apps.1.text)
        XCTAssertNotNil(apps.1["result"]["installed"].arrayOrNil)
        // iOS was never asked for the calendar here, and lets no app change the ringer.
        let cal = try await silicon("POST", "/phone/actions", .of(["carbon": "c:dev", "part": "calendar", "action": "list", "wait": 20]))
        XCTAssertNotEqual(cal.1.s("state"), "done", cal.1.text)
        let ring = try await silicon("POST", "/phone/actions", .of(["carbon": "c:dev", "part": "device", "action": "ringer", "wait": 20]))
        XCTAssertEqual(ring.1.s("state"), "refused", ring.1.text)
        XCTAssertFalse(ring.1.s("error").isEmpty)
    }

    func testWhatNeedsBeetleOpenWaitsForIt() async throws {
        _ = try await ready(["clipboard"])
        Beetle.foreground = false
        let asked = try await silicon("POST", "/phone/actions", .of(["carbon": "c:dev", "part": "clipboard", "action": "write", "args": JSON.of(["text": "later"]), "wait": 0]))
        let id = asked.1.s("id")
        XCTAssertFalse(id.isEmpty, asked.1.text)
        // What the notification extension reads as the push for it comes.
        let inbox = try await Beetle.api.get(Beetle.prefs.inboxPath)["items"].array
        XCTAssertTrue(inbox.contains { $0.s("id") == id }, "\(inbox.count) things, not this one")
        await Beetle.phone.sync()
        var state = ""
        for _ in 0..<40 where state != "waiting" {
            state = try await silicon("GET", "/phone/actions/\(id)?carbon=c:dev").1.s("state")
            try await Task.sleep(nanoseconds: 250_000_000)
        }
        XCTAssertEqual(state, "waiting")
        Beetle.foreground = true
        Beetle.phone.performWaiting()
        let done = try await silicon("GET", "/phone/actions/\(id)?carbon=c:dev&wait=20")
        XCTAssertEqual(done.1.s("state"), "done", done.1.text)
    }

    func testARuleOfSeveralConditions() async throws {
        _ = try await ready(["triggers", "apps"])
        // One iOS could never tell is refused as it is set, saying which.
        let light = try await silicon("POST", "/phone/rules", .of(["carbon": "c:dev", "when": JSON.of(["kind": "signal", "name": "light", "below": 3])]))
        XCTAssertEqual(light.0, 409, light.1.text)
        let app = try await silicon("POST", "/phone/rules", .of(["carbon": "c:dev", "when": JSON.of(["kind": "app", "name": "Some App Nobody Has"])]))
        XCTAssertEqual(app.0, 409, app.1.text)
        // One it can: it holds now, and is told as it begins to.
        let set = try await silicon("POST", "/phone/rules", JSON.parse(#"{ "carbon": "c:dev", "when": { "all": [ { "kind": "between", "from": "00:00", "to": "24:00" }, { "not": { "kind": "app", "name": "WhatsApp" } } ] } }"#)!)
        XCTAssertEqual(set.0, 200, set.1.text)
        let id = set.1["rule"].s("id")
        await Beetle.phone.sync()
        try await until("the rule is here") { Beetle.phone.state.rules.contains { $0.id == id } }
        let rule = try XCTUnwrap(Beetle.phone.state.rules.first { $0.id == id })
        XCTAssertNotNil(rule.says)
        XCTAssertEqual(rule.who?.id, "si:scout")
        Config.defaults.set(["\(id)|\(rule.when.hashed)": false], forKey: "phone_held")
        await Beetle.phone.weigh()
        let events = try await silicon("GET", "/phone/events?carbon=c:dev").1["events"].array
        let mine = events.first { $0.s("rule") == id }
        XCTAssertEqual(mine?.s("event"), "began", events.map(\.text).joined())
        XCTAssertEqual(mine?.s("says"), rule.says)
        _ = try await silicon("DELETE", "/phone/rules/\(id)?carbon=c:dev")
    }

    /// The silicon adds a part to its request while the first is on the screen: the yes is for what was shown.
    func testAYesIsOnlyForWhatWasShown() async throws {
        _ = try await ready(["clipboard"])
        let phone = Beetle.phone
        func ask(_ part: String) async throws { let r = try await silicon("POST", "/phone/requests", .of(["carbon": "c:dev", "caps": [part], "why": "to plan the week"])); XCTAssertEqual(r.0, 200, r.1.text) }
        for part in ["contacts", "reminders"] { await phone.setAccess("scout", part, "ask") }
        try await ask("contacts")
        await phone.sync()
        let shown = try XCTUnwrap(phone.state.requests.first { $0.handle == "scout" && $0.caps.contains("contacts") })
        try await ask("reminders")
        await phone.sync()
        let more = try XCTUnwrap(phone.state.requests.first { $0.handle == "scout" && $0.caps.contains("reminders") })
        XCTAssertEqual(more.caps.sorted(), (shown.caps + ["reminders"]).sorted(), "one request, with more in it")
        func marks() -> [String: String]? { phone.state.silicons.first { $0.handle == "scout" }?.access }
        if more.id != shown.id {
            // One for a certain device gets a new name with it: the older yes is for nothing.
            let old = await phone.answerRequest(shown.id, "allow", parts: shown.caps) { XCTFail($0) }
            XCTAssertEqual(old, [])
            XCTAssertEqual(marks()?["contacts"], "ask")
        }
        let set = await phone.answerRequest(more.id, "allow", parts: shown.caps) { XCTFail($0) }
        XCTAssertEqual(set, shown.caps)
        XCTAssertEqual(marks()?["contacts"], "yes")
        XCTAssertEqual(marks()?["reminders"], "ask", "never shown, so never allowed")
        // How it stands on this very device is told with it, and every part of every device by name.
        let this = try XCTUnwrap(phone.state.devices.first(where: \.this))
        XCTAssertEqual(this.marks?["scout"]?["contacts"], "yes")
        XCTAssertTrue(phone.state.allCaps.contains { $0.id == "contacts" && !$0.label.isEmpty })
        await phone.setAccess("scout", "contacts", "ask")
    }

    // ---------- the carbon's computers ----------

    /// With test/standins/computer.js running as one of them, scout allowed everything on it.
    func testATerminalAndACommandAreFollowedAndStopped() async throws {
        let them = Computers.shared
        await them.load()
        guard let mac = them.state.computers.first(where: \.online)?.id else { throw XCTSkip("No computer is on") }
        let made = try await silicon("POST", "/computer/terminals", .of(["carbon": "c:dev", "device": mac, "name": "build", "why": "To try it."]))
        XCTAssertEqual(made.0, 200, made.1.text)
        let id = made.1.so("id") ?? made.1["terminal"].s("id")
        _ = try await silicon("POST", "/computer/terminals/\(id)/input", .of(["text": "echo beetle-$((40+2))", "keys": JSON.array([.string("enter")])]))
        await them.load()
        let w = try XCTUnwrap(them.work(id))
        let watch = TerminalWatch()
        let follow = Task { await watch.follow(w) { _ in } }
        try await until("what it prints is here") { watch.lines.contains { $0.runs.map(\.text).joined().contains("beetle-42") } }
        XCTAssertTrue(watch.live)
        await them.stop(w)
        try await until("it is over") { them.state.all.first { $0.id == id }?.over ?? true }
        follow.cancel()

        let job = try await silicon("POST", "/computer/jobs", .of(["carbon": "c:dev", "device": mac, "kind": "run", "args": JSON.of(["command": "for i in 1 2 3; do echo line $i; done; sleep 30"]), "background": true, "wait": 0]))
        XCTAssertEqual(job.0, 200, job.1.text)
        let jid = job.1.so("id") ?? job.1["job"].s("id")
        await them.load()
        let j = try XCTUnwrap(them.work(jid), job.1.text)
        let printed = TerminalWatch()
        let along = Task { await printed.follow(j) { _ in } }
        try await until("its lines are here") { printed.lines.contains { $0.runs.map(\.text).joined() == "line 3" } }
        await them.stop(j)
        try await until("it is over too") { them.state.all.first { $0.id == jid }?.over ?? true }
        along.cancel()
    }

    // ---------- the interface a silicon made ----------

    func testAnInterfaceIsReadChangedAndTold() async throws {
        let made = JSON.parse(#"{ "theme": { "accent": "violet" }, "hidden": [], "actions": [{ "id": "todos", "label": "To-dos", "icon": "list-checks", "place": "header", "opens": "todos" }], "panels": [{ "id": "todos", "title": "To-dos", "place": "sheet", "layout": { "type": "list", "id": "week", "key": "todos", "check": true, "add": "Add a to-do", "remove": true } }] }"#)!
        let put = try await silicon("PUT", "/standard?carbon=c:dev", .of(["standard": made]))
        XCTAssertEqual(put.0, 200, put.1.text)
        let s = ChatStandard(base: "/api/silicons/scout")
        await s.load()
        XCTAssertEqual(s.now.buttons("header").first?.opens, "todos")
        let list = try XCTUnwrap(s.now.panel("todos")?.layout)
        let had = s.now.rows(list).count
        s.tell(s.now.add("todos", list, "Buy flowers", by: "c:dev"))
        XCTAssertEqual(s.now.rows(list).count, had + 1, "there at once")
        try await until("Beetle has it") { s.now.going.isEmpty }
        XCTAssertEqual(s.now.rows(list).last?.text, "Buy flowers")
        let again = ChatStandard(base: "/api/silicons/scout")
        await again.load()
        XCTAssertEqual(again.now.rows(list).last?.text, "Buy flowers", "kept, and read by another device")
        let row = try XCTUnwrap(again.now.rows(list).last)
        again.tell(again.now.check("todos", list, row.id, true))
        try await until("ticked") { again.now.going.isEmpty }
        XCTAssertEqual(again.now.rows(list).last?.checked, true)
        _ = try await silicon("DELETE", "/custom?carbon=c:dev")
        await again.load()
        XCTAssertTrue(again.now.panels.isEmpty, "back to Beetle's own look")
    }

    /// The three of docs/standard-interface.md, as Beetle checks them and hands them on.
    func testTheThreeExamplesComeThroughAsWritten() async throws {
        for (name, text) in [("trip", StandardTests.trip), ("todos", StandardTests.todos), ("run", StandardTests.run)] {
            let made = try XCTUnwrap(JSON.parse(text))
            let put = try await silicon("PUT", "/standard?carbon=c:dev", .of(["standard": made]))
            XCTAssertEqual(put.0, 200, put.1.text)
            for wide in [false, true] {
                let s = ChatStandard(base: "/api/silicons/scout")
                s.room(wide)
                await s.load()
                try await until("\(name) is read") { !s.now.isEmpty }
                XCTAssertEqual(s.now.panels.count, made["panels"].array.count, name)
                XCTAssertEqual(s.now.theme["accent"], made["theme"].so("accent"), name)
                XCTAssertEqual(s.columns.map(\.id), wide && name == "todos" ? ["todos"] : [], name)
                func count(_ p: StandardPart) -> Int { 1 + p.children.map(count).reduce(0, +) }
                func count(_ j: JSON) -> Int { 1 + j["children"].array.map(count).reduce(0, +) }
                XCTAssertEqual(s.now.panels.map { count($0.layout) }, made["panels"].array.map { count($0["layout"]) }, "no part of \(name) is lost")
            }
        }
        _ = try await silicon("DELETE", "/custom?carbon=c:dev")
    }

    func testAGroupSeesOneInterfaceAndAnOpenPanelChanges() async throws {
        let made = try XCTUnwrap(JSON.parse(StandardTests.todos))
        let put = try await silicon("PUT", "/standard?group=g:launch", .of(["standard": made]))
        XCTAssertEqual(put.0, 200, put.1.text)
        let m = ChatModel.of("c:g:launch")
        let page = ChatPageMark()
        m.start(page)
        try await until("the group's interface is here") { m.standard.now.panel("todos") != nil }
        XCTAssertTrue(m.standard.now.group)
        XCTAssertEqual(m.standard.now.panel("todos")?.by, "si:scout")
        // Its silicon changes it while the panel is open: heard on the chat's own stream.
        let next = made.merging(.object(["panels": .array(made["panels"].array.map { $0.s("id") == "todos" ? $0.merging(["title": "This week’s"]) : $0 })]))
        let again = try await silicon("PUT", "/standard?group=g:launch", .of(["standard": next]))
        XCTAssertEqual(again.0, 200, again.1.text)
        try await until("the panel changed") { m.standard.now.panel("todos")?.title == "This week’s" }
        // What someone adds is everyone's, and says who added it.
        let list = m.standard.now.panel("todos")!.layout.children[0]
        let had = m.standard.now.rows(list).count
        m.standard.tell(m.standard.now.add("todos", list, "Book the hall", by: "c:dev"))
        try await until("it is kept") { m.standard.now.going.isEmpty }
        XCTAssertEqual(m.standard.now.rows(list).count, had + 1)
        XCTAssertEqual(m.standard.now.rows(list).last?.by, "c:dev")
        m.stop(page)
        _ = try await silicon("DELETE", "/custom?group=g:launch")
    }

    // ---------- what Beetle answers, read by the app ----------

    private let ana = "/api/chats/c%3Aana%3A%3Ac%3Adev"

    func testChatsAnswerWhatTheAppReads() async throws {
        let features = Features(try await Beetle.api.get("/api/chat/features"))
        XCTAssertTrue(features.pins && features.shared && features.search && features.contacts && features.stickers)
        let packs = try await Beetle.api.get("/api/stickers").list("items", StickerPack.init)
        XCTAssertFalse(packs.first?.stickers.isEmpty ?? true)
        let h = History(try await Beetle.api.get("\(ana)/chat?peek=1"))
        XCTAssertFalse(h.entries.isEmpty)
        for kind in SharedKind.allCases {
            let page = EntryPage(try await Beetle.api.get(FindPaths.shared(ana, kind)))
            XCTAssertFalse(page.items.isEmpty, "\(kind)")
            XCTAssertTrue(page.items.contains { !SharedThing.of($0, kind).isEmpty }, "\(kind)")
        }
        let doors = EntryPage(try await Beetle.api.get(FindPaths.search(ana, "door")))
        XCTAssertFalse(doors.items.isEmpty)
        let found = FoundPage(try await Beetle.api.get(FindPaths.everywhere("door")))
        XCTAssertFalse(found.items.isEmpty)
        XCTAssertFalse(found.items[0].who.label.isEmpty)
        let named = Mentions.named(try await Beetle.api.get(FindPaths.mentions("a")))
        XCTAssertEqual(named.first { $0.id == "c:ana" }?.label, "Ana")
        await Contacts.shared.load()
        // (The repo's features are not read here.)
        let saved = try await Beetle.api.get("/api/contacts").list("items", Who.init)
        XCTAssertFalse(saved.isEmpty)
    }

    func testAPinAndAStickerOnRealMessages() async throws {
        let h = History(try await Beetle.api.get("\(ana)/chat?peek=1"))
        let code = try XCTUnwrap(h.entries.last { $0.code != nil }?.code)
        try await Beetle.api.put(FindPaths.pin(ana, code), .object([:]))
        let pins = EntryPage(try await Beetle.api.get(FindPaths.pins(ana)))
        XCTAssertTrue(pins.items.contains { $0.code == code && $0.pinned != nil && $0.pinned?.by == nil })
        let packs = try await Beetle.api.get("/api/stickers").list("items", StickerPack.init)
        let s = try XCTUnwrap(packs.first?.stickers.first)
        let o = Outgoing(text: "", attachments: [s.attachment])
        let sent = Entry(try await Beetle.api.post("\(ana)/chat?account=c%3Adev", o.body))
        XCTAssertEqual(sent.attachments.first?.sticker?.id, s.id)
    }

    func testARequestIsReadAnsweredAndSaved() async throws {
        let repo = Beetle.repo
        await repo.loadRail()
        await repo.loadInbox()
        // Someone the stand-in's carbon never wrote to, read without telling them.
        let inv = try XCTUnwrap(repo.invitations.first { $0.kind == "request" && $0.item != nil })
        let key = inv.item!.key
        XCTAssertNil(repo.items.first { $0.key == key }, "not among the chats before it is accepted")
        let m = ChatModel.of(key)
        await m.load()
        XCTAssertFalse(m.entries.isEmpty)
        XCTAssertTrue(m.asked)
        await repo.loadRail()
        XCTAssertEqual(repo.request(key)?.unread, inv.unread, "reading it marked nothing read")
        repo.answer(inv, "accept")
        XCTAssertNil(repo.request(key), "gone from the requests at once")
        try await until("it is a chat of the list") { repo.items.contains { $0.key == key && !$0.request } }
    }

    // ---------- the viewer ----------

    /// The real page in a real web view, for a sheet in an app this sign-in never asked for: its button
    /// reaches the app, and the same sheet comes back under a new sign-in. Nothing is shown on screen.
    func testAnAppNeverAskedForIsSignedInToFromTheViewer() async throws {
        await Access.shared.load(now: true)
        XCTAssertEqual(Access.shared.state("calc"), .notAsked)
        XCTAssertEqual(Access.shared.state("present"), .denied)
        let sheet = "https://calc.teamofsilicons.com/s/budget202612"
        XCTAssertFalse(Access.shared.opens(try XCTUnwrap(URL(string: sheet))))
        let m = OpenSheetModel(what: .link(sheet))
        defer { m.ended() }
        var asked = 0
        m.signIn = { asked += 1 }
        m.load()
        try await until("the page says what is in the way") { !m.loading && m.bar.web == sheet }
        _ = try await m.web.evaluateJavaScript("[...document.querySelectorAll('button')].find((b) => b.textContent.includes('Sign in again')).click(); 1")
        try await until("its button reached the app") { asked == 1 }

        // Signed in again: the page's old session goes, what it keeps of unsaved words stays.
        _ = try await m.web.evaluateJavaScript("localStorage.setItem('mark', 'kept'); window.before = 1; 1")
        let cookies = m.web.configuration.websiteDataStore.httpCookieStore
        await cookies.setCookie(try XCTUnwrap(HTTPCookie(properties: [.name: "beetle_sid", .value: "ended", .domain: "127.0.0.1", .path: "/"])))
        let held = await cookies.allCookies().contains { $0.value == "ended" }
        XCTAssertTrue(held, "the page has a session of its own")
        m.again()
        XCTAssertTrue(m.loading)
        try await until("the same sheet is back") { !m.loading }
        XCTAssertEqual(m.bar.web, sheet)
        XCTAssertNil(m.problem)
        let there = try await m.web.evaluateJavaScript("[localStorage.getItem('mark'), String(window.before), location.hash].join(' ')") as? String
        XCTAssertEqual(there, "kept undefined #u=\(sheet.enc)&bare=1")
        let ended = await cookies.allCookies().contains { $0.value == "ended" }
        XCTAssertFalse(ended)
    }

    // ---------- a call on several devices ----------

    /// Needs the stand-in for Silicon Ring too (BEETLE_LIVE_RING), whose calls have real audio on this machine.
    func testACallMovesHereAndAway() async throws {
        guard let ring = ProcessInfo.processInfo.environment["BEETLE_LIVE_RING"], ring.hasPrefix("http://127.0.0.1:") else { throw XCTSkip("No Ring to try this on") }
        func stand(_ path: String) async throws -> JSON {
            let (d, _) = try await URLSession.shared.data(from: URL(string: ring + path)!)
            return JSON.parse(String(decoding: d, as: UTF8.self)) ?? .null
        }
        let calls = Beetle.calls
        let id = try await stand("/dev/begin").s("ringid")
        Beetle.repo.startFeed()
        try await Beetle.api.post("/api/calls/\(id)/media", .of(["client": "mac-1", "name": "MacBook Pro"]))
        try await until("the call on the Mac is offered here") { calls.elsewhere?.device == "MacBook Pro" }
        XCTAssertEqual(calls.elsewhere?.title, "Scout")

        calls.go(.move(try XCTUnwrap(calls.elsewhere)))
        XCTAssertNil(calls.elsewhere, "not offered while it is on here")
        try await until("its audio is here") { calls.now?.joined == true }
        XCTAssertEqual(calls.now?.phase, .on)
        var on = try await Beetle.api.get("/api/calls").list("calls", OnCall.init)
        XCTAssertEqual(on.first?.client, Calls.client)
        XCTAssertEqual(on.first?.device, EverywhereDevice.name)

        // The Mac takes it back: let go of here, never left.
        try await Beetle.api.post("/api/calls/\(id)/media", .of(["client": "mac-1", "name": "MacBook Pro", "take": true]))
        try await until("this phone let go of it") { !calls.busy }
        XCTAssertEqual(calls.now?.words, "Moved to MacBook Pro")
        try await until("it is offered again") { calls.elsewhere?.device == "MacBook Pro" }
        var left = try await stand("/dev/state").i("left")
        XCTAssertEqual(left, 0, "leaving would have ended the call there")
        on = try await Beetle.api.get("/api/calls").list("calls", OnCall.init)
        XCTAssertEqual(on.first?.client, "mac-1")

        // Joining again without being asked to take it is refused, with where it is.
        do {
            _ = try await Beetle.api.post("/api/calls/\(id)/media", .of(["client": Calls.client]))
            XCTFail("taken back")
        } catch let e as ApiError {
            XCTAssertEqual(e.code, "call_moved")
            XCTAssertEqual(e.device, "MacBook Pro")
        }

        // Here once more, and hung up: that does leave it.
        calls.go(.move(try XCTUnwrap(calls.elsewhere)))
        try await until("its audio is here again") { calls.now?.joined == true }
        calls.end()
        for _ in 0..<50 where left == 0 {
            try await Task.sleep(nanoseconds: 200_000_000)
            left = try await stand("/dev/state").i("left")
        }
        XCTAssertEqual(left, 1)
        try await until("nothing is offered") { calls.elsewhere == nil && !calls.busy }
    }

    func testWhoRingsIsAsked() async throws {
        let said = try await Beetle.api.get("/api/calls/rings?platform=ios&ring_app=false")
        XCTAssertEqual(said.so("by"), "beetle")
    }

    func testAccessComputersAndMinds() async throws {
        let access = AppsAccess(try await Beetle.api.get("/api/access"))
        XCTAssertEqual(access.state("present"), .denied)
        let c = ComputersState(try await Beetle.api.get("/api/computers"))
        print("computers:", c.computers.count, "terminals:", c.terminals.count, "asking:", c.asking.count)
        let bp = Blueprint(try await Beetle.api.get("/api/blueprint"))
        XCTAssertFalse(bp.view.minds.isEmpty)
        XCTAssertFalse(bp.apps.isEmpty)
        let minds = MindsView(try await Beetle.api.get("/api/silicons/scout/minds"))
        XCTAssertFalse(minds.genes.isEmpty)
    }
}
