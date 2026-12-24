import XCTest
@testable import Beetle

/// The chat's own reading of words: what Android and the web read the same way.
final class ChatTests: XCTestCase {
    private func entry(_ fields: [String: Any]) -> Entry {
        var all: [String: Any] = ["id": "dm-1", "role": "user", "text": "hello", "at": "2026-12-08T10:00:00.000Z"]
        for (k, v) in fields { all[k] = v }
        return Entry(JSON.parse(try! JSONSerialization.data(withJSONObject: all))!)
    }

    // ---------- words ----------

    func testUnmarkTakesTheMarksAway() {
        XCTAssertEqual(ChatWords.unmark("**bold** and *lean* and `code`"), "bold and lean and code")
        XCTAssertEqual(ChatWords.unmark("# Title\n\n- one\n- two"), "Title\n\n• one\n• two")
        XCTAssertEqual(ChatWords.unmark("see [the docs](https://example.com/a)"), "see the docs")
        XCTAssertEqual(ChatWords.unmark("see [the docs](https://example.com/a)", copy: true), "see the docs (https://example.com/a)")
        XCTAssertEqual(ChatWords.unmark("2 * 3 * 4 and __init__"), "2 * 3 * 4 and __init__")
    }

    func testUnmarkKeepsCodeAsWritten() {
        let got = ChatWords.unmark("run:\n```sh\nls *.txt\n```\ndone", copy: true)
        XCTAssertTrue(got.contains("ls *.txt"))
        XCTAssertFalse(got.contains("```"))
    }

    // ---------- links ----------

    func testOnlyHttpAddressesWithAPlainHostAreLinks() {
        XCTAssertEqual(ChatLinks.web("https://github.com/apple/swift")?.host, "github.com")
        XCTAssertNil(ChatLinks.web("javascript:alert(1)"))
        // A name and password in an address are never kept: the link goes where its host says.
        XCTAssertEqual(ChatLinks.web("https://bank.com:pw@evil.example/")?.url.absoluteString, "https://evil.example/")
        XCTAssertNil(ChatLinks.web("ftp://example.com/file"))
    }

    func testAMessageThatIsOnlyALink() {
        XCTAssertNotNil(ChatLinks.only("  https://example.com/a/b  "))
        XCTAssertNil(ChatLinks.only("look: https://example.com/a/b"))
        XCTAssertNil(ChatLinks.only("https://example.com https://example.org"))
    }

    func testALinkSaysWhereItGoes() {
        let u = ChatLinks.web("https://www.example.com/some/long/path/to/a/page.html?x=1")!
        let shown = ChatLinks.shown(u, max: 30)
        XCTAssertEqual(shown.host, "example.com")
        XCTAssertLessThanOrEqual((shown.host + shown.path).count, 31)
    }

    // ---------- Markdown ----------

    func testBlocks() {
        let blocks = ChatMarkdown.blocks("# Plan\n\nFirst this.\n\n1. one\n2. two\n   - inner\n\n> said\n\n```swift\nlet a = 1\n```\n\n---")
        XCTAssertEqual(blocks.first, .heading(1, "Plan"))
        XCTAssertTrue(blocks.contains(.para("First this.")))
        XCTAssertTrue(blocks.contains(.quote("said")))
        XCTAssertTrue(blocks.contains(.code(lang: "swift", text: "let a = 1")))
        XCTAssertEqual(blocks.last, .rule)
        guard let items = blocks.compactMap({ b -> [ChatBlock.Item]? in if case .items(let i) = b { return i } else { return nil } }).first else { return XCTFail("no list") }
        XCTAssertEqual(items.map(\.mark), ["1.", "2.", "•"])
        XCTAssertEqual(items.map(\.text), ["one", "two", "inner"])
        XCTAssertGreaterThan(items[2].depth, items[1].depth)
    }

    func testAFenceLeftOpenIsStillCode() {
        let blocks = ChatMarkdown.blocks("so:\n```\nhalf written")
        XCTAssertEqual(blocks.last, .code(lang: "", text: "half written"))
    }

    func testInlinePieces() {
        let who = Who(id: "si:scout", name: "Scout")
        let pieces = ChatInline.pieces("ask @si:scout about `code`, **bold** and https://github.com/apple/swift", markdown: true) { $0 == "si:scout" ? who : nil }
        var mention: ChatChip?, link: ChatChip?, code: String?, bold = false
        for p in pieces {
            switch p {
            case .chip(let c): if c.kind == "mention" { mention = c } else { link = c }
            case .code(let c): code = c
            case .words(let spans): if spans.contains(where: { $0.bold && $0.text == "bold" }) { bold = true }
            }
        }
        XCTAssertEqual(mention?.label, "@Scout")
        XCTAssertEqual(link?.host, "github.com")
        XCTAssertEqual(code, "code")
        XCTAssertTrue(bold)
    }

