import AppKit
import SwiftUI
import XCTest

/// The foot of the chat list (Sources/Chats/FootButtons.swift): who you are on the left, what is left of the AI accounts on
/// the right, in the narrowest list and the widest. `BEETLE_SHOTS` keeps the pictures.
@MainActor
final class FootTests: XCTestCase {
    private func account(_ id: String, _ provider: String, _ name: String, _ used: [Double]) -> HomeAccount {
        var a = HomeAccount(.of(["id": id, "name": name, "connected": true, "meters": JSON.array(used.enumerated().map { i, u in
            .of(["label": i == 0 ? "5 hours" : "Week", "used": u, "windowSecs": i == 0 ? 18000 : 604800, "resetAt": "2030-01-02T12:00:00Z"])
        })]))
        a.provider = provider
        return a
    }
    private var accounts: [HomeAccount] { [account("a", "claude", "Claude Max", [0.32, 0.79]), account("b", "codex", "ChatGPT Plus", [0.1, 0.45]), account("c", "gemini", "Gemini", [0.96])] }
    private let who = Who(id: "maya", name: "Maya Fernandes", kind: "carbon", uuid: "u1")

    private func menu(_ did: @escaping (String) -> Void = { _ in }) -> BeetleMenu {
        BeetleMenu(groups: [
            [.init(who, detail: "maya", on: true) { did("maya") }, .init(Who(id: "north", name: "Northwind Studio", uuid: "u2"), detail: "Organization", on: false) { did("north") }],
            [.init("Settings", Ph.gearSix) { did("settings") }], [.init("Sign out", Ph.signOut) { did("out") }],
        ])
    }

    private func foot(_ bad: String?, _ shown: [HomeAccount], _ wide: CGFloat) -> NSHostingView<AnyView> {
        let v = NSHostingView(rootView: AnyView(HStack(spacing: 4) {
            FootAccount(who: who) { self.menu() }
            FootUsage(bad: bad, shown: shown) {}
        }.padding(6).frame(width: wide).background(Ui.canvas)))
        v.frame = NSRect(origin: .zero, size: v.fittingSize)
        return v
    }

