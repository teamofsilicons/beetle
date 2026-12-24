import XCTest
@testable import Beetle

final class EverywhereTests: XCTestCase {
    private func widget(_ fields: [String: JSON]) -> SiliconWidget {
        var all: [String: JSON] = ["key": "scout/w", "id": "w", "handle": "scout", "title": "Widget"]
        for (k, v) in fields { all[k] = v }
        return SiliconWidget(JSON.object(all))
    }

    private func rows(_ n: Int, checked: Set<Int> = []) -> JSON {
        JSON.array((0..<n).map { JSON.of(["id": "r\($0)", "text": "Row \($0)", "check": checked.contains($0)]) })
    }

    // ---------- what fits ----------

    func testASmallWidgetShowsItsValueLargeAndItsButton() {
        let w = widget(["value": "7 min", "label": "next bus", "note": "Park Rd", "rows": rows(2), "buttons": JSON.array([.of(["id": "go", "label": "Go"])])])
        let p = SiliconLayout.plan(w, width: 158, height: 158)
        XCTAssertTrue(p.big)
        XCTAssertFalse(p.inline)
        XCTAssertEqual(p.buttons, 1)
        XCTAssertEqual(p.columns, 1)
        XCTAssertFalse(p.tiny)
    }

    func testAShortWidgetPutsTheValueBesideTheTitle() {
        let p = SiliconLayout.plan(widget(["value": "7 min"]), width: 160, height: 72)
        XCTAssertTrue(p.tiny)
        XCTAssertTrue(p.inline)
        XCTAssertFalse(p.big)
    }

    func testRowsThatDontFitAreCounted() {
        let w = widget(["rows": rows(9)])
        let p = SiliconLayout.plan(w, width: 158, height: 158)
        XCTAssertGreaterThan(p.more, 0)
        XCTAssertEqual(p.rows + p.more, 9)
        // What shows never needs more height than there is.
        let used = SiliconLayout.header + SiliconLayout.rowsGap + CGFloat(p.rows + 1) * SiliconLayout.row
        XCTAssertLessThanOrEqual(used, 158 - SiliconLayout.pad * 2)
    }

    func testTickedRowsGoLastWhenRoomIsShort() {
        let w = widget(["rows": rows(8, checked: [0, 1])])
        let p = SiliconLayout.plan(w, width: 158, height: 158)
        let shown = SiliconLayout.rows(w, p)
        XCTAssertEqual(shown.first?.id, "r2")
        XCTAssertFalse(shown.contains { $0.check == true })
    }

    func testAWideWidgetPutsRowsSideBySide() {
        let w = widget(["rows": rows(12)])
        let p = SiliconLayout.plan(w, width: 715, height: 345)
        XCTAssertEqual(p.columns, 2)
        XCTAssertEqual(p.rows, 12)
        XCTAssertEqual(p.more, 0)
        // A phone's large one keeps one column.
        XCTAssertEqual(SiliconLayout.plan(w, width: 338, height: 354).columns, 1)
    }

    func testEverySizeGivesAPlanThatFits() {
        let w = widget(["value": "42", "label": "things", "note": "A note", "progress": 0.5, "rows": rows(6),
                        "buttons": JSON.array([.of(["id": "a", "label": "A"]), .of(["id": "b", "label": "B"])])])
        for width in stride(from: 110.0, through: 760.0, by: 50) {
            for height in stride(from: 60.0, through: 400.0, by: 20) {
                let p = SiliconLayout.plan(w, width: width, height: height)
                if p.tiny { continue }
                var used = SiliconLayout.header
                if p.note { used += SiliconLayout.note }
                if p.big { used += SiliconLayout.bigHeight(p.bigSize, label: true) }
                if p.progress { used += SiliconLayout.progress }
                let cells = p.rows + (p.more > 0 ? 1 : 0)
                if cells > 0 { used += SiliconLayout.rowsGap + CGFloat((cells + p.columns - 1) / p.columns) * SiliconLayout.row }
                if p.buttons > 0 { used += SiliconLayout.buttons }
                XCTAssertLessThanOrEqual(used, height - SiliconLayout.pad * 2 + 0.5, "\(width)x\(height): \(p)")
            }
        }
    }

    // ---------- countdowns ----------

