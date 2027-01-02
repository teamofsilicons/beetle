import XCTest
import SwiftUI
@testable import Beetle

/// The message box: one height whatever is written, ":smile" while typing, and a real keyboard on the list.
@MainActor
final class BoxTests: XCTestCase {
    private let line = ChatLine()

    override func tearDown() {
        ChatEmojiStore.shared.put(nil)
        super.tearDown()
    }

    private func box(_ text: String = "") -> ChatTextView {
        let v = ChatInput.make(line)
        if !text.isEmpty { line.put(text, in: v) }
        return v
    }

    private func tall(_ v: UITextView, width: CGFloat = 260) -> CGFloat { ChatInput.tall(v, width: width, line: line, lines: 30) }

    // ---------- one height ----------

    func testOneLineIsAsTallAsTheRowWhateverIsOnIt() {
        XCTAssertEqual(ChatBox.side(line), 40, "at the usual text size")
        for t in ["", "a", "😋", "a😋", "👩‍👩‍👧‍👦 hello", "नमस्ते", "مرحبا", "你好", "a नमस्ते 你好 😋"] {
            XCTAssertEqual(tall(box(t)), 40, accuracy: 0.34, "“\(t)”")
        }
    }

    func testEveryLineIsAsTallAsAPlainOne() {
        let plain = Array(repeating: "a", count: 8).joined(separator: "\n"), faces = Array(repeating: "a😋", count: 8).joined(separator: "\n")
        XCTAssertEqual(tall(box(plain)), 18 + 8 * line.height, accuracy: 0.34)
        XCTAssertEqual(tall(box(faces)), tall(box(plain)), accuracy: 0.34)
        XCTAssertEqual(tall(box("a\n")), 18 + 2 * line.height, accuracy: 0.34, "the empty line after a Return")
        XCTAssertEqual(ChatInput.tall(box(plain), width: 260, line: line, lines: 6), 18 + 6 * line.height, accuracy: 0.34)
    }

    /// As the coordinator keeps it, after each edit.
    private func type(_ s: String, in v: UITextView) { v.insertText(s); line.keep(v) }

    func testTypingPastingAndEmptyingKeepTheHeight() {
        let v = box()
        for (s, lines) in [("a", 1), ("😋", 1), (" नमस्ते", 1), ("\n", 2), ("😋😋", 2)] as [(String, CGFloat)] {
            type(s, in: v)
            XCTAssertEqual(tall(v), 18 + lines * line.height, accuracy: 0.34, "after “\(s)”")
        }
        while v.hasText { v.deleteBackward(); line.keep(v) }
        XCTAssertEqual(tall(v), 40, accuracy: 0.34, "emptied")
        type("😋", in: v)
        XCTAssertEqual(tall(v), 40, accuracy: 0.34, "written into again")
        // Words that bring a look of their own.
        v.textStorage.append(NSAttributedString(string: "\npasted 😋", attributes: [.font: UIFont.systemFont(ofSize: 16)]))
        line.keep(v)
        XCTAssertEqual(tall(v), 18 + 2 * line.height, accuracy: 0.34, "pasted")
        line.put("a\n😋", in: v)
        XCTAssertEqual(tall(v), 18 + 2 * line.height, accuracy: 0.34, "put in by the app")
    }

    func testTheCaretKeepsItsHeight() {
        func caret(_ t: String) -> CGFloat { let v = box(t); v.frame = CGRect(x: 0, y: 0, width: 260, height: 40); v.layoutIfNeeded(); return v.caretRect(for: v.endOfDocument).height }
        let plain = caret("a")
        XCTAssertGreaterThan(plain, 10)
        for t in ["😋", "a😋", "नमस्ते"] { XCTAssertEqual(caret(t), plain, accuracy: 0.5, t) }
    }

