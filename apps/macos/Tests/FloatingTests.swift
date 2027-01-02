import AppKit
import SwiftUI
import XCTest

/// Nothing that floats is cut off (Look/Floating.swift, Sources/Float): each of them in a small window and at every corner,
/// and the whole of its box inside.
@MainActor
final class FloatingTests: XCTestCase {
    /// Every spot of a room, its corners and edges among them.
    private func spots(in r: CGRect, _ thing: CGSize, _ test: (CGRect) -> Void) {
        for x in [0, 0.03, 0.25, 0.5, 0.75, 0.97, 1] as [CGFloat] { for y in [0, 0.03, 0.25, 0.5, 0.75, 0.97, 1] as [CGFloat] {
            test(CGRect(x: r.minX + (r.width - thing.width) * x, y: r.minY + (r.height - thing.height) * y, width: thing.width, height: thing.height))
        } }
    }

    func testBesideAThingItIsAlwaysWhole() {
        let rooms = [CGRect(x: 0, y: 0, width: 320, height: 240), CGRect(x: -700, y: 90, width: 700, height: 500), CGRect(x: 0, y: 33, width: 1728, height: 1051)]
        let sizes = [CGSize(width: 222, height: 120), CGSize(width: 300, height: 700), CGSize(width: 900, height: 60), CGSize(width: 2000, height: 2000)]
        for room in rooms { for size in sizes { for up in [false, true] {
            for sides in [[.under, .over], [.over, .under], [.left, .right], [.right, .under]] as [[Floating.Side]] { for line in [.start, .middle, .end] as [Floating.Line] {
                spots(in: room, CGSize(width: 28, height: 28)) { thing in
                    let at = Floating.beside(thing, size, in: room, sides: sides, line: line, up: up)
                    XCTAssertTrue(room.insetBy(dx: 7.99, dy: 7.99).contains(at), "\(size) at \(thing) in \(room): \(at)")
                    XCTAssertEqual(at.width, min(size.width, room.width - 16), accuracy: 0.01)
                    XCTAssertEqual(at.height, min(size.height, room.height - 16), accuracy: 0.01)
                }
            } }
        } } }
    }

    func testItTakesTheSideWithRoomAndElseTheOneWithTheMost() {
        let room = CGRect(x: 0, y: 0, width: 400, height: 400), size = CGSize(width: 100, height: 150)
        func at(_ y: CGFloat, _ sides: [Floating.Side], _ size: CGSize = size, up: Bool = false) -> CGRect { Floating.beside(CGRect(x: 200, y: y, width: 20, height: 20), size, in: room, sides: sides, up: up) }
        XCTAssertEqual(at(100, [.under, .over]).minY, 124)
        XCTAssertEqual(at(300, [.under, .over]).maxY, 296, "no room under it")
        XCTAssertEqual(at(300, [.over, .under]).maxY, 296)
        XCTAssertEqual(at(100, [.over, .under]).minY, 124, "no room over it")
        // On a Mac's screen y counts upwards: over is more.
        XCTAssertEqual(at(100, [.over, .under], up: true).minY, 124)
        XCTAssertEqual(at(300, [.under, .over], up: true).maxY, 296)
        // Room on neither side: where there is most, and over the thing itself.
        XCTAssertEqual(at(150, [.under, .over], CGSize(width: 100, height: 300)).maxY, 392)
        XCTAssertEqual(at(230, [.under, .over], CGSize(width: 100, height: 300)).minY, 8)
        // In line with it, at the left, in the middle and at the right.
        let thing = CGRect(x: 200, y: 100, width: 20, height: 20)
        XCTAssertEqual(Floating.beside(thing, size, in: room, sides: [.under], line: .middle).midX, 210)
        XCTAssertEqual(Floating.beside(thing, size, in: room, sides: [.under], line: .end).maxX, 220)
        XCTAssertEqual(Floating.beside(thing, size, in: room, sides: [.left], line: .start).maxX, 196)
    }

