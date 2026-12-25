import AppKit
import XCTest

/// The message box: one height whatever is written, ":smile" while typing, and its picker's tabs.
@MainActor
final class BoxTests: XCTestCase {
    private lazy var line: EvenLine = {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../ios/Resources/Fonts/allo.ttf").standardizedFileURL
        CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil)
        return EvenLine(font: Txt.bubble.nsFont, height: 20, ink: .black)
    }()

    private func box(_ text: String = "") -> NSTextView {
        let v = NSTextView(usingTextLayoutManager: false)
        v.isRichText = false
        v.textContainer?.lineFragmentPadding = 0
        v.textContainer?.widthTracksTextView = true
        v.setFrameSize(NSSize(width: 260, height: 20))
        line.dress(v)
        if !text.isEmpty { v.string = text }
        return v
    }

    private func type(_ s: String, _ v: NSTextView) { v.insertText(s, replacementRange: NSRange(location: NSNotFound, length: 0)) }

    private static let scripts = ["a", "😋", "a😋", "👩‍👩‍👧‍👦 hello", "नमस्ते", "مرحبا", "你好", "a नमस्ते 你好 😋"]

    func testALineIsAsTallWhateverIsOnIt() {
        XCTAssertTrue(line.font.fontName.contains("Allo"), line.font.fontName)
        XCTAssertLessThan(line.font.ascender - line.font.descender, line.height)
        XCTAssertEqual(line.tall(box()), 20)
        for t in Self.scripts { XCTAssertEqual(line.tall(box(t)), 20, accuracy: 0.01, t) }
        let plain = Array(repeating: "a", count: 8).joined(separator: "\n"), faces = Array(repeating: "a😋", count: 8).joined(separator: "\n")
        XCTAssertEqual(line.tall(box(plain)), 160, accuracy: 0.01)
        XCTAssertEqual(line.tall(box(faces)), 160, accuracy: 0.01)
        XCTAssertEqual(line.tall(box("a\n")), 40, accuracy: 0.01, "the empty line after a Return")
        XCTAssertEqual(line.tall(box("😋\n\n😋")), 60, accuracy: 0.01)
    }

    func testTypingPastingAndEmptyingKeepTheHeight() {
        let v = box()
        for (s, lines) in [("a", 1), ("😋", 1), (" नमस्ते", 1), ("\n", 2), ("😋😋", 2)] as [(String, CGFloat)] {
            type(s, v)
            XCTAssertEqual(line.tall(v), lines * 20, accuracy: 0.01, "after “\(s)”")
        }
        v.selectAll(nil)
        v.delete(nil)
        XCTAssertEqual(line.tall(v), 20, accuracy: 0.01, "emptied")
        type("😋", v)
        XCTAssertEqual(line.tall(v), 20, accuracy: 0.01, "written into again")
        // Words that bring a look of their own.
        v.textStorage?.append(NSAttributedString(string: "\npasted 😋", attributes: [.font: NSFont.systemFont(ofSize: 24)]))
        XCTAssertEqual(line.tall(v), 40, accuracy: 0.01, "pasted")
        v.string = "a\n😋"
        XCTAssertEqual(line.tall(v), 40, accuracy: 0.01, "put in by the app")
        v.string = ""
        XCTAssertEqual(line.tall(v), 20, accuracy: 0.01, "sent")
    }

    func testMeasuredAsideItIsAsTallAsInTheBox() {
        let long = "This is one long message that goes on for a good while 😋, so that it has to be broken, नमस्ते, somewhere, and then again. "
        for t in Self.scripts + ["", "a\n", "\n\n", "a\n\n😋", long, long + "\n" + long, String(repeating: "x", count: 300)] {
            let v = box(t)
            for w in [260, 670, 61.5, 260] as [CGFloat] {
                v.setFrameSize(NSSize(width: w, height: 20))
                XCTAssertEqual(line.tall(t, width: w), line.tall(v), accuracy: 0.01, "\(w): \(t)")
            }
        }
        XCTAssertEqual(line.tall(long, width: .infinity), 20, accuracy: 0.01)
        XCTAssertGreaterThan(line.tall(long, width: 260), 60)
    }

    func testTheLettersStandInTheMiddleOfEveryLine() throws {
        // As far from the top as from the bottom, to the point they are drawn at.
        XCTAssertEqual(line.baseline - line.font.ascender, line.height - line.baseline + line.font.descender, accuracy: 1)
        for t in Self.scripts {
            let v = box("H\n" + t), lm = try XCTUnwrap(v.layoutManager)
            XCTAssertEqual(line.tall(v), 40, accuracy: 0.01)
            for i in [0, 2] {
                let g = lm.glyphIndexForCharacter(at: i)
                XCTAssertEqual(lm.location(forGlyphAt: g).y, line.baseline, accuracy: 0.01, t)
                XCTAssertEqual(lm.lineFragmentRect(forGlyphAt: g, effectiveRange: nil).height, 20, accuracy: 0.01, t)
            }
        }
    }

    func testOnlyWhatIsAnotherIsPutIn() {
        func check(_ old: String, _ new: String, _ place: NSRange, _ put: String, line: UInt = #line) {
            let (r, s) = old.changed(to: new)
            XCTAssertEqual(r, place, line: line)
            XCTAssertEqual(s, put, line: line)
            XCTAssertEqual((old as NSString).replacingCharacters(in: r, with: s), new, line: line)
        }
        check("at :smile: ok", "at 😄 ok", NSRange(location: 3, length: 7), "😄")
        check("hi @an", "hi @Ana ", NSRange(location: 4, length: 2), "Ana ")
        check("aa", "aaa", NSRange(location: 2, length: 0), "a")
        check("aaa", "aa", NSRange(location: 2, length: 1), "")
        check("😃", "😄", NSRange(location: 0, length: 2), "😄")
        check("x🙌", "x👌", NSRange(location: 1, length: 2), "👌")
        check("same", "same", NSRange(location: 4, length: 0), "")
    }

    // ---------- ":smile" ----------

    func testAColonBeginsAnEmojiOnlyAtTheStartOfAWord() {
        XCTAssertEqual(ChatEmojiWord.typing("hi :smi")?.name, "smi")
        XCTAssertEqual(ChatEmojiWord.typing("hi :smi")?.start, 3)
        XCTAssertEqual(ChatEmojiWord.typing("(:Smi")?.name, "smi")
        XCTAssertEqual(ChatEmojiWord.typing("😋 :+1")?.start, 3, "counted as the box counts")
        XCTAssertEqual(ChatEmojiWord.typing("a\n:smi")?.start, 2)
        XCTAssertEqual(ChatEmojiWord.typing(String(repeating: "a ", count: 400) + ":smi")?.start, 800)
        for t in ["10:30", "http://", "https://a.b", "si:ana", "word:smi", ":s", ":", ":smi le", "::smi", ":" + String(repeating: "a", count: 33)] {
            XCTAssertNil(ChatEmojiWord.typing(t), t)
        }
        XCTAssertEqual(ChatEmojiWord.full("hi :smile:")?.name, "smile")
        XCTAssertEqual(ChatEmojiWord.full(":+1:")?.start, 0)
        for t in ["10:30:", "a:smile:", ":smile", "::", ": :"] { XCTAssertNil(ChatEmojiWord.full(t), t) }
        XCTAssertTrue(ChatEmojiWord.begins("hi :"))
        XCTAssertTrue(ChatEmojiWord.begins(":"))
        XCTAssertFalse(ChatEmojiWord.begins("si:"))
        for t in ["hi :smi", "@an", "/gif", "(:x", "see /usr/bin"] { XCTAssertTrue(ChatEmojiWord.special(t), t) }
        for t in ["", "tomo", "10:30", "a@b.c", "either/or", ":smi le", "@ana "] { XCTAssertFalse(ChatEmojiWord.special(t), t) }
    }

    func testTheBestFitComesFirst() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../web/vendor/emoji/emoji.json").standardizedFileURL
        let all = try XCTUnwrap(JSON.parse(Data(contentsOf: file)).flatMap(EmojiSet.init))
        XCTAssertEqual(all.exact["smile"], "😄")
        XCTAssertEqual(all.named("smile").first?.emoji, "😄", "the whole name")
        XCTAssertEqual(all.named("cat").count, 8)
        XCTAssertEqual(all.named("smi").prefix(3).map(\.name), ["smile", "smirk", "smiley"], "names that start with it, the shortest first")
        XCTAssertEqual(all.named("+1").first?.emoji, "👍")
        XCTAssertTrue(all.named("zzzzqq").isEmpty)
        let few = try XCTUnwrap(EmojiSet(JSON.parse(#"{"categories":["x"],"items":[["1","the hap",["one"],0,["other"]],["2","",["two"],0,["happy"]],["3","",["three"],0,["hap"]],["4","",["happen"],0,[]],["5","",["hap"],0,[]]]}"#)!))
        XCTAssertEqual(few.named("hap").map(\.emoji), ["5", "4", "3", "2", "1"], "whole name, name, tag, tag begun, the rest")
    }

    // ---------- the picker ----------

    func testThePickerHasWhatIsOfferedAndOpensWhereItWasLeft() {
        XCTAssertEqual(ChatKind.offered(gifs: true, stickers: true) { _ in false }, [.emoji, .gif, .sticker])
        XCTAssertEqual(ChatKind.offered(gifs: false, stickers: true) { _ in false }, [.emoji, .sticker])
        XCTAssertEqual(ChatKind.offered(gifs: true, stickers: true) { $0 == "gif" }, [.emoji])
        XCTAssertEqual(ChatKind.offered(gifs: true, stickers: false) { $0 == "emoji" }, [.gif])
        XCTAssertEqual(ChatKind.opening(.gif, left: "sticker", of: [.emoji, .gif, .sticker]), .gif)
        XCTAssertEqual(ChatKind.opening(nil, left: "sticker", of: [.emoji, .gif, .sticker]), .sticker)
        XCTAssertEqual(ChatKind.opening(nil, left: "gif", of: [.emoji]), .emoji, "GIFs went")
        XCTAssertNil(ChatKind.opening(nil, left: "gif", of: []))
    }
}