    /// The letters are in the middle of the row, where a label of that font has them.
    func testTheLettersAreInTheMiddle() throws {
        for t in ["H", "H😋", "H नमस्ते"] {
            let v = box(t)
            v.frame = CGRect(x: 0, y: 0, width: 260, height: 40)
            v.layoutIfNeeded()
            let m = try XCTUnwrap(v.textLayoutManager)
            m.ensureLayout(for: m.documentRange)
            var baseline: CGFloat?
            m.enumerateTextLayoutFragments(from: m.documentRange.location, options: [.ensuresLayout]) { f in
                guard let l = f.textLineFragments.first else { return true }
                baseline = v.textContainerInset.top + f.layoutFragmentFrame.minY + l.typographicBounds.minY + l.glyphOrigin.y
                return false
            }
            let middle = try XCTUnwrap(baseline) - line.font.capHeight / 2
            XCTAssertEqual(middle, 20 - line.font.lineHeight / 2 + line.font.ascender - line.font.capHeight / 2, accuracy: 0.7, t)
        }
    }

    func testNoWritingAssistantInTheBox() {
        if #available(iOS 18.0, *) { XCTAssertEqual(box().writingToolsBehavior, .none) }
    }

    func testTheRowGrowsWithTheReadersTextSize() {
        TextSize.shared.set(.accessibilityExtraExtraExtraLarge)
        defer { TextSize.shared.set(.large) }
        let big = ChatLine(), v = ChatInput.make(big)
        XCTAssertGreaterThan(big.height, line.height)
        big.put("a😋", in: v)
        XCTAssertEqual(ChatInput.tall(v, width: 260, line: big, lines: 6), ChatBox.side(big), accuracy: 0.5)
        XCTAssertEqual(ChatBox.wide(ChatBox.side(big)), 52, "the words keep their room")
        // Changed while there are words in it.
        let old = box("a\nb")
        ChatInput.inset(old, big)
        big.dress(old)
        XCTAssertEqual(ChatInput.tall(old, width: 260, line: big, lines: 6), 18 + 2 * big.height, accuracy: 0.5)
    }

    // ---------- ":smile" ----------

    func testAColonBeginsAnEmojiOnlyAtTheStartOfAWord() {
        XCTAssertEqual(ChatEmojiWord.typing("hi :smi")?.name, "smi")
        XCTAssertEqual(ChatEmojiWord.typing("hi :smi")?.start, 3)
        XCTAssertEqual(ChatEmojiWord.typing("(:Smi")?.name, "smi")
        XCTAssertEqual(ChatEmojiWord.typing("😋 :+1")?.start, 3, "counted as the box counts")
        XCTAssertEqual(ChatEmojiWord.typing("a\n:smi")?.start, 2)
        XCTAssertEqual(ChatEmojiWord.typing(String(repeating: "a ", count: 400) + ":smi")?.start, 800)
        for t in ["10:30", "http://", "https://a.b", "si:ana", "word:smi", ":s", ":", ":smi  le", ":ship it ", ":a cat", ":one two three four five", "::smi", ":" + String(repeating: "a", count: 33)] {
            XCTAssertNil(ChatEmojiWord.typing(t), t)
        }
        XCTAssertEqual(ChatEmojiWord.typing("now :Ship it")?.name, "ship it", "a few words may be one")
        XCTAssertEqual(ChatEmojiWord.typing("now :Ship it")?.start, 4)
        XCTAssertEqual(ChatEmojiWord.full("hi :smile:")?.name, "smile")
        XCTAssertEqual(ChatEmojiWord.full(":+1:")?.start, 0)
        for t in ["10:30:", "a:smile:", ":smile", "::", ": :"] { XCTAssertNil(ChatEmojiWord.full(t), t) }
        XCTAssertTrue(ChatEmojiWord.begins("hi :"))
        XCTAssertTrue(ChatEmojiWord.begins(":"))
        XCTAssertFalse(ChatEmojiWord.begins("si:"))
    }

    /// As the app has them, from its own files.
    private func everyEmoji() throws -> EmojiSet { try XCTUnwrap(EmojiSet.bundled()) }

