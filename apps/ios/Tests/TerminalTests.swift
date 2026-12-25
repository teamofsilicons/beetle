import XCTest
@testable import Beetle

/// A terminal's bytes, drawn as lines, and what silicons do on the carbon's computers.
final class TerminalTests: XCTestCase {
    private func screen(_ s: String, _ cols: Int = 20, _ rows: Int = 5) -> TerminalScreen {
        var t = TerminalScreen(cols: cols, rows: rows)
        t.feed(s)
        return t
    }

    func testWhatIsPrinted() {
        XCTAssertEqual(screen("hello\r\nworld").text, "hello\nworld")
        XCTAssertEqual(screen("abc\rX").text, "Xbc")
        XCTAssertEqual(screen("12345678901234567890AB").text, "12345678901234567890\nAB")
        XCTAssertEqual(screen("日本x").text, "日本x")
        XCTAssertEqual(screen("e\u{301}a").text, "e\u{301}a")
        XCTAssertEqual(screen("👩‍💻!").text, "👩‍💻!")
        let many = (1...12).map { "l\($0)" }
        XCTAssertEqual(screen(many.joined(separator: "\r\n")).text, many.joined(separator: "\n"), "what scrolled off is kept")
    }

    func testCodes() {
        XCTAssertEqual(screen("a\u{1b}[31mred\u{1b}[0m b").lines()[0].runs.map(\.text), ["a", "red", " b"])
        XCTAssertEqual(screen("\u{1b}[38;5;208mx").lines()[0].runs[0].look.ink, .named(208))
        XCTAssertEqual(screen("\u{1b}[38:2::1:2:3mx").lines()[0].runs[0].look.ink, .rgb(1, 2, 3))
        XCTAssertEqual(screen("one\r\ntwo\u{1b}[2J\u{1b}[Hthree").text, "three")
        XCTAssertEqual(screen("shell\u{1b}[?1049h\u{1b}[Hvim\u{1b}[?1049l$").text, "shell$")
        XCTAssertEqual(screen("\u{1b}]0;my title\u{7}ok").title, "my title")
        XCTAssertEqual(screen("abcdef\u{1b}[4D\u{1b}[2P").text, "abef")
        XCTAssertEqual(screen("\u{1b}(0lqk\u{1b}(B x").text, "┌─┐ x")
    }

    func testCodesThatComeInPiecesAndAnotherSize() {
        var s = TerminalScreen(cols: 20, rows: 4)
        for c in "x\u{1b}[1;32mgo\u{1b}[0m" { s.feed(String(c)) }
        XCTAssertEqual(s.text, "xgo")
        var t = screen("a\r\nb\r\nc\r\nd\r\ne")
        t.resize(cols: 20, rows: 3)
        XCTAssertEqual(t.text, "a\nb\nc\nd\ne")
    }

    func testNothingItPrintsBreaksIt() {
        var seed: UInt64 = 7
        func any(_ n: Int) -> Int { seed = seed &* 6364136223846793005 &+ 1442695040888963407; return Int((seed >> 33) % UInt64(n)) }
        let bits = ["\u{1b}[", "\u{1b}]", "\u{1b}", "0", "5", ";", "9999", "H", "J", "K", "L", "M", "P", "@", "X", "r", "m", "S", "T", "b", "?1049h", "?1049l",
                    "日", "a", "\r", "\n", "\u{200d}", "👍🏽", "\t", "\u{8}", "\u{1b}c", "d", "A", "B", "C", "D", "s", "u", "\u{1b}8", "\u{1b}M"]
        for _ in 0..<100 {
            var t = TerminalScreen(cols: 2 + any(30), rows: 1 + any(12))
            for _ in 0..<300 { t.feed(bits[any(bits.count)]); if any(60) == 0 { t.resize(cols: 1 + any(40), rows: 1 + any(20)) } }
            _ = t.lines()
        }
    }

    func testWhatWaitsAndWhatRuns() {
        let s = ComputersState(JSON.parse("""
        { "computers": [ { "id": "m1", "name": "Studio", "phone_asks": true } ],
          "terminals": [ { "id": "t1", "handle": "scout", "computer": { "id": "m1", "name": "Studio" }, "state": "open", "name": "build", "program": "npm" } ],
          "jobs": [ { "id": "j1", "handle": "scout", "computer": { "id": "m1", "name": "Studio" }, "state": "asking", "needs": "ask", "what": "git push\\nmore", "at": "2026-12-25T00:00:00Z" },
                    { "id": "j2", "handle": "scout", "computer": { "id": "m1", "name": "Studio" }, "state": "stopped", "ended_at": "2026-12-25T00:00:00Z", "ended_by": "carbon" } ] }
        """)!)
        XCTAssertEqual(s.asking.map(\.id), ["j1"])
        XCTAssertEqual(s.asking[0].title, "git push")
        XCTAssertEqual(s.going.map(\.id), ["t1"])
        XCTAssertEqual(s.going[0].standing, "Running npm")
        XCTAssertEqual(s.ended.map(\.standing), ["You stopped it"])
    }

    func testAShellThatOnlyWaitsSaysNothing() {
        func said(_ last: String) -> String? { var w = ComputerWork(JSON.parse("{ \"id\": \"t\", \"state\": \"open\" }")!, .terminal); w.last = last; return w.said }
        for idle in ["", "  ", "$", "ana@studio ~ $ ", "ana@studio ~ %", "%", ">", "PS C:\\Users\\ana >", "❯", "root@box:/# "] { XCTAssertNil(said(idle), idle) }
        XCTAssertEqual(said("Built in 4 s"), "Built in 4 s")
        XCTAssertEqual(said(" 45%"), "45%")
    }

    func testTheComputersThatAreOnComeFirst() {
        let s = ComputersState(JSON.parse("""
        { "computers": [ { "id": "old", "seen_at": "2026-12-20T00:00:00Z" }, { "id": "late", "seen_at": "2026-12-24T00:00:00Z" },
                         { "id": "a", "online": true, "seen_at": "2026-12-01T00:00:00Z" }, { "id": "never" }, { "id": "b", "online": true } ] }
        """)!)
        XCTAssertEqual(s.computers.map(\.id), ["a", "b", "late", "old", "never"])
    }
}
