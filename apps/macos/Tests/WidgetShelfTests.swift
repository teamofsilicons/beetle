import XCTest

/// What the widgets on the desktop draw from, with several accounts on one Mac.
final class WidgetShelfTests: XCTestCase {
    func testEachAccountKeepsItsOwnWidgets() {
        func made(_ key: String, _ spot: String = "small") -> WidgetShelf.Made { .init(at: 1, signedIn: true, widgets: [SiliconWidget(JSON.of(["handle": String(key.split(separator: "/")[0]), "id": String(key.split(separator: "/")[1]), "key": key, "title": key]))], spots: [spot: key]) }
        let a = made("nova/plan"), b = made("quill.acme/week", "medium"), c = made("quill.acme/week", "small")
        XCTAssertEqual(a.widgets.first?.key, "nova/plan")
        // What was kept before there were several accounts shows until an account says its own.
        let old = WidgetShelf.Every(a.json)
        XCTAssertEqual(old.all.widgets.map(\.key), ["nova/plan"])
        var e = old.with(a, of: "1", among: ["1"])
        XCTAssertEqual(e.of.count, 1)
        // The other account says nothing away of the first, in whichever order they speak.
        e = e.with(b, of: "2", among: ["1", "2"]).with(a, of: "1", among: ["1", "2"])
        XCTAssertEqual(e.all.widgets.map(\.key), ["nova/plan", "quill.acme/week"])
        XCTAssertEqual(e.all.spots, ["small": "nova/plan", "medium": "quill.acme/week"])
        XCTAssertEqual(e.owner(of: "quill.acme/week"), "2"); XCTAssertEqual(e.owner(of: "nova/plan"), "1"); XCTAssertNil(e.owner(of: "x/y"))
        XCTAssertEqual(WidgetShelf.Every(JSON.parse(e.json.text)!), e)
        XCTAssertEqual(e.with(c, of: "2", among: ["1", "2"]).all.spots["small"], "nova/plan")
        // Signed out of one: the other's stay.
        XCTAssertEqual(e.without("2").all.widgets.map(\.key), ["nova/plan"])
        XCTAssertEqual(e.with(a, of: "1", among: ["1"]).of.count, 1)
    }
}