    func testMovedNoFurtherThanItHasToBe() {
        let room = CGRect(x: 0, y: 0, width: 400, height: 300)
        XCTAssertEqual(Floating.inside(CGRect(x: 50, y: 60, width: 100, height: 80), room), CGRect(x: 50, y: 60, width: 100, height: 80))
        XCTAssertEqual(Floating.inside(CGRect(x: 380, y: -40, width: 100, height: 80), room), CGRect(x: 292, y: 8, width: 100, height: 80))
        XCTAssertEqual(Floating.inside(CGRect(x: 0, y: 0, width: 900, height: 900), room), CGRect(x: 8, y: 8, width: 384, height: 284))
        // What a bubble offers is in the middle of what is in sight of it, and whole though that is less than it.
        XCTAssertEqual(Floating.middle(0, 100, 30, in: -50...400), 35)
        XCTAssertEqual(Floating.middle(180, 200, 36, in: 180...600), 180)
        XCTAssertEqual(Floating.middle(590, 600, 36, in: 180...600), 564)
    }

    func testTheToastIsWholeInTheLowestSheet() {
        for room in [CGSize(width: 380, height: 90), CGSize(width: 320, height: 200), CGSize(width: 1140, height: 760)] { for line in [CGSize(width: 180, height: 36), CGSize(width: 272, height: 70)] {
            let b = CGRect(origin: .zero, size: room), at = AtFoot.place(line, in: b, foot: 84)
            XCTAssertTrue(b.contains(at), "\(line) in \(room): \(at)")
            XCTAssertEqual(at.size, line)
            if room.height > 300 { XCTAssertEqual(at.maxY, room.height - 84) }
        } }
    }

    // ---------- Beetle's menu ----------

