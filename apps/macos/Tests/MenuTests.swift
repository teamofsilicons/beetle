import AppKit
import SwiftUI
import XCTest

/// Beetle's own menu (Sources/Menu): where it goes, what the keys do in it, and that it is drawn whole.
@MainActor
final class MenuTests: XCTestCase {
    private let screen = NSRect(x: 0, y: 0, width: 1000, height: 700)
    private let size = NSSize(width: 220, height: 300)

    func testItOpensAtThePointerAndStaysOnTheScreen() {
        func at(_ x: CGFloat, _ y: CGFloat) -> NSRect { BeetleMenu.spot(size, NSPoint(x: x, y: y), .pointer, on: screen) }
        XCTAssertEqual(at(300, 500), NSRect(x: 301, y: 199, width: 220, height: 300))
        // No room to the right: to the left of it. None under it: over it.
        XCTAssertEqual(at(900, 500).maxX, 899)
        XCTAssertEqual(at(300, 100).minY, 101)
        for x in stride(from: 0, through: 1000, by: 50) { for y in stride(from: 0, through: 700, by: 50) { XCTAssertTrue(screen.contains(at(CGFloat(x), CGFloat(y))), "\(x), \(y)") } }
        // On a screen beside the first one.
        let second = NSRect(x: -800, y: 100, width: 800, height: 600)
        XCTAssertTrue(second.contains(BeetleMenu.spot(size, NSPoint(x: -10, y: 120), .pointer, on: second)))
    }

    func testItOpensUnderAButtonOrOverIt() {
        let b = NSRect(x: 400, y: 500, width: 28, height: 28)
        XCTAssertEqual(BeetleMenu.spot(size, .zero, .button(b), on: screen), NSRect(x: 400, y: 196, width: 220, height: 300))
        XCTAssertEqual(BeetleMenu.spot(size, .zero, .button(b, right: true), on: screen).maxX, 428)
        XCTAssertEqual(BeetleMenu.spot(size, .zero, .button(b.offsetBy(dx: 0, dy: -400)), on: screen).minY, 132)
    }

    private func walk() -> BeetleMenuWalk { BeetleMenuWalk(faces: 7, titles: ["Reply", "Copy", "Forward", "Select", "Save Screenshot.png", "Info", "Delete"]) }

    func testTheArrowsGoThroughTheFacesAndTheLines() {
        var w = walk()
        w.go(.down); XCTAssertEqual(w.at, 0)
        w.go(.right); w.go(.right); XCTAssertEqual(w.at, 2)
        w.go(.down); XCTAssertEqual(w.at, 7, "the first line")
        w.go(.right); XCTAssertEqual(w.at, 7)
        w.go(.down); XCTAssertEqual(w.at, 8)
        w.go(.up); w.go(.up); XCTAssertEqual(w.at, 2, "the face it came from")
        w.go(.up); XCTAssertEqual(w.at, 13, "round to the last line")
        w.go(.down); XCTAssertEqual(w.at, 2)
        w.go(.first); w.go(.left); XCTAssertEqual(w.at, 6)
        w.go(.last); XCTAssertEqual(w.at, 13)
        var none = BeetleMenuWalk(faces: 0, titles: ["A", "B"])
        none.go(.up); XCTAssertEqual(none.at, 1)
        none.go(.down); XCTAssertEqual(none.at, 0)
    }

    func testLettersGoToTheLineThatBeginsWithThem() {
        var w = walk()
        w.type("s", at: 1); XCTAssertEqual(w.at, 10)
        w.type("s", at: 1.3); XCTAssertEqual(w.at, 11, "the next with an s")
        w.type("s", at: 1.6); XCTAssertEqual(w.at, 10)
        w.type("S", at: 5); w.type("a", at: 5.2); XCTAssertEqual(w.at, 11)
        w.type("d", at: 9); XCTAssertEqual(w.at, 13)
        w.type("x", at: 12); XCTAssertEqual(w.at, 13, "none begins with it")
        w.type("i", at: 12.2); XCTAssertEqual(w.at, 12, "and the next one counts by itself")
    }

    private func entry(_ files: [String] = [], reactions: [JSON] = []) -> Entry {
        Entry(.of(["id": "m1", "code": "c1", "role": "user", "text": "Hello", "at": "2026-12-29T10:00:00Z",
                   "attachments": JSON.array(files.map { .of(["id": "a", "kind": "image", "name": $0, "url": "/x"]) }), "reactions": JSON.array(reactions)]))
    }

    func testAMessagesItemsAreInGroupsWithDeletingLast() {
        let own = ChatActItem(id: "x", title: "Translate this", icon: Ph.translate, iface: "x")
        let all = ChatActs.items(for: entry(["a.png"], reactions: [.of(["emoji": "👍", "count": 1, "mine": true])]), acts: [.reply, .copy, .forward, .edit, .pin, .select, .info, .inspect, .delete], extra: [own])
        XCTAssertEqual(ChatActs.groups(all).map { $0.map(\.title) }, [["Reply", "Copy", "Forward", "Edit", "Pin"], ["Select", "Save a.png", "Reactions", "Translate this"], ["Info", "Inspect"], ["Delete"]])
        XCTAssertEqual(ChatActs.groups(all).flatMap { $0 }.count, all.count)
    }

    // ---------- shown ----------