    func testAPersonsWordsAreShownAsWritten() {
        let pieces = ChatInline.pieces("**not bold** `not code`", markdown: false) { _ in nil }
        guard pieces.count == 1, case .words(let spans) = pieces[0] else { return XCTFail("more than words") }
        XCTAssertEqual(spans.map(\.text).joined(), "**not bold** `not code`")
        XCTAssertFalse(spans.contains { $0.bold })
    }

    func testEmojiOnly() {
        XCTAssertTrue(ChatInline.emojiOnly("🎉"))
        XCTAssertTrue(ChatInline.emojiOnly(" ❤️‍🔥👍 "))
        XCTAssertFalse(ChatInline.emojiOnly("ok 👍"))
        XCTAssertFalse(ChatInline.emojiOnly("123"))
        XCTAssertFalse(ChatInline.emojiOnly(""))
    }

    // ---------- what can be done with a message ----------

    func testActsFollowWhatSiliconDMHolds() {
        let mine = entry(["code": "m1", "deletable": true])
        XCTAssertEqual(ChatActs.acts(for: mine, dm: true), [.reply, .copy, .forward, .edit, .select, .info, .inspect, .delete])
        XCTAssertEqual(ChatActs.acts(for: mine, dm: false), [.reply, .copy, .select, .info, .inspect])
        let theirs = entry(["role": "other", "code": "m2"])
        XCTAssertEqual(ChatActs.acts(for: theirs, dm: true), [.reply, .copy, .forward, .select, .info, .inspect])
        let local = entry(["id": "l-1"])
        XCTAssertEqual(ChatActs.acts(for: local, dm: true), [.reply, .copy, .select, .info, .inspect])
    }

    func testASiliconsWordsAreCopiedAsTheyRead() {
        let e = entry(["role": "silicon", "text": "**Done.** See `log.txt`"])
        XCTAssertEqual(ChatActs.copyable(e), "Done. See log.txt")
        XCTAssertEqual(ChatActs.copyable(entry(["text": "**as typed**"])), "**as typed**")
    }

    func testAnEntryComesBackFromItsOwnJSON() {
        let e = entry(["code": "m1", "nonce": "ios-0123456789abcdef0123", "status": "read", "edited": true,
                       "reply": ["id": "dm-0", "from": ["id": "c:a", "name": "A"], "text": "before"] as [String: Any]])
        let back = Entry(e.chatJSON)
        XCTAssertEqual(back.id, e.id)
        XCTAssertEqual(back.text, e.text)
        XCTAssertEqual(back.nonce, e.nonce)
        XCTAssertEqual(back.status, e.status)
        XCTAssertEqual(back.reply?.text, "before")
        XCTAssertEqual(back.mine, true)
    }

    // ---------- media and forwarding ----------

    func testMediaKeepsItsShapeAndFits() {
        XCTAssertEqual(ChatActs.fitMedia(1200, 800), CGSize(width: 240, height: 160))
        XCTAssertEqual(ChatActs.fitMedia(100, 50), CGSize(width: 100, height: 50))
        XCTAssertEqual(ChatActs.fitMedia(1000, 4000, maxWidth: 300, maxHeight: 400), CGSize(width: 100, height: 400))
        XCTAssertNil(ChatActs.fitMedia(nil, 50))
        XCTAssertNil(ChatActs.fitMedia(0, 0))
    }

    func testAVideoSaysHowBigItPlays() {
        XCTAssertEqual(ChatActs.videoQuery(width: 1920, height: 1080, rotation: 90, durationMs: 4000), "?w=1080&h=1920&duration=4000")
        XCTAssertEqual(ChatActs.videoQuery(width: 640, height: 480, rotation: 0, durationMs: nil), "?w=640&h=480")
        XCTAssertEqual(ChatActs.videoQuery(width: nil, height: 480, rotation: 0, durationMs: 10), "")
    }

    func testKindsOfFiles() {
        XCTAssertEqual(ChatActs.kind(ofMime: "image/gif"), "gif")
        XCTAssertEqual(ChatActs.kind(ofMime: "image/jpeg"), "image")
        XCTAssertEqual(ChatActs.kind(ofMime: "video/mp4"), "video")
        XCTAssertEqual(ChatActs.kind(ofMime: "audio/mp4"), "audio")
        XCTAssertEqual(ChatActs.kind(ofMime: "application/pdf"), "file")
    }

    func testForwardingSaysHowItWent() {
        XCTAssertEqual(ChatActs.forwardSaying(sent: 1, asked: 1, problem: nil), "Forwarded")
        XCTAssertEqual(ChatActs.forwardSaying(sent: 3, asked: 3, problem: nil), "Forwarded to 3 chats")
        XCTAssertEqual(ChatActs.forwardSaying(sent: 1, asked: 2, problem: "They left."), "Forwarded to 1 of 2 chats. They left.")
    }

    @MainActor
    func testANonceIsOneTheServerTakes() {
        let n = ChatModel.nonce()
        XCTAssertNotNil(n.range(of: "^[\\w-]{8,64}$", options: .regularExpression))
        XCTAssertNotEqual(n, ChatModel.nonce())
    }
}