    private func menu(_ lines: Int) -> BeetleMenu { BeetleMenu(groups: [(0..<lines).map { .init("Line \($0)", Ph.copy) {} }]) }
    private func window(_ size: NSSize, at: NSPoint = NSPoint(x: 200, y: 200), bar: Bool = false) -> NSWindow {
        let w = NSWindow(contentRect: NSRect(origin: at, size: size), styleMask: [.titled, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        w.animationBehavior = .none
        if bar { w.titleVisibility = .hidden; w.titlebarAppearsTransparent = true; w.toolbar = NSToolbar(identifier: "test"); w.toolbarStyle = .unified }
        return w
    }

    func testAMenuIsWholeAtEveryCornerOfTheScreen() throws {
        let w = window(NSSize(width: 300, height: 200)), screen = NSScreen.room(or: w)
        for lines in [3, 12, 90] { for up in [false, true] { for right in [false, true] {
            for c in [screen.origin, NSPoint(x: screen.maxX - 30, y: screen.minY), NSPoint(x: screen.minX, y: screen.maxY - 30), NSPoint(x: screen.maxX - 30, y: screen.maxY - 30), NSPoint(x: screen.midX, y: screen.midY)] {
                menu(lines).open(.button(NSRect(origin: c, size: NSSize(width: 30, height: 30)), right: right, up: up), over: w)
                let p = try XCTUnwrap(BeetleMenuPanel.now)
                XCTAssertTrue(screen.contains(p.frame), "\(lines) lines at \(c): \(p.frame)")
                // One longer than the screen scrolls.
                p.contentView?.layoutSubtreeIfNeeded()
                let roll = try XCTUnwrap(p.contentView?.subviews.first as? NSScrollView)
                XCTAssertEqual(roll.hasVerticalScroller, lines == 90)
                BeetleMenu.close()
            }
        } } }
    }

    // ---------- the card over the usage rings ----------

    private let account: HomeAccount = {
        var a = HomeAccount(.of(["id": "a", "name": "Claude Max", "connected": true, "meters": JSON.array([
            .of(["label": "Session", "used": 0.32, "windowSecs": 18000, "resetAt": "2027-01-02T12:00:00Z"]), .of(["label": "Week", "used": 0.79, "windowSecs": 604800, "resetAt": "2027-01-04T12:00:00Z"]),
        ])]))
        a.provider = "claude"
        return a
    }()

    func testTheUsageCardIsWholeWhereverItsWindowIs() throws {
        let screen = NSScreen.room()
        defer { HoverCard.shared.close() }
        // The smallest Beetle there is, at each corner of the screen and hanging over its edges.
        for at in [screen.origin, NSPoint(x: screen.maxX - 760, y: screen.minY), NSPoint(x: screen.minX, y: screen.maxY - 480), NSPoint(x: screen.maxX - 760, y: screen.maxY - 480), NSPoint(x: screen.minX - 120, y: screen.minY - 20), NSPoint(x: screen.maxX - 200, y: 300)] {
            let w = window(NSSize(width: 760, height: 480), at: at)
            w.setFrameOrigin(at)
            let ring = NSView(frame: NSRect(x: 150, y: 14, width: 28, height: 28))
            w.contentView?.addSubview(ring)
            w.orderFrontRegardless()
            defer { w.orderOut(nil) }
            HoverCard.shared.show(AnyView(UsageCard(account: account)), about: ring)
            let p = try XCTUnwrap(HoverCard.shared.panel)
            XCTAssertTrue(screen.contains(p.frame), "\(at): \(p.frame) on \(screen)")
            XCTAssertEqual(p.frame.width, 222, accuracy: 1)
            XCTAssertGreaterThan(p.frame.height, 80, "both limits are on it")
            XCTAssertTrue(p.ignoresMouseEvents)
            // The window changes: the card is gone, and never in a wrong place.
            w.setContentSize(NSSize(width: 800, height: 500))
            XCTAssertNil(HoverCard.shared.panel)
        }
    }

    func testACardTallerThanTheScreenScrolls() throws {
        let w = window(NSSize(width: 400, height: 300)), v = NSView(frame: NSRect(x: 10, y: 10, width: 28, height: 28))
        w.contentView?.addSubview(v)
        w.orderFrontRegardless()
        defer { HoverCard.shared.close(); w.orderOut(nil) }
        HoverCard.shared.show(AnyView(Color.red.frame(width: 222, height: 4000)), about: v)
        let p = try XCTUnwrap(HoverCard.shared.panel), screen = NSScreen.room(or: w)
        XCTAssertTrue(screen.contains(p.frame))
        XCTAssertFalse(p.ignoresMouseEvents)
    }

    // ---------- sheets ----------

    private struct Sheets<Inside: View>: View {
        var nested = false
        @ViewBuilder var inside: () -> Inside
        @State private var on = true
        @State private var also = true
        var body: some View {
            Color.gray.sheet(isPresented: $on) { if nested { SheetBody(width: 420) { Text("Under").padding(40) }.sheet(isPresented: $also) { inside() } } else { inside() } }
        }
    }

    private func wait(_ seconds: Double = 2, until done: () -> Bool) { let end = Date().addingTimeInterval(seconds); while !done(), Date() < end { RunLoop.main.run(until: Date().addingTimeInterval(0.02)) } }
    private func settle() { RunLoop.main.run(until: Date().addingTimeInterval(0.35)) }
    private func last(_ w: NSWindow) -> NSWindow? { var s = w.attachedSheet; while let n = s?.attachedSheet { s = n }; return s }

    /// A sheet on a window this size, and then on one that is made smaller and bigger under it.
    private func whole<V: View>(_ name: String, tall: CGFloat? = nil, nested: Bool = false, @ViewBuilder _ inside: @escaping () -> V) throws {
        let w = window(NSSize(width: 760, height: 480), bar: true)
        w.contentView = NSHostingView(rootView: Sheets(nested: nested, inside: inside))
        (w.contentView as? NSHostingView<Sheets<V>>)?.sizingOptions = []
        w.orderFrontRegardless()
        defer { var s: [NSWindow] = [], n = w.attachedSheet; while let x = n { s.append(x); n = x.attachedSheet }; for x in s.reversed() { x.sheetParent?.endSheet(x) }; w.orderOut(nil) }
        wait { nested ? w.attachedSheet?.attachedSheet != nil : w.attachedSheet != nil }
        settle()
        for size in [NSSize(width: 760, height: 480), NSSize(width: 430, height: 300), NSSize(width: 1100, height: 760), NSSize(width: 760, height: 480)] {
            w.setContentSize(size)
            settle()
            let s = try XCTUnwrap(last(w), name)
            XCTAssertGreaterThanOrEqual(s.frame.minY, w.frame.minY, "\(name) in \(size): \(s.frame) in \(w.frame)")
            XCTAssertLessThanOrEqual(s.frame.maxY, w.frame.maxY, name)
            XCTAssertGreaterThanOrEqual(s.frame.minX, w.frame.minX, name)
            XCTAssertLessThanOrEqual(s.frame.maxX, w.frame.maxX, name)
            if let tall, size.height == 760 { XCTAssertEqual(s.frame.height, tall, accuracy: 2, "\(name): as tall as it wants where there is room") }
        }
    }

    func testASheetIsNeverBiggerThanItsWindow() throws {
        try whole("a long one", tall: 640) { SheetBody(width: 460) { ForEach(0..<60) { Text("Line \($0)").padding(6) } } }
        try whole("a wide one", tall: 640) { SheetBody(width: 620) { ForEach(0..<60) { Text("Line \($0)").padding(6) } } }
        try whole("a short one") { SheetBody(width: 380) { Text("Sure?").padding(20) } }
        try whole("the picker of people", tall: 520) { VStack { Text("New group"); ScrollView { ForEach(0..<60) { Text("Person \($0)") } } }.sheetSize(width: 440, height: 520) }
        try whole("a panel", tall: 620) { ScrollView { ForEach(0..<90) { Text("Part \($0)") } }.sheetSize(width: 460, least: 160, most: 620) }
        try whole("one on another", nested: true) { SheetBody(width: 620) { ForEach(0..<60) { Text("Line \($0)").padding(6) } } }
    }

    // ---------- small windows over everything ----------

    func testASmallWindowComesBackWholeFromOverTheEdge() {
        let screen = NSScreen.room(), w = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 340, height: 500), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        for at in [NSPoint(x: screen.maxX - 20, y: screen.maxY - 20), NSPoint(x: screen.minX - 330, y: screen.minY - 490), NSPoint(x: screen.maxX - 20, y: screen.minY - 490), NSPoint(x: screen.minX - 330, y: screen.maxY - 20), NSPoint(x: 90000, y: 90000)] {
            OnScreen.put(w, at: NSRect(origin: at, size: NSSize(width: 340, height: 500)))
            XCTAssertTrue(screen.contains(w.frame), "\(at): \(w.frame)")
            XCTAssertEqual(w.frame.size, NSSize(width: 340, height: 500))
        }
        // Kept from a bigger screen.
        OnScreen.put(w, at: NSRect(x: 0, y: 0, width: 5000, height: 4000))
        XCTAssertTrue(screen.contains(w.frame))
    }

    // ---------- beside something in a long list ----------

    func testWhatIsInSightIsToldWhenNotAllOfItIs() {
        final class Flipped: NSView { override var isFlipped: Bool { true } }
        let w = window(NSSize(width: 300, height: 200)), list = NSScrollView(frame: NSRect(x: 0, y: 0, width: 300, height: 200)), page = Flipped(frame: NSRect(x: 0, y: 0, width: 300, height: 2000))
        list.documentView = page
        w.contentView = list
        func told(_ top: CGFloat, _ tall: CGFloat, scrolled: CGFloat) -> ClosedRange<CGFloat>? {
            list.contentView.scroll(to: NSPoint(x: 0, y: scrolled))
            var got: ClosedRange<CGFloat>?
            let v = NSHostingView(rootView: InSight { got = $0 })
            v.sizingOptions = []
            v.frame = NSRect(x: 0, y: top, width: 200, height: tall)
            page.addSubview(v)
            v.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
            v.removeFromSuperview()
            return got
        }
        let height = list.contentView.bounds.height
        XCTAssertNil(told(560, 40, scrolled: 500), "all of it is in sight")
        XCTAssertEqual(told(400, 600, scrolled: 500), 100...(100 + height))
        XCTAssertEqual(told(500 + height - 20, 300, scrolled: 500), (20 - height)...20)
    }

    func testSettingsLieInTheirWindow() {
        for w in stride(from: 320, through: 2600, by: 120) { for h in stride(from: 240, through: 1500, by: 90) {
            let r = SettingsRoom.of(CGSize(width: w, height: h))
            XCTAssertTrue(CGRect(x: 0, y: 0, width: w, height: h).insetBy(dx: -0.5, dy: -0.5).contains(r), "\(w) x \(h): \(r)")
        } }
    }
}
