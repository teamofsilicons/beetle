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
}
