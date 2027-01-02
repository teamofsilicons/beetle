import SwiftUI
import UIKit
import XCTest
@testable import Beetle

/// Nothing that floats is cut off: each of them in a small window and at every corner, and the whole of its box inside. (The sums
/// themselves, Look/Floating.swift, are tried with the Mac's tests too.)
@MainActor
final class FloatingTests: XCTestCase {
    /// A phone upright and on its side with the keyboard up, half an iPad, a third of one, and a whole one.
    private let rooms = [CGSize(width: 320, height: 480), CGSize(width: 667, height: 190), CGSize(width: 375, height: 300), CGSize(width: 320, height: 1000), CGSize(width: 1024, height: 1300)]

    private func corners(_ r: CGRect, _ thing: CGSize, _ test: (CGRect) -> Void) {
        for x in [0, 0.5, 1] as [CGFloat] { for y in [0, 0.5, 1] as [CGFloat] { test(CGRect(x: r.minX + (r.width - thing.width) * x, y: r.minY + (r.height - thing.height) * y, width: thing.width, height: thing.height)) } }
    }

    func testWhatAHeldMessageOffersIsWhole() {
        for room in rooms {
            let b = CGRect(origin: CGPoint(x: 0, y: 20), size: room)
            for lines in [2, 6, 14] { for mine in [false, true] {
                corners(b, CGSize(width: 120, height: 40)) { at in
                    let fit = ChatLiftFit.plan(bubble: at, mine: mine, bar: CGSize(width: 306, height: 50), card: CGSize(width: 250, height: 44 * CGFloat(lines)), in: b)
                    XCTAssertTrue(b.contains(fit.bar), "the emoji in \(room): \(fit.bar)")
                    XCTAssertTrue(b.contains(fit.card), "the lines in \(room): \(fit.card)")
                    XCTAssertFalse(fit.bar.intersects(fit.card))
                }
            } }
        }
    }

    func testTheToastIsWhole() {
        for room in rooms + [CGSize(width: 320, height: 120)] { for line in [CGSize(width: 160, height: 40), CGSize(width: 272, height: 92)] { for foot in [28, 76] as [CGFloat] {
            let b = CGRect(origin: .zero, size: room)
            XCTAssertTrue(b.contains(AtFoot.place(line, in: b, foot: foot)), "\(line) in \(room)")
        } } }
    }

    func testACallsSmallPicturesAreWholeInEveryCorner() {
        for room in rooms { for x in [0.0, 1.0] { for y in [0.0, 1.0] {
            let b = CGRect(origin: .zero, size: room), corner = UnitPoint(x: x, y: y)
            XCTAssertTrue(b.contains(CallStage.tile(in: room, corner)), "the other's in \(room)")
            let long = min(164, min(room.width, room.height) * 0.45)
            for (top, bottom) in [(60, 180), (160, 300)] as [(CGFloat, CGFloat)] {
                XCTAssertTrue(b.contains(CallOwnPicture.place(CGSize(width: long * 9 / 16, height: long), in: room, corner: corner, top: top, bottom: bottom)), "one's own in \(room)")
            }
        } } }
    }

    // ---------- on the screen ----------

    private func window() throws -> UIWindow {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let w = UIWindow(windowScene: scene)
        w.windowLevel = .normal + 5
        w.rootViewController = UIViewController()
        w.isHidden = false
        return w
    }

    private func wait(_ seconds: Double) { RunLoop.main.run(until: Date().addingTimeInterval(seconds)) }
    private func scrolls(_ v: UIView) -> [UIScrollView] { (v as? UIScrollView).map { [$0] } ?? v.subviews.flatMap(scrolls) }

    /// More than the screen has room for: the sheet is inside the window, and the rest of it scrolls.
    func testASheetWithTooMuchInItScrolls() throws {
        struct Host: View {
            @State private var on = true
            var body: some View { Color.white.beetleSheet(isPresented: $on) { ForEach(0..<80) { Text("Line \($0)").padding(6) } } }
        }
        let w = try window()
        defer { w.isHidden = true }
        w.rootViewController = UIHostingController(rootView: Host())
        wait(1.2)
        let sheet = try XCTUnwrap(w.rootViewController?.presentedViewController?.view)
        let at = sheet.convert(sheet.bounds, to: w)
        XCTAssertTrue(w.bounds.insetBy(dx: -0.5, dy: -0.5).contains(at), "\(at) in \(w.bounds)")
        let roll = try XCTUnwrap(scrolls(sheet).first)
        XCTAssertGreaterThan(roll.contentSize.height, roll.bounds.height)
        XCTAssertTrue(w.bounds.insetBy(dx: -0.5, dy: -0.5).contains(roll.convert(roll.bounds, to: w)))
        w.rootViewController?.dismiss(animated: false)
        wait(0.2)
    }

    /// The strip under the chats in the narrowest column and with the largest words.
    func testTheUsageStripKeepsToItsColumn() {
        let accounts = ["a", "b", "c", "d", "e"].map { HomeAccount(.of(["id": $0, "name": "Claude \($0)", "connected": true, "meters": JSON.array([.of(["label": "Week", "used": 0.4, "windowSecs": 604800])])])) }
        for size in [DynamicTypeSize.large, .accessibility5] { for wide in [300, 320, 430] as [CGFloat] {
            let v = UIHostingController(rootView: UsageStrip(accounts: accounts, words: "2 accounts are signed out") {}.environment(\.dynamicTypeSize, size))
            let s = v.sizeThatFits(in: CGSize(width: wide, height: 800))
            XCTAssertLessThanOrEqual(s.width, wide)
            XCTAssertLessThan(s.height, 200)
        } }
    }
}