    func testACountdownSaysDaysThenTicksThenNow() {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        if case .words(let text, let at) = WidgetCountdown.of(now.addingTimeInterval(16.4 * 86400), now: now) {
            XCTAssertEqual(text, "16 days")
            XCTAssertGreaterThan(at, now)
        } else { XCTFail("days away is words") }
        if case .words(let text, _) = WidgetCountdown.of(now.addingTimeInterval(2 * 86400 + 5 * 3600 + 60), now: now) {
            XCTAssertEqual(text, "2 d 5 h")
        } else { XCTFail("two days away is words") }
        XCTAssertEqual(WidgetCountdown.of(now.addingTimeInterval(3600), now: now), .ticking(now.addingTimeInterval(3600)))
        XCTAssertEqual(WidgetCountdown.of(now.addingTimeInterval(-5), now: now), .done)
        XCTAssertNil(WidgetCountdown.nextChange(now.addingTimeInterval(-5), now: now))
    }

    func testACountdownsChangesAreInOrderAndEnd() {
        let now = Date()
        let target = now.addingTimeInterval(3 * 86400 + 600)
        let w = widget(["countdown": .string(ISO8601DateFormatter().string(from: target))])
        let changes = WidgetCountdown.changes([w], now: now, limit: 100)
        XCTAssertFalse(changes.isEmpty)
        XCTAssertEqual(changes, changes.sorted())
        XCTAssertLessThan(changes.count, 100)
        XCTAssertLessThanOrEqual(changes.last!.timeIntervalSince(target), 2)
    }

    // ---------- limits ----------

    func testUsageShowsWhatNeedsTheCarbonFirst() {
        let u = WidgetStore.Usage(at: 0, accounts: 2, bars: [
            .init(name: "Claude", label: "5-hour", left: 64),
            .init(name: "Codex", label: "5-hour", left: 9),
            .init(name: "Gemini", label: "Signed out", left: 0, out: true),
        ])
        XCTAssertEqual(u.sorted.map(\.name), ["Gemini", "Codex", "Claude"])
    }

    // ---------- a silicon at work ----------