    func testTheBestFitComesFirst() throws {
        let all = try everyEmoji()
        XCTAssertEqual(all.exact["smile"], "😄")
        XCTAssertEqual(all.named("smile").first?.emoji, "😄", "the whole name")
        XCTAssertEqual(all.named("smi").first?.name, "smile", "the name that was begun")
        XCTAssertEqual(all.named("+1").first?.emoji, "👍")
        XCTAssertEqual(all.named("party").prefix(4).map(\.emoji), ["🎉", "🥳", "🎊", "🎈"])
        XCTAssertEqual(all.named("ship it").prefix(3).map(\.emoji), ["🚀", "📦", "🚢"], "a phrase")
        XCTAssertFalse(all.named("ship i").isEmpty)
        XCTAssertTrue(all.named("done see you").isEmpty, "a sentence that goes on")
        XCTAssertFalse(all.search("see you later").isEmpty, "the picker looks for any words")
        XCTAssertTrue(all.named("zzzzqq").isEmpty)
        XCTAssertEqual(all.named("cat").count, 40)
    }

    /// What the web finds (test/emoji.test.js): the same, in the same order.
    func testItFindsWhatTheWebFinds() throws {
        let all = try everyEmoji()
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../test/standins/emoji-finds.json").standardizedFileURL
        for (q, want) in try XCTUnwrap(JSON.parse(Data(contentsOf: file))?.object) { XCTAssertEqual(all.search(q, most: 20).map(\.emoji), want.array.compactMap(\.string), q) }
    }

    private func chat(_ key: String) throws -> ChatModel {
        ChatEmojiStore.shared.put(try everyEmoji(), own: [CustomEmoji(.of(["name": "smile_party", "image": "https://x.test/p.png"]))].compactMap { $0 })
        let m = ChatModel.of(key)
        m.edited("", cursor: 0)
        return m
    }

    private func type(_ s: String, _ m: ChatModel, keys: Bool = true) { m.edited(s, cursor: (s as NSString).length, keys: keys) }

    func testAnEmojiIsPickedFromTheListWithTheKeyboard() throws {
        let m = try chat("c:box-1")
        type("so :smi", m)
        XCTAssertEqual(m.suggestions.count, 40)
        XCTAssertEqual(m.suggestions.first?.id, ":smile_party:", "the carbon's own first")
        XCTAssertEqual(m.suggestions[1].title, ":smile:")
        XCTAssertEqual(m.suggestionAt, m.suggestions.first)
        XCTAssertTrue(m.keyed)
        XCTAssertTrue(m.listKey(.up))
        XCTAssertEqual(m.suggestionAt, m.suggestions.last, "round the end")
        XCTAssertTrue(m.listKey(.right))
        XCTAssertTrue(m.listKey(.right))
        XCTAssertTrue(m.listKey(.left))
        XCTAssertTrue(m.listKey(.right), "they stand in a row")
        XCTAssertTrue(m.listKey(.take))
        XCTAssertEqual(m.input, "so 😄 ")
        XCTAssertEqual(m.cursor, 6)
        XCTAssertTrue(m.suggestions.isEmpty)
        XCTAssertFalse(m.listKey(.take), "closed: Return sends")
        type("so :smi", m)
        XCTAssertTrue(m.listKey(.tab))
        XCTAssertEqual(m.input, "so :smile_party: ", "one of their own goes in by its name")
    }

    func testAPhraseIsPickedWhole() throws {
        let m = try chat("c:box-9")
        type("now :ship i", m)
        XCTAssertFalse(m.suggestions.isEmpty)
        type("now :ship it", m)
        XCTAssertEqual(m.suggestions.first?.id, "🚀")
        XCTAssertTrue(m.listKey(.take))
        XCTAssertEqual(m.input, "now 🚀 ")
        type("now :done see you", m)
        XCTAssertTrue(m.suggestions.isEmpty, "a sentence")
        XCTAssertFalse(m.listKey(.take), "so Return sends")
        type("/gi", m)
        XCTAssertFalse(m.suggestions.isEmpty)
        XCTAssertFalse(m.listKey(.left), "in a list the arrows to the sides are the words'")
    }

