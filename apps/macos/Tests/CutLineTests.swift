import AppKit
import XCTest

/// A line of the chat list in more room and less: drawn once, and cut at a letter with its "…" after that.
@MainActor
final class CutLineTests: XCTestCase {
    private let somebody = "Somebody with a long name, and more"
    private func set(_ s: String) -> NSAttributedString { NSAttributedString(string: s, attributes: [.font: Txt.label.native]) }

    func testItEndsAfterTheLastLetterThatHasRoom() {
        let stops: [CGFloat] = [5, 11, 18, 20, 33]
        XCTAssertEqual(LineCut.at(stops, room: 40), 33)
        XCTAssertEqual(LineCut.at(stops, room: 33), 33)
        XCTAssertEqual(LineCut.at(stops, room: 32.5), 20)
        XCTAssertEqual(LineCut.at(stops, room: 12), 11)
        XCTAssertEqual(LineCut.at(stops, room: 4), 0)
        XCTAssertEqual(LineCut.at(stops, room: -20), 0)
        XCTAssertEqual(LineCut.at([], room: 50), 0)
    }

    func testItCanBeCutAfterEachLetterAndNotInsideOne() {
        let s = set("Zoë 👩‍👩‍👧 ok"), stops = LineCut.stops(s)
        XCTAssertEqual(stops.count, "Zoë 👩‍👩‍👧 ok".count)
        XCTAssertEqual(stops, stops.sorted())
        XCTAssertEqual(stops.last ?? 0, s.size().width, accuracy: 1)
        // (Cut after a space, the "…" is at the word.)
        XCTAssertEqual(stops[3], stops[2])
    }

    func testWordsFromTheRightAreTold() {
        XCTAssertTrue("שלום".unicodeScalars.allSatisfy(LineCut.back))
        XCTAssertTrue("مرحبا".unicodeScalars.allSatisfy(LineCut.back))
        XCTAssertFalse("Hello, Zoë 你好 👋".unicodeScalars.contains(where: LineCut.back))
    }

    /// What is seen of it: the words as far as they go, and the "…".
    private func shown(_ on: CALayer) -> (words: CGRect, dots: CGRect?) {
        let l = on.sublayers!
        return (l[0].frame, l[1].isHidden ? nil : l[1].frame)
    }

    func testItIsNeverWiderThanItsRoom() {
        for words in [somebody, "שם ארוך מאוד של מישהו שכתב לנו היום", String(repeating: "long ", count: 200)] {
            let on = CALayer(), line = CutLine(in: on)
            line.put(words, Txt.label, scale: 2)
            for room in stride(from: 300 as CGFloat, through: 20, by: -7) {
                line.place(CGPoint(x: 60, y: 9), room: room)
                let s = shown(on)
                XCTAssertEqual(s.words.minX, 60)
                XCTAssertLessThanOrEqual(s.dots?.maxX ?? s.words.maxX, 60 + room + 0.01, "\(words.prefix(8)) in \(room)")
                if let d = s.dots { XCTAssertEqual(d.minX, s.words.maxX) }
            }
        }
    }

    func testWithRoomAgainItIsAllThere() {
        let on = CALayer(), line = CutLine(in: on)
        line.put(somebody, Txt.label, scale: 2)
        line.place(.zero, room: 400)
        let whole = shown(on)
        XCTAssertNil(whole.dots)
        XCTAssertEqual(whole.words.width, line.width)
        line.place(.zero, room: 90)
        XCTAssertNotNil(shown(on).dots)
        line.place(.zero, room: 400)
        XCTAssertNil(shown(on).dots)
        XCTAssertEqual(shown(on).words, whole.words)
        line.hidden = true
        line.place(.zero, room: 90)
        XCTAssertTrue(on.sublayers!.allSatisfy(\.isHidden))
    }

    func testAFontIsFoundOnce() {
        XCTAssertTrue(Fonts.allo(13.5, 550) === Fonts.allo(13.5, 550))
        XCTAssertFalse(Fonts.allo(13.5, 550) === Fonts.allo(13.5, 650))
        XCTAssertEqual(Fonts.allo(13.5, 550).pointSize, 13.5)
    }
}
