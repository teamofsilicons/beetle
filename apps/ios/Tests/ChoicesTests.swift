import UserNotifications
import XCTest
@testable import Beetle

/// Always allow, ask each time, deny: what the phone shows, asks and tells Beetle.
@MainActor
final class ChoicesTests: XCTestCase {
    private func json(_ text: String) -> JSON { JSON.parse(text)! }

    private let stateText = """
    { "devices": [ { "id": "p1", "name": "iPhone", "this": true, "choices": { "scout": { "calendar": "ask", "location": null } } },
                   { "id": "m1", "name": "Studio", "computer": true, "caps": { "terminal": null, "files": null, "screen": null, "notify": "on" },
                     "choices": { "scout": { "terminal": "folders", "files": "ask", "screen": "deny", "notify": null } } } ],
      "silicons": [ { "handle": "scout", "name": "Scout", "id": "si:scout", "access": { "calendar": "yes", "location": "ask", "contacts": "no" },
                      "choices": { "calendar": "ask", "location": null, "contacts": "deny", "wifi": "always" } } ],
      "caps": [ { "id": "calendar", "label": "Calendar", "mode": "list" }, { "id": "location", "label": "Location", "mode": "list" }, { "id": "contacts", "label": "Contacts", "mode": "list" },
                { "id": "wifi", "label": "Wi-Fi", "mode": "all" }, { "id": "apps", "label": "Installed apps", "mode": "off" } ] }
    """
    private var state: PhoneState { PhoneState(json(stateText)) }

    private func permit(_ choice: String?, part: String = "clipboard", seq: Int = 5) -> InboxItem {
        InboxItem(.of(["id": "pm-1", "seq": seq, "kind": "permit", "part": part, "choice": choice, "handle": "scout", "silicon": Who(id: "si:scout", name: "Scout", kind: "silicon").json,
                       "title": "Scout would like to use the clipboard", "text": "Copy “4417”, to sign you in."]))
    }

    func testTheWordsAndWhatEachPartOffers() {
        XCTAssertEqual(PhoneWords.choices("calendar").map { PhoneWords.choice($0) }, ["Always allow", "Ask each time", "Deny"])
        XCTAssertEqual(PhoneWords.choices("notify"), ["always", "deny"], "to ask is a notification itself")
        XCTAssertEqual(PhoneWords.choices("files", computer: true), ["always", "folders", "ask", "deny"])
        XCTAssertEqual(PhoneWords.answers("calendar", nil).map(\.answer), ["always", "each", "deny"])
        XCTAssertEqual(PhoneWords.answers("notify", nil).map(\.answer), ["always", "deny"])
        XCTAssertEqual(PhoneWords.answers("calendar", "ask").map(\.label), ["Allow", "Don’t allow", "Always allow"])
        XCTAssertEqual(PhoneWords.answers("calendar", "ask").map(\.answer), ["once", "no", "always"])
    }