    func testAnEmojiPickedBeforeASpaceDoesNotDoubleIt() throws {
        let m = try chat("c:box-2")
        m.edited("a :pizz b", cursor: 7)
        m.pick(try XCTUnwrap(m.suggestions.first))
        XCTAssertEqual(m.input, "a 🍕 b")
        XCTAssertEqual(m.cursor, 5)
    }

    func testEscClosesTheListUntilTheWordIsLeft() throws {
        let m = try chat("c:box-3")
        type(":smi", m)
        XCTAssertTrue(m.listKey(.close))
        XCTAssertTrue(m.suggestions.isEmpty)
        type(":smil", m)
        XCTAssertTrue(m.suggestions.isEmpty, "still that word")
        XCTAssertFalse(m.listKey(.close), "and Esc is the chat's again")
        type(":smil and :smi", m)
        XCTAssertFalse(m.suggestions.isEmpty, "another")
        type("x", m)
        type(":smi", m)
        XCTAssertFalse(m.suggestions.isEmpty)
        XCTAssertTrue(m.listKey(.leave))
        XCTAssertTrue(m.suggestions.isEmpty)
        XCTAssertEqual(m.input, ":smi", "nothing is put in")
    }

    func testAnEmojiWrittenInFullIsThereAtOnce() throws {
        let m = try chat("c:box-4")
        m.edited("so :smile: yes", cursor: 10)
        XCTAssertEqual(m.input, "so 😄 yes")
        XCTAssertEqual(m.cursor, 5)
        type("so :smile_party:", m)
        XCTAssertEqual(m.input, "so :smile_party:", "their own stays as written")
        type("at 10:30:", m)
        XCTAssertEqual(m.input, "at 10:30:")
        type(":nosuchthing:", m)
        XCTAssertEqual(m.input, ":nosuchthing:")
    }

    /// Typed on without a pause: nothing waits for the box to be drawn again.
    func testAQuickTypistKeepsTheEmojiAndEveryLetter() throws {
        let m = try chat("c:box-7")
        let c = ChatInput(text: "", cursor: 0, rev: m.inputRev, line: line, focus: ChatFocus(), onEdit: { m.edited($0.text, cursor: $0.cursor, composing: $0.composing, keys: true) },
                          onSend: {}, onList: m.listKey, now: { (m.input, m.cursor, m.inputRev) }).makeCoordinator()
        c.rev = m.inputRev
        let v = box()
        v.delegate = c
        for ch in "so :smile: at 10:30 (:tada:) :pizz" { v.insertText(String(ch)) }
        XCTAssertEqual(v.text, "so 😄 at 10:30 (🎉) :pizz")
        XCTAssertEqual(m.input, v.text)
        XCTAssertTrue(m.listKey(.take))
        c.take(v)
        for ch in "yes" { v.insertText(String(ch)) }
        XCTAssertEqual(v.text, "so 😄 at 10:30 (🎉) 🍕 yes")
        XCTAssertEqual(m.input, v.text)
        XCTAssertEqual(tall(v), 40, accuracy: 0.34)
    }

    private struct Shown: View {
        var m: ChatModel
        var focus: ChatFocus
        var body: some View {
            VStack {
                Spacer()
                ChatInput(text: m.input, cursor: m.cursor, rev: m.inputRev, focus: focus, onEdit: { m.edited($0.text, cursor: $0.cursor, composing: $0.composing, keys: true) },
                          onSend: {}, onList: m.listKey, now: { (m.input, m.cursor, m.inputRev) })
                    .frame(width: 260)
            }
        }
    }

