import SwiftUI
import XCTest
@testable import Beetle

/// The photos of a chat are drawn when they are near what is in sight, however the chat was laid out.
@MainActor
final class NearTests: XCTestCase {
    @Observable final class Seen { var top = false; var end = false }

    private struct Thread: View {
        var seen: Seen
        var body: some View {
            @Bindable var seen = seen
            ScrollView {
                VStack(spacing: 0) {
                    Color.gray.frame(width: 200, height: 200).background { ChatNear(near: $seen.top) }
                    Color.white.frame(width: 200, height: 6000)
                    Color.gray.frame(width: 200, height: 200).background { ChatNear(near: $seen.end) }
                }
            }
            .defaultScrollAnchor(.bottom)
        }
    }

    private func settle(_ until: () -> Bool) async {
        for _ in 0..<100 where !until() { try? await Task.sleep(nanoseconds: 30_000_000) }
    }

    func testAPictureNearWhatIsInSightIsToldSo() async throws {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let seen = Seen()
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: Thread(seen: seen))
        window.isHidden = false
        defer { window.isHidden = true; window.rootViewController = nil }
        await settle { seen.end }
        XCTAssertTrue(seen.end, "the newest picture, in sight from the start")
        XCTAssertFalse(seen.top, "one 6000 points up")

        func find(_ v: UIView) -> UIScrollView? { (v as? UIScrollView) ?? v.subviews.lazy.compactMap(find).first }
        let scroll = try XCTUnwrap(find(window))
        scroll.setContentOffset(.zero, animated: false)
        await settle { seen.top && !seen.end }
        XCTAssertTrue(seen.top); XCTAssertFalse(seen.end)
        // There and back at once, before anything is drawn: it still ends as it is.
        scroll.setContentOffset(CGPoint(x: 0, y: 5400), animated: false)
        scroll.setContentOffset(.zero, animated: false)
        await settle { seen.top }
        try? await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertTrue(seen.top); XCTAssertFalse(seen.end)
    }

    func testAnIconWithNoFilledDrawingIsItsOutline() {
        XCTAssertTrue(Fonts.hasFill(Ph.play))
        XCTAssertFalse(Fonts.hasFill(Ph.pushPin))
        XCTAssertEqual(Fonts.phosphor(20, fill: true, for: Ph.pushPin).fontName, Fonts.phosphor(20).fontName)
        XCTAssertNotEqual(Fonts.phosphor(20, fill: true, for: Ph.play).fontName, Fonts.phosphor(20).fontName)
        // Every one the app draws has a drawing in one font or the other.
        for icon in [Ph.pushPin, Ph.radioButton, Ph.bugBeetle, Ph.checkSquare, Ph.phoneDisconnect] {
            let set = CTFontCopyCharacterSet(Fonts.phosphor(20, fill: true, for: icon) as CTFont) as CharacterSet
            XCTAssertTrue(icon.unicodeScalars.allSatisfy(set.contains))
        }
    }
}
