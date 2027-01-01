import AppKit
import SwiftUI
import XCTest

/// What the thread on the Mac is quick by: words made ready once, sums for where they go, dates read without a formatter.
@MainActor
final class ThreadTests: XCTestCase {
    private let long = "Thanks! Can you also look at the figures for November and tell me if they match what the bank says? I would like to know before Friday, because the accountant asks."

    private func said(_ id: String, _ text: String, markdown: Bool = false) -> Said { Said.of(id, text, markdown: markdown, ink: .black, mine: false, names: .none) }
    private func box(_ text: String) -> WordsBox { WordsBox(WordsSet.set([ChatRun(text: text)], Txt.bubble, .black)) }

    func testWordsAreAsWideAsTheirLongestLineHoweverOftenTheyAreLaidOut() {
        let b = box(long)
        let narrow = b.size(in: 300), wide = b.size(in: 700), one = b.size(in: nil)
        XCTAssertLessThanOrEqual(narrow.width, 300)
        XCTAssertGreaterThan(narrow.width, 200)
        XCTAssertGreaterThan(narrow.height, wide.height)
        XCTAssertEqual(one.height, Txt.bubble.line, accuracy: 3)
        XCTAssertEqual(b.size(in: 300), narrow)
        XCTAssertEqual(box(long).size(in: 300), narrow)
        XCTAssertLessThan(box("ok").size(in: 500).width, 40)
    }

    /// As when the window is made narrower under a message that is being looked at.
    func testWordsInAViewAreMeasuredForTheWidthAskedFor() {
        let b = box(long), v = BubbleText.make(b)
        for w in [560, 300, 420, 200, 560, 300] as [CGFloat] {
            let s = b.size(in: w)
            XCTAssertEqual(s, box(long).size(in: w), "in \(w)")
            v.frame = NSRect(origin: .zero, size: s)
            v.layoutManager!.ensureLayout(for: v.textContainer!)
            XCTAssertEqual(v.layoutManager!.usedRect(for: v.textContainer!).height, s.height, accuracy: 3, "shown in \(w)")
        }
    }

    func testTheSameMessageIsMadeReadyOnceAndTwoThatSayTheSameHaveTheirOwn() {
        let a = said("m1", "Yes, Friday at ten")
        XCTAssertTrue(a === said("m1", "Yes, Friday at ten"))
        XCTAssertFalse(a === said("m2", "Yes, Friday at ten"))
        XCTAssertFalse(a === said("m1", "Yes, Friday at eleven"))
        let other = a.another()
        XCTAssertFalse(a === other)
        XCTAssertEqual(a.lay(in: 400).size, other.lay(in: 400).size)
    }

    func testPiecesStandUnderEachOther() {
        let l = said("m3", "Look:\n\n```\nlet a = 1\nlet b = 2\n```\n\nThat is all.", markdown: true).lay(in: 400)
        XCTAssertEqual(l.spots.count, 3)
        XCTAssertEqual(l.spots[1].minY, l.spots[0].maxY + 6)
        XCTAssertEqual(l.spots[2].minY, l.spots[1].maxY + 6)
        XCTAssertEqual(l.spots[1].width, 400)
        XCTAssertEqual(l.size.height, l.spots[2].maxY)
    }

    func testADateIsReadAsTheFormattersReadIt() {
        let whole = ISO8601DateFormatter(), parts = ISO8601DateFormatter()
        parts.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        for i in 0..<3000 {
            let d = Date(timeIntervalSince1970: Double(i) * 1_234_567.25 - 200_000_000)
            for f in [whole, parts] { let s = f.string(from: d); XCTAssertEqual(When.parse(s)?.timeIntervalSince1970 ?? 0, f.date(from: s)!.timeIntervalSince1970, accuracy: 0.0005, s) }
        }
        for bad in ["", "2026-13-01T00:00:00Z", "2026-02-30T10:00:00Z", "2026-01-01T25:00:00Z", "yesterday", "2026-01-01"] {
            XCTAssertEqual(When.parse(bad), whole.date(from: bad) ?? parts.date(from: bad), bad)
        }
    }

    func testADateLongAgoSaysItsYear() {
        let old = Date().addingTimeInterval(-400 * 86_400), lately = Date().addingTimeInterval(-40 * 86_400)
        func year(_ d: Date) -> String { String(Calendar.current.component(.year, from: d)) }
        for says in [When.short, When.dayLine] {
            XCTAssertTrue(says(When.iso(old)).contains(year(old)))
            XCTAssertFalse(says(When.iso(lately)).contains(year(lately)))
        }
    }
}