    /// Past six lines the box scrolls: what is typed stays in sight and nothing of it goes.
    func testALongMessageIsKeptAndItsEndIsInSight() async throws {
        let m = try chat("c:box-8"), focus = ChatFocus()
        let window = UIWindow(windowScene: try XCTUnwrap(Windows.keyWindow?.windowScene))
        window.frame = CGRect(x: 0, y: 0, width: 390, height: 800)
        window.rootViewController = UIHostingController(rootView: Shown(m: m, focus: focus))
        window.isHidden = false
        defer { window.isHidden = true }
        try await Task.sleep(for: .milliseconds(200))
        let v = try XCTUnwrap(focus.view as? ChatTextView)
        v.becomeFirstResponder()
        var said = ""
        func seen(_ what: String) async throws {
            try await Task.sleep(for: .milliseconds(60))
            XCTAssertEqual(v.text, said, what)
            XCTAssertEqual(m.input, said, what)
            let end = v.caretRect(for: v.endOfDocument)
            XCTAssertGreaterThan(end.height, 10, what)
            XCTAssertGreaterThanOrEqual(end.minY, v.bounds.minY - 0.5, "\(what): \(end) in \(v.bounds)")
            XCTAssertLessThanOrEqual(end.maxY, v.bounds.maxY + 0.5, "\(what): \(end) in \(v.bounds)")
        }
        for i in 1...10 {
            for ch in "line \(i) :smile: of it\n" { v.insertText(String(ch)) }
            said += "line \(i) 😄 of it\n"
            try await seen("after \(i)")
        }
        XCTAssertEqual(v.bounds.height, 18 + 6 * line.height, accuracy: 0.5)
        // One without a Return in it.
        m.edited("", cursor: 0); m.put(""); said = ""
        try await seen("emptied")
        XCTAssertEqual(v.bounds.height, 40, accuracy: 0.5)
        for i in 1...40 { let w = "word\(i) "; for ch in w { v.insertText(String(ch)) }; said += w; try await seen("word \(i)") }
        // And one put there by the app.
        said = Array(repeating: "a draft from the other day", count: 14).joined(separator: " ")
        m.put(said)
        try await seen("put there")
        while !said.isEmpty { v.deleteBackward(); said.removeLast(); if said.count % 40 == 0 { try await seen("\(said.count) left") } }
        XCTAssertEqual(v.bounds.height, 40, accuracy: 0.5)
    }

    func testNothingIsListedWhileAWordIsComposedOrTheEmojiAreNotThere() throws {
        let m = try chat("c:box-5")
        m.edited(":smi", cursor: 4, composing: true)
        XCTAssertTrue(m.suggestions.isEmpty)
        m.edited(":smile:", cursor: 7, composing: true)
        XCTAssertEqual(m.input, ":smile:")
        ChatEmojiStore.shared.put(nil)
        type(":smi", m)
        XCTAssertTrue(m.suggestions.isEmpty)
    }

    func testASlashAlonePicksNoRow() throws {
        let m = try chat("c:box-6")
        type("/", m)
        XCTAssertFalse(m.suggestions.isEmpty)
        XCTAssertNil(m.suggestionAt)
        XCTAssertFalse(m.listKey(.take), "Return sends it as typed")
        XCTAssertTrue(m.listKey(.down))
        XCTAssertEqual(m.suggestionAt, m.suggestions.first)
        type("/em", m)
        XCTAssertEqual(m.suggestionAt?.id, "emoji")
    }

    func testAKeyIsTheListsOnlyAsItIs() {
        XCTAssertEqual(ChatListKey(.keyboardUpArrow, []), .up)
        XCTAssertEqual(ChatListKey(.keyboardReturnOrEnter, []), .take)
        XCTAssertEqual(ChatListKey(.keypadEnter, []), .take)
        XCTAssertNil(ChatListKey(.keyboardReturnOrEnter, .shift), "a new line")
        XCTAssertNil(ChatListKey(.keyboardReturnOrEnter, .command), "sends")
        XCTAssertEqual(ChatListKey(.keyboardTab, []), .tab)
        XCTAssertEqual(ChatListKey(.keyboardTab, .shift), .leave)
        XCTAssertEqual(ChatListKey(.keyboardEscape, []), .close)
        XCTAssertNil(ChatListKey(.keyboardUpArrow, .shift))
        XCTAssertNil(ChatListKey(.keyboardA, []))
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
