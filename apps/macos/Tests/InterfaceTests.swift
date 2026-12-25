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
}