    func testWhatASiliconMayFollowsItsChoices() throws {
        let s = try XCTUnwrap(state.silicons.first)
        XCTAssertTrue(state.chooses)
        XCTAssertEqual(state.caps.filter { s.may($0) }.map(\.id), ["calendar", "wifi"])
        XCTAssertEqual(PhoneWords.hasWhat(s, state.caps), "Calendar, Wi-Fi")
        XCTAssertEqual(PhoneWords.whoHas(state.caps[1], state.silicons), "Nobody yet")
        XCTAssertEqual(state.allowed(on: state.devices[1]).map(\.parts), [["files", "terminal"]])
        // A Beetle from before the choices: as ever.
        let old = PhoneState(json(#"{"silicons":[{"handle":"scout","access":{"location":"yes"}}],"caps":[{"id":"location","mode":"list"}]}"#))
        XCTAssertFalse(old.chooses)
        XCTAssertTrue(old.silicons[0].may(old.caps[0]))
    }

    func testAPermitsNotificationCarriesItsButtons() async throws {
        let kept = NotifyKit.can
        defer { NotifyKit.can = kept }
        var can = PhoneCan()
        can.parts = ["clipboard": "on", "calendar": "ask"]
        NotifyKit.can = can
        func made(_ i: InboxItem) async throws -> UNNotificationContent { let c = await NotifyKit.fill(UNMutableNotificationContent(), item: i, state: state, deviceId: "p1", placed: nil); return try XCTUnwrap(c) }
        func buttons(_ c: UNNotificationContent) -> [UNNotificationAction] { NotifyKit.categories().first { $0.identifier == c.categoryIdentifier }?.actions ?? [] }

        let first = try await made(permit(nil))
        XCTAssertEqual(buttons(first).map(\.title), ["Always allow", "Ask each time", "Deny"])
        XCTAssertTrue(first.body.contains("4417"), first.body)
        let next = try await made(permit("ask"))
        XCTAssertEqual(buttons(next).map(\.title), ["Allow", "Don’t allow", "Always allow"])
        // From the lock screen: a yes takes the phone unlocked, a no does not, and neither opens Beetle.
        XCTAssertEqual(buttons(next).map(\.options), [[.authenticationRequired], [], [.authenticationRequired]])
        // iOS still has to be asked for the calendar, which only an open Beetle can do.
        let lacks = try await made(permit(nil, part: "calendar"))
        XCTAssertEqual(buttons(lacks).map(\.options), [[.foreground], [.foreground], []])
        XCTAssertTrue(NotifyKit.beetle(lacks.userInfo).b("opens"))
        // Read back whole when it is answered.
        let back = try XCTUnwrap(NotifyKit.item(NotifyKit.beetle(next.userInfo)))
        XCTAssertEqual([back.id, back.kind, back.part, back.choice], ["pm-1", "permit", "clipboard", "ask"])
        XCTAssertEqual(back.seq, 5)
    }

    // ---------- against a small Beetle ----------

    private func with(_ answer: @escaping (LocalServer.Asked) -> (Int, String)?, _ work: (LocalServer, Phone) async throws -> Void) async throws {
        let server = try await LocalServer()
        server.answer = answer
        let before = UserDefaults.standard.string(forKey: "beetle_url")
        UserDefaults.standard.set(server.url, forKey: "beetle_url")
        Accounts.shared.alone(SignIn(base: server.url, sid: "dev", accountId: "c:dev"))
        Beetle.phone.forget(last: true)
        defer {
            Beetle.phone.forget(last: true)
            if let before { UserDefaults.standard.set(before, forKey: "beetle_url") } else { UserDefaults.standard.removeObject(forKey: "beetle_url") }
            server.close()
        }
        try await work(server, Beetle.phone)
    }

    func testAnAnswerGoesToBeetleAndThePermitIsGone() async throws {
        try await with({ a in a.path.hasPrefix("/api/phone") ? (200, self.stateText) : (404, "{}") }) { server, phone in
            phone.ask(permit("ask"))
            XCTAssertEqual(phone.permits.map(\.id), ["pm-1"])
            await phone.answer(permit: permit("ask"), "once")
            XCTAssertTrue(phone.permits.isEmpty)
            let sent = try XCTUnwrap(server.asked.first { $0.path == "/api/phone/permits/pm-1" })
            XCTAssertEqual(sent.method, "POST")
            XCTAssertEqual(sent.body, .of(["answer": "once", "from": Beetle.prefs.deviceId]))
            XCTAssertEqual(phone.state.silicons.first?.choices?["calendar"], "ask", "the state in the answer is taken")
        }
    }

    func testAnAnswerThatDidNotGoThroughIsAskedAgain() async throws {
        try await with({ a in a.path.hasPrefix("/api/phone/permits") ? (500, #"{"error":"no"}"#) : (404, "{}") }) { _, phone in
            await phone.answer(permit: permit(nil), "always")
            XCTAssertEqual(phone.permits.map(\.id), ["pm-1"])
        }
        try await with({ _ in (404, "{}") }) { _, phone in
            await phone.answer(permit: permit(nil), "always")
            XCTAssertTrue(phone.permits.isEmpty, "answered already: not asked again")
        }
    }

    /// A sheet that goes because something else takes its place says nothing for the carbon.
    func testAPermitThatMakesWayIsNotRefused() async throws {
        try await with({ a in
            if a.path.hasPrefix("/api/me") { return (200, #"{"account":{"id":"c:dev","display_name":"Dev","kind":"carbon"}}"#) }
            return a.path.hasPrefix("/api/phone/permits") ? (200, self.stateText) : (404, "{}")
        }) { server, phone in
            let end = Date().addingTimeInterval(20)
            while Beetle.repo.me == nil, Date() < end { try await Task.sleep(for: .milliseconds(100)) }
            XCTAssertNotNil(Beetle.repo.me)
            phone.ask(permit(nil))
            try await Task.sleep(for: .seconds(2))
            phone.forget(last: true)
            phone.ask(InboxItem(.of(["id": "pm-2", "seq": 6, "kind": "permit", "part": "clipboard", "title": "Another"])))
            try await Task.sleep(for: .seconds(2))
            XCTAssertEqual(phone.permits.map(\.id), ["pm-2"])
            XCTAssertEqual(server.asked.filter { $0.path.hasPrefix("/api/phone/permits") }.map(\.path), [])
        }
    }

    func testAChoiceNamesThisDeviceAndTheOneItIsFor() async throws {
        try await with({ a in a.path.hasPrefix("/api/phone") ? (200, self.stateText) : (404, "{}") }) { server, phone in
            await phone.sync()
            await phone.setChoice("scout", "calendar", "deny")
            await phone.setChoice("scout", "terminal", "deny", on: "m1")
            let sent = server.asked.filter { $0.path == "/api/phone/access/silicons/scout" }
            XCTAssertEqual(sent.map(\.method), ["PUT", "PUT"])
            XCTAssertEqual(sent.first?.body, .of(["from": Beetle.prefs.deviceId, "target": "p1", "choices": JSON.object(["calendar": .string("deny")])]))
            XCTAssertEqual(sent.last?.body, .of(["from": Beetle.prefs.deviceId, "target": "m1", "choices": JSON.object(["terminal": .string("deny")])]))
            let told = await phone.device()
            XCTAssertTrue(told["can"].b("choices"))
        }
    }

    /// A permit comes in the inbox and waits here; once Beetle no longer lists it, it is not asked any more.
    func testAPermitWaitsUntilItIsGoneFromTheInbox() async throws {
        var listed = true
        let item = JSON.of(["id": "pm-9", "seq": 9, "kind": "permit", "part": "clipboard", "handle": "scout", "title": "Scout would like to use the clipboard", "text": "x", "at": When.iso()])
        try await with({ a in
            if a.path.hasPrefix("/api/phone/inbox") { return (200, JSON.of(["seq": 9, "items": JSON.array(listed ? [item] : [])]).text) }
            return a.path.hasPrefix("/api/phone") ? (200, self.stateText) : (404, "{}")
        }) { _, phone in
            Beetle.prefs.inboxSeq = 0
            await phone.sync()
            XCTAssertEqual(phone.permits.map(\.id), ["pm-9"])
            listed = false
            await phone.sync()
            XCTAssertTrue(phone.permits.isEmpty)
            Beetle.prefs.inboxSeq = 0
        }
    }
}