    private func keep(_ v: NSView, _ name: String) throws {
        guard let to = ProcessInfo.processInfo.environment["BEETLE_SHOTS"] else { return }
        v.layoutSubtreeIfNeeded()
        let pic = try XCTUnwrap(v.bitmapImageRepForCachingDisplay(in: v.bounds))
        v.cacheDisplay(in: v.bounds, to: pic)
        try pic.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: "\(to)/\(name).png"))
    }

    func testItIsAsWideAsTheListAndNoTaller() throws {
        for look in [NSAppearance.Name.aqua, .darkAqua] {
            let w = NSWindow(contentRect: NSRect(x: 200, y: 200, width: 500, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
            w.isReleasedWhenClosed = false
            w.appearance = NSAppearance(named: look)
            let all: [(bad: String?, shown: [HomeAccount])] = [(nil, accounts), (nil, []), ("Home is signed out", [])]
            for (i, one) in all.enumerated() {
                for wide in [240, 320, 440] as [CGFloat] {
                    let v = foot(one.bad, one.shown, wide)
                    XCTAssertEqual(v.fittingSize.width, wide, accuracy: 0.5, "nothing on it is wider than the list")
                    XCTAssertEqual(v.fittingSize.height, 56, accuracy: 0.5)
                    w.contentView = v
                    try keep(v, "foot-\(look == .aqua ? "light" : "dark")-\(i)-\(Int(wide))")
                }
            }
        }
    }

    private func space(_ name: String) -> Space { Space(.of(["kind": "organization", "org_id": name.lowercased(), "name": name])) }

    /// With several accounts the foot says where one is, and that something waits in another; beside Home being signed out the
    /// narrowest list has no room for a name, so only the photo stays.
    func testItSaysWhichAccountIsOpenAndLeavesTheNameOutWhereThereIsNoRoom() throws {
        func foot(_ wide: CGFloat, _ place: String?, _ more: Int, _ bad: String?) -> NSHostingView<AnyView> {
            let v = NSHostingView(rootView: AnyView(HStack(spacing: 4) {
                FootAccount(who: who, place: place, more: more, bare: bad != nil) { self.menu() }
                FootUsage(bad: bad, shown: bad == nil ? accounts : []) {}
            }.padding(6).frame(width: wide).background(Ui.canvas)))
            v.frame = NSRect(origin: .zero, size: v.fittingSize)
            return v
        }
        let all: [(String?, Int, String?)] = [("Acme", 3, nil), (nil, 0, nil), ("Acme", 3, "Home is signed out"), (nil, 0, "Home is signed out")]
        for (i, one) in all.enumerated() {
            for wide in [240, 260, 320] as [CGFloat] {
                let v = foot(wide, one.0, one.1, one.2)
                XCTAssertEqual(v.fittingSize.width, wide, accuracy: 0.5)
                XCTAssertEqual(v.fittingSize.height, 56, accuracy: 0.5)
                try keep(v, "several-\(i)-\(Int(wide))")
            }
        }
    }

    func testTheAccountsInTheMenuSayWhereTheyAreAndWhatWaits() throws {
        let w = NSWindow(contentRect: NSRect(x: 200, y: 300, width: 500, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
        w.isReleasedWhenClosed = false
        BeetleMenu(groups: [
            [.init("Maya Fernandes", who, space("Acme"), detail: "maya.acme · Acme · Owner", on: true) {}],
            [.init("Individual", who, Space(), detail: "maya", count: 4) {}, .init("Globex", who, space("Globex"), detail: "maya.globex", count: 12, hushed: true) {}, .init("Add an account…", Ph.plus) {}],
        ]).open(.button(NSRect(x: 206, y: 306, width: 200, height: 44), up: true), over: w)
        defer { BeetleMenu.close() }
        let all = try XCTUnwrap(BeetleMenuPanel.now?.contentView)
        var sheet: BeetleMenuSheet?
        func find(_ v: NSView) { if let s = v as? BeetleMenuSheet { sheet = s }; v.subviews.forEach(find) }
        find(all)
        XCTAssertEqual(sheet?.cell(1)?.accessibilityLabel(), "Individual, maya, 4 unread")
        XCTAssertEqual(sheet?.cell(2)?.accessibilityLabel(), "Globex, maya.globex, 12 unread, muted")
        try keep(all, "accounts-several")
    }

    func testTheMenuOpensUpwardsWithATickAtTheAccountInUse() throws {
        for look in [NSAppearance.Name.aqua, .darkAqua] {
            let w = NSWindow(contentRect: NSRect(x: 200, y: 300, width: 500, height: 400), styleMask: [.titled], backing: .buffered, defer: false)
            w.isReleasedWhenClosed = false
            w.appearance = NSAppearance(named: look)
            let b = NSRect(x: 206, y: 306, width: 200, height: 44)
            menu().open(.button(b, up: true), over: w)
            let p = try XCTUnwrap(BeetleMenuPanel.now), all = try XCTUnwrap(p.contentView)
            XCTAssertEqual(p.frame.minY, b.maxY + 4)
            XCTAssertEqual(p.frame.minX, b.minX)
            XCTAssertEqual(p.walk.titles, ["Maya Fernandes", "Northwind Studio", "Settings", "Sign out"])
            var sheet: BeetleMenuSheet?
            func find(_ v: NSView) { if let s = v as? BeetleMenuSheet { sheet = s }; v.subviews.forEach(find) }
            find(all)
            XCTAssertEqual(sheet?.cell(0)?.accessibilityLabel(), "Maya Fernandes, maya, chosen")
            XCTAssertEqual(sheet?.cell(1)?.accessibilityLabel(), "Northwind Studio, Organization")
            try keep(all, "accounts-\(w.appearance?.name == .aqua ? "light" : "dark")")
            BeetleMenu.close()
        }
    }

    func testTheCardSaysEachLimitInBothLooks() throws {
        for dark in [false, true] {
            let v = NSHostingView(rootView: UsageCard(account: accounts[0]).background(Ui.background))
            v.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            v.frame = NSRect(origin: .zero, size: v.fittingSize)
            XCTAssertEqual(v.fittingSize.width, 222, accuracy: 0.5)
            try keep(v, "card-\(dark ? "dark" : "light")")
        }
    }

    /// A limit that is used up keeps a ring: a light tint of its colour, and not the grey that can't be told from the list behind it.
    func testAnEmptyRingIsStillSeen() throws {
        for dark in [false, true] {
            let all = [account("a", "claude-code", "Claude Max", [1, 1]), account("b", "codex", "ChatGPT Pro", [0.57, 1]), account("c", "codex", "ChatGPT Pro", [0.14])]
            let v = NSHostingView(rootView: HStack(spacing: 8) { ForEach(all) { UsageRings($0, size: 60) } }.padding(12).background(Ui.canvas))
            v.appearance = NSAppearance(named: dark ? .darkAqua : .aqua)
            v.frame.size = v.fittingSize
            v.layoutSubtreeIfNeeded()
            let pic = try XCTUnwrap(v.bitmapImageRepForCachingDisplay(in: v.bounds))
            v.cacheDisplay(in: v.bounds, to: pic)
            let scale = CGFloat(pic.pixelsWide) / v.bounds.width
            func at(_ x: CGFloat, _ y: CGFloat) throws -> NSColor { try XCTUnwrap(pic.colorAt(x: Int(x * scale), y: Int(y * scale))?.usingColorSpace(.sRGB)) }
            // The outer ring of the first at its left edge, where nothing is left, against what is behind it.
            let ring = try at(12 + 30 - 26.6, 12 + 30), ground = try at(4, 4)
            XCTAssertGreaterThan(abs(ring.greenComponent - ground.greenComponent) + abs(ring.blueComponent - ground.blueComponent), 0.1, dark ? "dark" : "light")
            try keep(v, "rings-empty-\(dark ? "dark" : "light")")
        }
    }
}