    private func sample(_ did: @escaping (String) -> Void = { _ in }) -> BeetleMenu {
        func line(_ t: String, _ i: String, _ d: Bool = false) -> BeetleMenu.Line { .init(t, i, danger: d) { did(t) } }
        return BeetleMenu(
            faces: ChatActs.quick.map { e in .init(emoji: e, says: "React with \(e)", on: e == "❤️") { did(e) } } + [.init(icon: Ph.plus, says: "More reactions") { did("more") }],
            groups: [
                [line("Reply", Ph.arrowBendUpLeft), line("Copy", Ph.copy), line("Forward", Ph.arrowBendUpRight), line("Edit", Ph.pencilSimple), line("Pin", Ph.pushPin)],
                [line("Select", Ph.checkCircle), line("Save Screenshot 2026-12-29 at 10.24.02 AM.png", Ph.downloadSimple), line("Reactions", Ph.smiley)],
                [line("Info", Ph.info), line("Inspect", Ph.code)], [], [line("Delete", Ph.trash, true)],
            ])
    }

    private func window() -> NSWindow { NSWindow(contentRect: NSRect(x: 200, y: 200, width: 500, height: 400), styleMask: [.titled], backing: .buffered, defer: false) }

    func testItIsThereAtOnceWithAllOfItAndGoesWhenAskedTo() throws {
        let w = window()
        w.isReleasedWhenClosed = false
        var closed = 0
        sample().open(.button(NSRect(x: 300, y: 600, width: 28, height: 28)), over: w) { closed += 1 }
        let panel = try XCTUnwrap(BeetleMenuPanel.now)
        XCTAssertTrue(panel.isVisible)
        XCTAssertEqual(panel.animationBehavior, .none)
        let sheet = try XCTUnwrap(find(BeetleMenuSheet.self, in: panel.contentView))
        XCTAssertEqual(sheet.subviews.count, 7 + 11)
        // (A long name doesn't make it wide.)
        XCTAssertLessThanOrEqual(panel.frame.width, 310)
        XCTAssertEqual(sheet.accessibilityRole(), .menu)
        XCTAssertEqual(sheet.accessibilityChildren()?.count, 18)
        XCTAssertEqual(sheet.cell(1)?.accessibilityLabel(), "React with ❤️")
        // Another one takes its place; there is never more than one.
        sample().open(.pointer, over: w)
        XCTAssertEqual(closed, 1)
        XCTAssertFalse(panel.isVisible)
        BeetleMenu.close()
        XCTAssertFalse(BeetleMenu.isOpen)
        // With nothing in it, it doesn't open.
        BeetleMenu(groups: [[], []]).open(.pointer, over: w) { closed += 1 }
        XCTAssertFalse(BeetleMenu.isOpen)
        XCTAssertEqual(closed, 2)
    }

    private func key(_ code: UInt16, _ c: String = "", _ with: NSEvent.ModifierFlags = []) -> NSEvent {
        NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: with, timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: 0, context: nil, characters: c, charactersIgnoringModifiers: c, isARepeat: false, keyCode: code)!
    }

    func testItWorksFromTheKeyboard() throws {
        var did: [String] = []
        let w = window()
        w.isReleasedWhenClosed = false
        sample { did.append($0) }.open(.pointer, over: w)
        var panel = try XCTUnwrap(BeetleMenuPanel.now)
        // (It may have the first lit already, when the app that runs the tests isn't in front.)
        while panel.walk.at != 1 { XCTAssertTrue(panel.takes(key(panel.walk.at == nil ? 125 : 124))) }
        XCTAssertTrue(panel.takes(key(36, "\r")))
        XCTAssertEqual(did, ["❤️"])
        XCTAssertFalse(BeetleMenu.isOpen)

        sample { did.append($0) }.open(.pointer, over: w)
        panel = try XCTUnwrap(BeetleMenuPanel.now)
        XCTAssertTrue(panel.takes(key(2, "d")))
        XCTAssertTrue(panel.takes(key(36, "\r")))
        XCTAssertEqual(did, ["❤️", "Delete"])

        sample { did.append($0) }.open(.pointer, over: w)
        panel = try XCTUnwrap(BeetleMenuPanel.now)
        XCTAssertTrue(panel.takes(key(53)), "Escape is the menu's alone")
        XCTAssertFalse(BeetleMenu.isOpen)

        sample { did.append($0) }.open(.pointer, over: w)
        panel = try XCTUnwrap(BeetleMenuPanel.now)
        XCTAssertFalse(panel.takes(key(40, "k", .command)), "a shortcut is the app's")
        XCTAssertFalse(BeetleMenu.isOpen)
        XCTAssertEqual(did.count, 2)
    }

    private func find<T: NSView>(_ t: T.Type, in v: NSView?) -> T? {
        guard let v else { return nil }
        return v as? T ?? v.subviews.lazy.compactMap { self.find(t, in: $0) }.first
    }

    /// The given reaction is marked, the line under the pointer is lit, in the light look and in the dark. `BEETLE_SHOTS` keeps the pictures.
    func testItIsDrawnInTheLightAndInTheDark() throws {
        for look in [NSAppearance.Name.aqua, .darkAqua] {
            let w = window()
            w.isReleasedWhenClosed = false
            w.appearance = NSAppearance(named: look)
            sample().open(.button(NSRect(x: 300, y: 600, width: 28, height: 28)), over: w)
            let panel = try XCTUnwrap(BeetleMenuPanel.now), all = try XCTUnwrap(panel.contentView)
            _ = panel.takes(key(1, "s"))
            all.layoutSubtreeIfNeeded()
            let pic = try XCTUnwrap(all.bitmapImageRepForCachingDisplay(in: all.bounds))
            all.cacheDisplay(in: all.bounds, to: pic)
            let ground = try XCTUnwrap(pic.colorAt(x: pic.pixelsWide / 2, y: 3)?.usingColorSpace(.sRGB))
            XCTAssertEqual(ground.brightnessComponent > 0.5, look == .aqua)
            if let to = ProcessInfo.processInfo.environment["BEETLE_SHOTS"] { try pic.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: "\(to)/menu-\(look == .aqua ? "light" : "dark").png")) }
            BeetleMenu.close()
        }
    }
}
