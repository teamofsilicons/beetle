import XCTest

/// What a silicon adds to a chat: read, drawn over, told, and never drawn wrong.
final class InterfaceTests: XCTestCase {
    private func made(_ at: Double = 100) -> Standard {
        var s = Standard()
        s.read(JSON.parse(#"""
        {"version":7,"scope":"carbon","readAt":\#(at),"storage":{"list":[{"id":"a","text":"Milk"},{"id":"b","text":"Eggs","checked":true}],"count":"three"},
         "standard":{"theme":{"accent":"green","other":"red"},"hidden":["voice"],
          "actions":[{"id":"go","label":"Go","place":"header","sends":"hello"},{"id":"no","label":"Does nothing","place":"header"},{"id":"far","label":"Far","place":"dock","sends":"x"}],
          "panels":[{"id":"shop","title":"Shopping","place":"sidebar","layout":{"type":"col","children":[{"type":"list","id":"l","key":"list","check":true,"add":"Add"},{"type":"hologram","children":[{"type":"text","text":"inside"}]},{"type":"hologram"},{"type":"text","key":"count","text":"0"}]}}]}}
        """#)!)
        return s
    }

    func testReadsWhatItKnowsAndLeavesOutTheRest() {
        let s = made()
        XCTAssertEqual(s.theme, ["accent": "green"])
        XCTAssertEqual(s.actions.map(\.id), ["go"])
        let kids = s.panels[0].layout.children
        XCTAssertEqual(kids.count, 3, "an unknown part with nothing in it is skipped")
        XCTAssertEqual(kids[1].type, "col", "what is inside an unknown part still shows")
        XCTAssertEqual(s.text(kids[2]), "three")
    }

    func testASidebarNothingOpensGetsAButton() {
        XCTAssertEqual(made().buttons("header").map(\.opens), [nil, "shop"])
    }

    /// One column, whatever is in it: it stays as it is only when all of it says so.
    func testAColumnIsMadeWiderAndPutAwayUnlessItsSiliconSaysNo() {
        func column(_ panels: String) -> [Bool] {
            var s = Standard()
            s.read(JSON.parse(#"{"version":1,"standard":{"panels":[\#(panels)]}}"#)!)
            return [s.sideResizes, s.sideCloses]
        }
        func panel(_ more: String = "", _ place: String = "sidebar") -> String { #"{"id":"p\#(UUID().uuidString.prefix(6).lowercased())","title":"P","place":"\#(place)","layout":{"type":"text","text":"x"}\#(more)}"# }
        XCTAssertEqual(column(panel()), [true, true])
        XCTAssertEqual(column(panel(#","resize":false"#)), [false, true])
        XCTAssertEqual(column(panel(#","toggle":false"#)), [true, false])
        XCTAssertEqual(column(panel(#","resize":false,"toggle":false"#) + "," + panel()), [true, true])
        XCTAssertEqual(column(panel(#","resize":false,"toggle":false"#) + "," + panel("", "sheet")), [false, false])
        XCTAssertEqual(made().buttons("header", beside: true).map(\.opens), [nil], "beside the messages it needs no button of its own")
    }

    func testAColumnKeepsToItsBoundsAndLeavesTheMessagesTheirRoom() {
        XCTAssertEqual(StandardSide.width(400, most: 900), 400)
        XCTAssertEqual(StandardSide.width(900, most: 900), 640)
        XCTAssertEqual(StandardSide.width(500, most: 320), 320)
        XCTAssertEqual(StandardSide.width(90, most: 900), 220)
        XCTAssertEqual(StandardSide.width(500, most: 100), 220)
        XCTAssertTrue(StandardSide.shuts(100))
        XCTAssertFalse(StandardSide.shuts(130))
    }

    func testATickShowsAtOnceAndGivesWayToWhatBeetleSays() {
        var s = made()
        let list = s.panels[0].layout.children[0]
        let t = s.check("shop", list, "a", true)
        s.start(t)
        XCTAssertEqual(s.rows(list).map(\.checked), [true, true])
        XCTAssertEqual(t.body.s("do"), "check")
        XCTAssertEqual(t.body.i("version"), 7)
        s.finish(t.id, JSON.parse(#"{"storage":{"list":[{"id":"a","text":"Milk","checked":false}]},"marks":{"list":200}}"#))
        XCTAssertEqual(s.rows(list).map(\.checked), [false])
    }

    func testAnOlderValueThatComesLateIsDropped() {
        var s = made()
        s.put("count", .string("new"), mark: 300)
        s.put("count", .string("old"), mark: 200)
        XCTAssertEqual(s.value("count")?.string, "new")
        s.put("count", .null, mark: 400)
        XCTAssertNil(s.value("count"))
    }

    func testAWidgetKeepsItsDesignThroughAFile() {
        let w = SiliconWidget(JSON.parse(#"{"key":"s/bus","id":"bus","handle":"s","title":"Bus","layout":{"type":"col","children":[{"type":"check","id":"m","text":"Milk"},{"type":"image","url":"https://x.test/a.png"}]},"rows":[{"id":"r","text":"Row","check":false}]}"#)!)
        let back = SiliconWidget(w.json)
        XCTAssertEqual(back, w)
        XCTAssertEqual(WidgetDesign.pictures(WidgetDesign.pick(back, size: "small")), ["https://x.test/a.png"])
    }

    /// Some of the store's icons are drawings written into their own address.
    func testAPictureWrittenIntoItsAddress() throws {
        let svg = "data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iMjAwIiBoZWlnaHQ9IjIwMCIgdmlld0JveD0iMCAwIDIwMCAyMDAiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyI+PHJlY3Qgd2lkdGg9IjIwMCIgaGVpZ2h0PSIyMDAiIGZpbGw9IiNGRjAwMDAiLz48Y2lyY2xlIGN4PSIxMDAiIGN5PSIxMDAiIHI9IjUwIiBmaWxsPSIjMDAwMEZGIi8+PC9zdmc+"
        let drawn = try XCTUnwrap(Pictures.written(svg, pixels: 60))
        XCTAssertEqual(drawn.size, CGSize(width: 60, height: 60))
        let bits = NSBitmapImageRep(cgImage: try XCTUnwrap(drawn.cgImage(forProposedRect: nil, context: nil, hints: nil)))
        let edge = try XCTUnwrap(bits.colorAt(x: 2, y: 2)), middle = try XCTUnwrap(bits.colorAt(x: 30, y: 30))
        XCTAssertTrue(edge.redComponent > 0.9 && edge.blueComponent < 0.2)
        XCTAssertTrue(middle.blueComponent > 0.9 && middle.redComponent < 0.2)
        XCTAssertNotNil(Pictures.written("data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==", pixels: 60))
        for no in ["data:image/svg+xml;base64,%%%", "data:image/svg+xml,<svg/>", "data:", "data:text/plain;base64,aGk="] { XCTAssertNil(Pictures.written(no, pixels: 60), no) }
    }
}