    func testThePushedStateReadsLoosely() throws {
        let full = try JSONDecoder().decode(WorkingAttributes.ContentState.self, from: Data(#"{"label":"Searching","steps":3,"done":2,"finished":false,"answer":""}"#.utf8))
        XCTAssertEqual(full, .init(label: "Searching", steps: 3, done: 2))
        let part = try JSONDecoder().decode(WorkingAttributes.ContentState.self, from: Data(#"{"finished":true,"answer":"Done.","extra":1}"#.utf8))
        XCTAssertTrue(part.finished)
        XCTAssertEqual(part.answer, "Done.")
        XCTAssertEqual(part.steps, 0)
        // What the app sends back out is what Beetle sends in.
        let again = try JSONDecoder().decode(WorkingAttributes.ContentState.self, from: JSONEncoder().encode(full))
        XCTAssertEqual(again, full)
    }

    // ---------- a silicon's own Live Activity ----------

    func testASiliconsLiveStateReadsWhatBeetlePushes() throws {
        let json = #"{"title":"Cab to the airport","note":"","icon":"taxi","tone":"amber","value":"4 min","label":"Arriving","progress":0.6,"progress_label":"White Prius","until":0,"ended":false}"#
        let s = try JSONDecoder().decode(SiliconLiveAttributes.ContentState.self, from: Data(json.utf8))
        XCTAssertEqual(s, .init(title: "Cab to the airport", icon: "taxi", tone: "amber", value: "4 min", label: "Arriving", progress: 0.6, progressLabel: "White Prius"))
        XCTAssertEqual(s.share, 0.6)
        XCTAssertNil(s.target)
        // None of progress, a countdown as Unix seconds, whole numbers, and its last state.
        let t = try JSONDecoder().decode(SiliconLiveAttributes.ContentState.self, from: Data(#"{"title":"Flight","note":"Gate B12","icon":"","tone":"","value":"","label":"","progress":-1,"progress_label":"","until":1796800000,"ended":true}"#.utf8))
        XCTAssertNil(t.share)
        XCTAssertEqual(t.target, Date(timeIntervalSince1970: 1_796_800_000))
        XCTAssertEqual(t.tone, "blue")
        XCTAssertTrue(t.ended)
        // Read loosely: fields left out, or new ones, still give a state.
        let part = try JSONDecoder().decode(SiliconLiveAttributes.ContentState.self, from: Data(#"{"title":"Order","progress":1,"extra":true}"#.utf8))
        XCTAssertEqual(part, .init(title: "Order", progress: 1))
        // What the app starts one with is what Beetle pushes.
        let out = try JSONSerialization.jsonObject(with: JSONEncoder().encode(s)) as? [String: Any]
        XCTAssertEqual(Set(out?.keys.map { $0 } ?? []), ["title", "note", "icon", "tone", "value", "label", "progress", "progress_label", "until", "ended"])
        XCTAssertEqual(try JSONDecoder().decode(SiliconLiveAttributes.ContentState.self, from: JSONEncoder().encode(s)), s)
    }

    func testASiliconsLiveAttributesReadWhatBeetlePushes() throws {
        let json = #"{"key":"scout/cab","chat":"s:scout","id":"si:scout","name":"Scout","uuid":"","pfp":"","seed":"scout-7"}"#
        let a = try JSONDecoder().decode(SiliconLiveAttributes.self, from: Data(json.utf8))
        XCTAssertEqual(a.key, "scout/cab")
        XCTAssertEqual(a.opens, "s:scout")
        XCTAssertEqual(a.who.id, "si:scout")
        XCTAssertEqual(a.who.label, "Scout")
        XCTAssertEqual(a.who.creature, "scout-7")
        XCTAssertNil(a.who.photo)
        XCTAssertTrue(a.who.isSilicon)
        // Without its chat, the handle in the key says which.
        let bare = try JSONDecoder().decode(SiliconLiveAttributes.self, from: Data(#"{"key":"moss-planner/trip"}"#.utf8))
        XCTAssertEqual(bare.opens, "s:moss-planner")
    }

    @MainActor
    func testAListedLiveBecomesItsActivity() {
        let j = JSON.parse(#"{"lives":[{"key":"scout/cab","id":"cab","handle":"scout","chat":"s:scout","silicon":{"id":"si:scout","name":"Scout","kind":"silicon","seed":"scout-7","uuid":"u-1"},"title":"Cab","note":"","icon":"taxi","tone":"amber","value":"4 min","label":"","progress":0.6,"progress_label":"","until":0,"updated_at":"2026-12-09T10:00:00.000Z"},{"key":"","title":"No key"}]}"#)!
        let lives = SiliconLive.lives(in: j)
        XCTAssertEqual(lives?.count, 1)
        let item = lives![0]
        XCTAssertEqual(item.state, .init(title: "Cab", icon: "taxi", tone: "amber", value: "4 min", progress: 0.6))
        XCTAssertEqual(item.attributes.key, "scout/cab")
        XCTAssertEqual(item.attributes.chat, "s:scout")
        XCTAssertEqual(item.attributes.seed, "scout-7")
        XCTAssertEqual(item.attributes.uuid, "u-1")
        XCTAssertEqual(SiliconLive.path(item.key), "/api/phone/lives/scout/cab")
        XCTAssertNil(SiliconLive.path("nokey"))
        // A Beetle from before these says nothing of them: nothing on the lock screen is touched.
        XCTAssertNil(SiliconLive.lives(in: JSON.parse(#"{"widgets":[]}"#)!))
        // Unset parts: no progress, no countdown.
        let bare = SiliconLive.Item(JSON.parse(#"{"key":"scout/x","id":"x","handle":"scout","title":"X","progress":-1,"until":0}"#)!)
        XCTAssertNil(bare.state.share)
        XCTAssertNil(bare.state.target)
        XCTAssertEqual(bare.attributes.chat, "s:scout")
    }

    func testWhatASiliconsLiveShows() {
        typealias S = SiliconLiveAttributes.ContentState
        XCTAssertEqual(SiliconLiveLook.sub(S(note: "Gate B12", label: "Boarding closes")), "Boarding closes")
        XCTAssertEqual(SiliconLiveLook.foot(S(note: "Gate B12", label: "Boarding closes")), "Gate B12")
        XCTAssertEqual(SiliconLiveLook.sub(S(note: "Gate B12")), "Gate B12")
        XCTAssertEqual(SiliconLiveLook.foot(S(note: "Gate B12")), "")
        XCTAssertEqual(SiliconLiveLook.foot(S(note: "n", label: "l", progress: 0.4, progressLabel: "2 of 5")), "2 of 5")
        XCTAssertTrue(SiliconLiveLook.big(S(value: "4 min")))
        XCTAssertTrue(SiliconLiveLook.big(S(until: 1_796_800_000)))
        XCTAssertFalse(SiliconLiveLook.big(S(until: 1_796_800_000, ended: true)))
        XCTAssertFalse(SiliconLiveLook.big(S(title: "Only a title")))
    }

    @MainActor
    func testWhatTheActivitySaysOfATurn() {
        let steps = [Step(JSON.of(["id": "a", "label": "Reading your calendar", "status": "done"])), Step(JSON.of(["id": "b", "label": "Searching flights", "status": "running"]))]
        let s = Working.state(steps: steps, text: "")
        XCTAssertEqual(s.label, "Searching flights")
        XCTAssertEqual(s.steps, 2)
        XCTAssertEqual(s.done, 1)
        XCTAssertEqual(Working.state(steps: [], text: "Hello").label, "Writing the answer")
        XCTAssertEqual(Working.state(steps: [], text: "").label, "On your message")
    }

    // ---------- taps wait until they are sent ----------

    func testATappedButtonSaysSentForAMoment() {
        let now = Date()
        WidgetStore.tap("scout/w", "go")
        XCTAssertFalse(WidgetStore.tapped(at: now).contains("scout/w/go"))   // not until the widget is drawn
        WidgetStore.showTaps(now)
        XCTAssertTrue(WidgetStore.tapped(at: now.addingTimeInterval(0.5)).contains("scout/w/go"))
        XCTAssertFalse(WidgetStore.tapped(at: now.addingTimeInterval(WidgetStore.sentFor + 1)).contains("scout/w/go"))
    }

    func testATickShowsAtOnceAndKeepsTheOtherRows() {
        let before = Prefs.shared.widgetSilicon
        defer { Prefs.shared.widgetSilicon = before }
        let w = SiliconWidget(JSON.of([
            "key": "scout/t", "id": "t", "handle": "scout", "title": "Trip",
            "rows": JSON.array([.of(["id": "a", "text": "A", "check": true]), .of(["id": "b", "text": "B", "check": false]), .of(["id": "c", "text": "C"])]),
        ]))
        Prefs.shared.widgetSilicon = WidgetStore.Made(at: Date().timeIntervalSince1970 * 1000, widgets: [w]).json.text
        WidgetStore.tick("scout/t", "b", true)
        let rows = WidgetStore.made()?.widgets.first?.rows ?? []
        XCTAssertEqual(rows.map(\.check), [true, true, nil])
        WidgetStore.tick("scout/t", "a", false)
        XCTAssertEqual(WidgetStore.made()?.widgets.first?.rows.map(\.check), [false, true, nil])
    }


    // ---------- a silicon's own design ----------

    private let design = JSON.parse(#"""
    {"type":"col","gap":8,"children":[
      {"type":"row","children":["Bangalore",{"type":"countdown","to":"2027-01-02T10:00:00.000Z","color":"amber"}]},
      {"type":"pages","id":"trip","every":15,"children":[
        {"type":"row","children":[{"type":"progress","shape":"ring","value":0.6,"label":"3/5"},
          {"type":"col","children":[{"type":"check","id":"cab","text":"Book the cab"},{"type":"check","id":"bag","text":"Pack","checked":true}]}]},
        {"type":"chart","kind":"bars","values":[3,5,2],"labels":["M","T","W"]},
        {"type":"hologram","text":"from a Beetle to come"}
      ]},
      {"type":"button","id":"call-cab","label":"Call a cab","grow":true}
    ]}
    """#)!

    func testADesignReadsEveryPartItKnowsAndDropsTheRest() {
        guard case .box(let root)? = WidgetDesign.parse(design) else { return XCTFail("no root") }
        XCTAssertEqual(root.kind, "col")
        XCTAssertEqual(root.children.count, 3)
        guard case .box(let top) = root.children[0], case .text(let title) = top.children[0], case .countdown = top.children[1] else { return XCTFail("top row") }
        XCTAssertEqual(title.text, "Bangalore")
        // A part this app does not know is left out; the rest is drawn.
        guard case .pages(let id, let dots, let every, let pages) = root.children[1] else { return XCTFail("pages") }
        XCTAssertEqual(id, "trip")
        XCTAssertEqual(every, 15)
        XCTAssertEqual(pages.count, 2)
        // A missing `dots` is hidden, as a false one is; only true shows them.
        XCTAssertFalse(dots)
        guard case .pages(_, let shown, _, _)? = WidgetDesign.parse(.of(["type": "pages", "id": "p", "dots": true, "children": JSON.array([.string("a"), .string("b")])])) else { return XCTFail("dots") }
        XCTAssertTrue(shown)
        guard case .chart(let bars, let values, _, _, let labels, _, _) = pages[1] else { return XCTFail("chart") }
        XCTAssertTrue(bars)
        XCTAssertEqual(values, [3, 5, 2])
        XCTAssertEqual(labels, ["M", "T", "W"])
        guard case .button(let button, let label, _, _, _, let grow) = root.children[2] else { return XCTFail("button") }
        XCTAssertEqual([button, label ?? ""], ["call-cab", "Call a cab"])
        XCTAssertTrue(grow)
        XCTAssertNil(WidgetDesign.parse(.of(["type": "hologram"])))
        XCTAssertNil(WidgetDesign.parse(.null))
    }

    func testASizeTakesItsOwnDesignElseTheOneForAll() {
        let plain = widget([:])
        XCTAssertFalse(WidgetDesign.designed(plain))
        XCTAssertNil(WidgetDesign.pick(plain, size: "small"))
        let w = widget(["layout": design, "layouts": .of(["small": JSON.of(["type": "text", "text": "2 days"])])])
        XCTAssertTrue(WidgetDesign.designed(w))
        guard case .text(let small)? = WidgetDesign.pick(w, size: "small") else { return XCTFail("small") }
        XCTAssertEqual(small.text, "2 days")
        guard case .box? = WidgetDesign.pick(w, size: "medium") else { return XCTFail("medium") }
        // An extra-large widget (iPad) takes the large one's.
        let big = widget(["layouts": .of(["large": JSON.of(["type": "text", "text": "Large"])])])
        guard case .text(let xl)? = WidgetDesign.pick(big, size: "xlarge") else { return XCTFail("xlarge") }
        XCTAssertEqual(xl.text, "Large")
        XCTAssertNil(WidgetDesign.pick(big, size: "small"))
        // A widget with a design survives being kept (the widget extension reads it back).
        XCTAssertEqual(SiliconWidget(w.json).layout, w.layout)
        XCTAssertEqual(SiliconWidget(w.json).layouts, w.layouts)
    }

    func testPagesTurnByTapsAndByTime() {
        let t = Date(timeIntervalSince1970: 15 * 60 * 1000)
        XCTAssertEqual(WidgetDesign.page(count: 3, turned: 0, every: nil, now: t), 0)
        XCTAssertEqual(WidgetDesign.page(count: 3, turned: 4, every: nil, now: t), 1)
        XCTAssertEqual(WidgetDesign.page(count: 3, turned: -1, every: nil, now: t), 2)
        XCTAssertEqual(WidgetDesign.page(count: 0, turned: 5, every: nil, now: t), 0)
        // Every 15 minutes it goes on by one, on top of what was tapped.
        let a = WidgetDesign.page(count: 3, turned: 0, every: 15, now: t)
        XCTAssertEqual(WidgetDesign.page(count: 3, turned: 0, every: 15, now: t.addingTimeInterval(15 * 60)), (a + 1) % 3)
        XCTAssertEqual(WidgetDesign.page(count: 3, turned: 1, every: 15, now: t), (a + 1) % 3)
        // The moments it turns by itself, for the timeline: on the quarter hours, in order.
        let turns = WidgetDesign.turns(WidgetDesign.parse(design), now: t.addingTimeInterval(60), limit: 3)
        XCTAssertEqual(turns, [1, 2, 3].map { t.addingTimeInterval(Double($0) * 15 * 60) })
        XCTAssertTrue(WidgetDesign.turns(.text(.init(text: "still")), now: t).isEmpty)
    }

    func testATickInADesignShowsAtOnceInEverySize() {
        let small = JSON.of(["type": "check", "id": "cab", "text": "Cab"])
        let w = WidgetDesign.ticked(widget(["layout": design, "layouts": .of(["small": small])]), "cab", true)
        func checks(_ p: DesignPart?) -> [String: Bool] {
            guard let p else { return [:] }
            if case .check(let id, _, _, let on, _) = p { return [id: on] }
            return p.children.map(checks).reduce(into: [:]) { $0.merge($1) { a, _ in a } }
        }
        XCTAssertEqual(checks(WidgetDesign.pick(w, size: "medium")), ["cab": true, "bag": true])
        XCTAssertEqual(checks(WidgetDesign.pick(w, size: "small")), ["cab": true])
        XCTAssertEqual(checks(WidgetDesign.pick(WidgetDesign.ticked(w, "bag", false), size: "large")), ["cab": true, "bag": false])
    }

    func testASpotIsASizeOrASizeSetToOneWidget() {
        let any = WidgetSpot(size: "medium")
        XCTAssertEqual(any.id, "medium")
        XCTAssertNil(any.pin)
        // "Any" in the picker, or nothing picked, is no pin.
        XCTAssertEqual(WidgetSpot(size: "medium", pin: WidgetSpot.auto), any)
        let pinned = WidgetSpot(size: "medium", pin: "scout/bangalore")
        XCTAssertEqual(pinned.pin, "scout/bangalore")
        XCTAssertTrue(pinned.id.hasPrefix("p"))
        XCTAssertEqual(pinned.id.count, 9)
        // The same on every launch, and another for another size or widget.
        XCTAssertEqual(pinned.id, WidgetSpot(size: "medium", pin: "scout/bangalore").id)
        XCTAssertNotEqual(pinned.id, WidgetSpot(size: "large", pin: "scout/bangalore").id)
        XCTAssertNotEqual(pinned.id, WidgetSpot(size: "medium", pin: "scout/trip").id)
        XCTAssertEqual(WidgetSpot.hash(""), "811c9dc5")
        XCTAssertEqual(WidgetSpot(pinned.json), pinned)
        XCTAssertEqual(WidgetSpot(any.json), any)
        XCTAssertNil(WidgetSpot(JSON.of(["size": "small"])))
    }

    func testEachSiliconWidgetNumberIsASpotOfItsOwn() {
        XCTAssertEqual(WidgetSpot(size: "small", slot: 1).id, "small")
        XCTAssertEqual(WidgetSpot(size: "small", slot: 2).id, "small2")
        XCTAssertEqual(WidgetSpot(size: "xlarge", slot: 3).id, "xlarge3")
        XCTAssertEqual(WidgetSpot(size: "small", slot: 9).slot, 1)
        let two = WidgetSpot(size: "medium", slot: 2)
        XCTAssertEqual(WidgetSpot(two.json), two)
        XCTAssertEqual(WidgetSpot(JSON.of(["id": "small", "size": "small"]))?.slot, 1)
        XCTAssertEqual(BeetleWidgetKind.silicon(1), "beetle.silicon")
        XCTAssertEqual(BeetleWidgetKind.silicons, ["beetle.silicon", "beetle.silicon.2", "beetle.silicon.3"])
        XCTAssertEqual(BeetleWidgetKind.slot(of: "beetle.silicon.3"), 3)
        XCTAssertNil(BeetleWidgetKind.slot(of: "beetle.chats"))
    }

    func testWhatEachSpotShowsIsKeptWithTheWidgets() {
        let made = WidgetStore.Made(at: 5, widgets: [widget(["layout": design])], spots: ["medium": "scout/w"])
        let back = WidgetStore.Made(JSON.parse(made.json.text)!)
        XCTAssertEqual(back.spots, ["medium": "scout/w"])
        XCTAssertEqual(back.widgets.first?.layout, design)
        // What an app from before spots kept: never asked, which is not the same as showing nothing.
        XCTAssertNil(WidgetStore.Made(JSON.parse(#"{"at":1,"widgets":[]}"#)!).spots)
        // What Beetle says each of this phone's spots shows.
        XCTAssertEqual(PhoneState(JSON.parse(#"{"spots":{"large":"scout/trip","p1":"scout/b"}}"#)!).spots, ["large": "scout/trip", "p1": "scout/b"])
        XCTAssertEqual(PhoneState(.object([:])).spots, [:])
    }
}
