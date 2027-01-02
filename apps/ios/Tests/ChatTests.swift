import XCTest
import UIKit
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

    func testAStickerBringsItsPack() {
        var e = entry(["code": "m1"])
        e.attachments = [Sticker(JSON.of(["id": "crab", "emoji": "🦀", "url": "https://dm.test/crab.webp", "pack": "sea"])).attachment]
        XCTAssertTrue(ChatActs.acts(for: e, dm: true, packs: true).contains(.pack))
        XCTAssertEqual(ChatActs.items(for: e, acts: [.reply, .select, .pack, .info]).map(\.title), ["Reply", "Select", "Sticker pack", "Info"])
        // A Beetle that has no packs of one's own yet, and a sticker whose pack it doesn't say.
        XCTAssertFalse(ChatActs.acts(for: e, dm: true).contains(.pack))
        e.attachments[0].sticker?.pack = ""
        XCTAssertFalse(ChatActs.acts(for: e, dm: true, packs: true).contains(.pack))
    }

    /// The same as the web's editor: a photo fills the square, a cut-out is shown whole, and neither can be lost.
    func testAPictureInASticker() {
        var f = StickerFrame(CGSize(width: 800, height: 400), whole: false)
        XCTAssertEqual(f.zoom, 2)
        XCTAssertEqual(f.rect, CGRect(x: -200, y: 0, width: 800, height: 400))
        f.move(to: CGPoint(x: 5000, y: -5000))
        XCTAssertEqual(f.rect.minX, 360)
        XCTAssertEqual(f.rect.maxY, 40)
        f.zoom(to: 9)
        XCTAssertEqual(f.zoom, StickerFrame.most)
        XCTAssertEqual(StickerFrame(CGSize(width: 300, height: 600), whole: true).rect, CGRect(x: 100, y: 0, width: 200, height: 400))
    }

    func testAStickerIsAPngOfItsSquare() throws {
        let g = try XCTUnwrap(CGContext(data: nil, width: 20, height: 10, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        g.setFillColor(CGColor(red: 1, green: 0, blue: 0, alpha: 1)); g.fill([CGRect(x: 0, y: 0, width: 20, height: 10)])
        let red = try XCTUnwrap(g.makeImage())
        let png = try XCTUnwrap(StickerCut.png(red, StickerFrame(CGSize(width: 20, height: 10), whole: true)))
        let back = try XCTUnwrap(StickerCut.open(png))
        XCTAssertEqual([back.width, back.height], [400, 400])
        XCTAssertNil(StickerCut.open(Data("no picture".utf8)))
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
        XCTAssertEqual(ChatActs.fitMedia(nil, 50), CGSize(width: 240, height: 180))
        XCTAssertEqual(ChatActs.fitMedia(0, 0), CGSize(width: 240, height: 180))
        XCTAssertEqual(ChatActs.fitMedia(400, nil, maxWidth: 160), CGSize(width: 160, height: 120))
    }

    func testLocalPictureDimensionsBeforeUpload() throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + ".png")
        defer { try? FileManager.default.removeItem(at: file) }
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        try UIGraphicsImageRenderer(size: CGSize(width: 81, height: 120), format: format)
            .pngData { _ in }.write(to: file)
        let (w, h) = try XCTUnwrap(ChatFiles.pictureSize(file))
        XCTAssertEqual(w, 81)
        XCTAssertEqual(h, 120)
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

    /// A turn of the silicon's other sessions (no carbon named) is never this chat's; this chat's own is.
    func testTurnsOfOtherSessionsAreNotThisChats() {
        XCTAssertTrue(ChatModel.elsewhere(JSON.parse(#"{"type":"turn.end","session":"pulse","entry":{"id":"t1","role":"silicon","text":"pulse 10:52Z"}}"#.data(using: .utf8)!)!))
        XCTAssertTrue(ChatModel.elsewhere(JSON.parse(#"{"type":"turn.text","carbon":null,"delta":"x"}"#.data(using: .utf8)!)!))
        XCTAssertFalse(ChatModel.elsewhere(JSON.parse(#"{"type":"turn.end","carbon":"c:ana","entry":{"id":"t2","role":"silicon","text":""}}"#.data(using: .utf8)!)!))
        XCTAssertFalse(ChatModel.elsewhere(JSON.parse(#"{"type":"message","entry":{"id":"dm-1","role":"silicon","text":"hi"}}"#.data(using: .utf8)!)!))
    }

    // ---------- who is typing, and the row of a silicon at work ----------

    func testTypingDotsGoAfterTenSecondsWithoutAWord() {
        let t0 = Date(timeIntervalSince1970: 1_000)
        var t = ChatTypers()
        t.heard(id: "c:ana", name: "Ana", on: true, now: t0)
        t.heard(id: "c:bo", name: "Bo", on: true, now: t0.addingTimeInterval(4))
        XCTAssertEqual(t.names, ["Ana", "Bo"])
        XCTAssertEqual(t.next, t0.addingTimeInterval(10))
        // Said again: Ana's ten seconds start over, and she keeps her place.
        t.heard(id: "c:ana", name: "Ana", on: true, now: t0.addingTimeInterval(8))
        t.expire(now: t0.addingTimeInterval(15))
        XCTAssertEqual(t.names, ["Ana"])
        t.expire(now: t0.addingTimeInterval(18))
        XCTAssertTrue(t.isEmpty)
        XCTAssertNil(t.next)
    }

    func testTypingEndsWhenToldAndWhenTheirMessageArrives() {
        var t = ChatTypers()
        t.heard(id: "c:ana", name: "Ana", on: true)
        t.heard(id: "c:bo", name: "Bo", on: true)
        t.heard(id: "c:ana", name: "Ana", on: false)
        XCTAssertEqual(t.names, ["Bo"])
        t.stopped("c:bo")
        XCTAssertTrue(t.isEmpty)
        t.heard(id: "c:cy", name: "Cy", on: false)
        XCTAssertTrue(t.isEmpty)
    }

    func testASiliconAtWorkShowsOneRowOfDots() {
        var t = ChatTypers()
        t.heard(id: "si:scout", name: "Scout", on: true)
        XCTAssertEqual(t.shown(silicon: true, working: true), [])
        XCTAssertEqual(t.shown(silicon: true, working: false), ["Scout"])
        XCTAssertEqual(t.shown(silicon: false, working: true), ["Scout"])
    }

    private func live(_ steps: [[String: Any]], text: String = "") -> Live {
        Live(JSON.parse(try! JSONSerialization.data(withJSONObject: ["id": "t1", "steps": steps, "text": text]))!)
    }

    func testTheWorkingRowSaysTheNewestStep() {
        XCTAssertNil(ChatLiveRow.label(live([])))
        let read = ["id": "a", "kind": "tool", "label": "Reading genes/guide.md", "status": "completed"]
        let look = ["id": "b", "kind": "tool", "label": "Looking for an app: notes…", "status": "in_progress"]
        // A step that is done stays said until the next one starts: no flash of "Thinking" between two.
        XCTAssertEqual(ChatLiveRow.label(live([read])), "Reading genes/guide.md…")
        XCTAssertEqual(ChatLiveRow.label(live([read, look])), "Looking for an app: notes…")
        XCTAssertEqual(ChatLiveRow.label(live([["id": "c", "kind": "thought", "label": "", "status": "in_progress"]])), "Working…")
        // Once the answer is being written, how much it took.
        XCTAssertEqual(ChatLiveRow.label(live([read], text: "Here")), "Working · 1 step")
        XCTAssertEqual(ChatLiveRow.label(live([read, look], text: "Here")), "Working · 2 steps")
    }

    func testAvatarKeepsTheWebSquircleCornersAtAnySize() {
        for side: CGFloat in [22, 50, 112] {
            let path = Shapes.avatar.path(in: CGRect(x: 0, y: 0, width: side, height: side))
            XCTAssertTrue(path.contains(CGPoint(x: side * 0.1, y: side * 0.1)))
            XCTAssertFalse(path.contains(CGPoint(x: side * 0.03, y: side * 0.03)))
        }
    }

    func testTypingDotPeaksAndRestsOnTheSharedBeat() {
        XCTAssertEqual(Dots.lift(0), 0)
        XCTAssertEqual(Dots.lift(0.39), 1, accuracy: 1e-9)
        XCTAssertEqual(Dots.lift(0.8), 0)
        XCTAssertEqual(Dots.lift(-0.16), 0)
        XCTAssertEqual(Dots.lift(1.69), 1, accuracy: 1e-9)
    }

    @MainActor
    func testLongShareKeepsAllFilesAndOneCaption() {
        let files = (0..<101).map { i in Attachment(["name": .string(String(i))]) }
        let batch = ChatModel.messages(text: "Files", attachments: files, replyTo: "dm-1", model: nil)
        XCTAssertEqual(batch.map(\.text), ["Files", ""])
        XCTAssertEqual(batch.compactMap(\.replyTo), ["dm-1"])
        XCTAssertEqual(batch.flatMap(\.attachments), files)
        XCTAssertEqual(batch.first?.attachments.count, 100)
        XCTAssertEqual(ChatModel.messages(text: "Hi", attachments: [], replyTo: nil, model: nil).count, 1)
    }

    func testOfflinePinUpdateKeepsTheLatestPreview() {
        let known = RailItem(["key": "c:a", "at": "2026", "last": ["text": "New"], "unread": 3])
        let update = RailItem(["key": "c:a", "pin": 1]).keepingPreview(of: known)
        XCTAssertEqual(update.last?.text, "New")
        XCTAssertEqual(update.pin, 1)
        XCTAssertEqual(update.unread, 3)
        XCTAssertEqual(update.at, "2026")
    }

    func testPinnedChatsStayInOrderAboveMoreRecentChats() {
        let rail = Rail(["items": [["key":"a","at":"2028"], ["key":"b","pin":2],
                                    ["key":"c","at":"2027","last":["at":"2027"]], ["key":"d","pin":1]],
                         "hidden": [["key":"e"]]])
        XCTAssertEqual(rail.items.sorted(by: RailItem.precedes).map(\.key), ["d", "b", "c", "a"])
        XCTAssertEqual(rail.hidden.map(\.key), ["e"])
    }

    // ---------- the thread's end ----------

    func testOnlyReadingBackOrAnUnderfilledPageLoadsOlderMessages() {
        var follow = ChatFollowing()
        let bottom = ChatFit(height: 640, content: 12000, gap: 0)
        let top = ChatFit(height: 640, content: 12000, gap: 11360)
        // Reopening a cached page can report the top before the bottom is placed.
        XCTAssertFalse(follow.wantsOlder(top))
        XCTAssertFalse(follow.wantsOlder(bottom))
        XCTAssertTrue(follow.wantsOlder(ChatFit(height: 640, content: 580, gap: -60)))
        XCTAssertFalse(follow.wantsOlder(ChatFit(height: 640, content: 1800, gap: 0)))
        XCTAssertNil(follow.move(from: bottom, to: top, reading: true, calm: true))
        XCTAssertTrue(follow.wantsOlder(top))
        // A prepend moved this reader away from the top. Stop after that page.
        XCTAssertFalse(follow.wantsOlder(ChatFit(height: 640, content: 24000, gap: top.gap)))
        XCTAssertNil(follow.move(from: top, to: bottom, reading: true, calm: true))
        XCTAssertFalse(follow.wantsOlder(top))
    }

    func testBurstDuringReconnectFollowsUntilTheReaderScrollsAway() {
        var follow = ChatFollowing()
        let bottom = ChatFit(height: 640, content: 2000, gap: 0)
        let one = ChatFit(height: 640, content: 2070, gap: 70)
        let two = ChatFit(height: 610, content: 2170, gap: 200)
        XCTAssertEqual(follow.move(from: bottom, to: one, reading: false, calm: true), .glide)
        XCTAssertEqual(follow.move(from: one, to: two, reading: false, calm: true), .jump)
        XCTAssertNil(follow.move(from: bottom, to: one, reading: true, calm: true))
        XCTAssertNil(follow.move(from: one, to: two, reading: false, calm: true))
        XCTAssertNil(follow.move(from: two, to: bottom, reading: true, calm: true))
        XCTAssertEqual(follow.move(from: bottom, to: one, reading: false, calm: false), .jump)
    }

    func testAShortThreadIsAtItsEndAlready() {
        XCTAssertTrue(ChatFit(height: 700, content: 155, gap: -545).rests)
        XCTAssertFalse(ChatFit(height: 700, content: 155, gap: 0.7).rests, "moved out of sight")
        XCTAssertFalse(ChatFit(height: 700, content: 1800, gap: 0).rests, "a long one is taken to its end")
        XCTAssertFalse(ChatFit(height: 700, content: 1800, gap: -80).rests, "looking past its end")
    }

    func testTheThreadsEndIsNoGap() {
        // As the phone gives it: 2332 of thread under a 101 bar, 653 of room, the end in sight.
        XCTAssertEqual(ChatFit.gap(content: 2332, offset: 1578, room: 653, top: 101), 0)
        XCTAssertEqual(ChatFit.gap(content: 2400, offset: 1578, room: 653, top: 101), 68)
    }

    func testWhatGrowsAtTheEndStaysInSight() {
        let at = ChatFit(height: 653, content: 2332, gap: 0)
        // A row that gets taller (a voice note's words opened) or a new one: followed, eased when calm.
        XCTAssertEqual(ChatFit.move(from: at, to: ChatFit(height: 653, content: 2400, gap: 68), calm: true), .glide)
        XCTAssertEqual(ChatFit.move(from: at, to: ChatFit(height: 653, content: 2400, gap: 68), calm: false), .jump)
        XCTAssertEqual(ChatFit.move(from: at, to: ChatFit(height: 653, content: 2350, gap: 18), calm: true), .jump)
        // The keyboard takes room: the end stays.
        XCTAssertEqual(ChatFit.move(from: at, to: ChatFit(height: 359, content: 2332, gap: 294), calm: true), .jump)
        // Reading back: left alone.
        XCTAssertNil(ChatFit.move(from: ChatFit(height: 653, content: 2332, gap: 24), to: ChatFit(height: 653, content: 2400, gap: 92), calm: false))
        XCTAssertNil(ChatFit.move(from: ChatFit(height: 653, content: 2332, gap: 600), to: ChatFit(height: 653, content: 2400, gap: 668), calm: true))
        // It got shorter and the end is past: back to it.
        XCTAssertEqual(ChatFit.move(from: ChatFit(height: 653, content: 2400, gap: 0), to: ChatFit(height: 653, content: 2332, gap: -68), calm: true), .jump)
        // The keyboard goes and leaves room under the end (an iPad's does): back to it too.
        XCTAssertEqual(ChatFit.move(from: ChatFit(height: 359, content: 2332, gap: 0), to: ChatFit(height: 653, content: 2332, gap: -294), calm: true), .jump)
        XCTAssertEqual(ChatFit.move(from: ChatFit(height: 652.4, content: 2332, gap: -20), to: ChatFit(height: 653, content: 2332, gap: -20.6), calm: true), .jump)
        // A short chat that nothing happens to stays as it is.
        XCTAssertNil(ChatFit.move(from: ChatFit(height: 653, content: 300, gap: -353), to: ChatFit(height: 653, content: 300, gap: -353), calm: true))
    }

    @MainActor
    func testReadingPartwayThroughATallBubbleKeepsTheSameLine() {
        let scroll = UIScrollView(frame: CGRect(x: 0, y: 0, width: 360, height: 600))
        let column = UIView(frame: CGRect(x: 0, y: 0, width: 360, height: 2400))
        scroll.addSubview(column)
        scroll.contentSize = column.bounds.size
        let holds = ChatHolds(), bubble = ChatSpot(), next = ChatSpot()
        holds.watch(scroll, ground: column)
        holds.add(bubble)
        holds.add(next)
        holds.place(bubble, at: CGRect(x: 0, y: 300, width: 200, height: 1100))
        holds.place(next, at: CGRect(x: 0, y: 1410, width: 200, height: 80))
        scroll.contentOffset.y = 900

        // A page goes in above and another message appears below in the same update.
        column.frame.size.height += 1020
        scroll.contentSize = column.bounds.size
        holds.place(next, at: next.rect.offsetBy(dx: 0, dy: 920))
        XCTAssertEqual(scroll.contentOffset.y, 900, accuracy: 0.5)
        holds.place(bubble, at: bubble.rect.offsetBy(dx: 0, dy: 920))
        XCTAssertEqual(scroll.contentOffset.y, 1820, accuracy: 0.5)
        // An edit above the same bubble removes a few lines.
        holds.place(bubble, at: bubble.rect.offsetBy(dx: 0, dy: -85))
        XCTAssertEqual(scroll.contentOffset.y, 1735, accuracy: 0.5)
    }

    // ---------- a voice note's words ----------

    func testAVoiceNotesWordsOnOneLine() {
        XCTAssertEqual(ChatTranscript.line("  Hey Scout,\nmove the dinner\n\n to   eight. "), "Hey Scout, move the dinner to eight.")
        XCTAssertEqual(ChatTranscript.line("one line"), "one line")
        XCTAssertEqual(ChatTranscript.line(" \n "), "")
    }


    // ---------- reactions ----------

    func testReactionsAreReadKeptAndOffered() {
        let e = entry(["id": "a1b2c3", "role": "silicon", "reactions": [["emoji": "👍", "count": 2, "mine": true, "names": ["You", "Mira"]], ["emoji": "❤️"], ["count": 3]]])
        XCTAssertEqual(e.reactions.map(\.emoji), ["👍", "❤️"])
        XCTAssertEqual(e.reactions.map(\.count), [2, 1])
        XCTAssertEqual(e.reactions.map(\.mine), [true, false])
        XCTAssertEqual(e.reactions[0].names, ["You", "Mira"])
        // They survive the chat's cache.
        XCTAssertEqual(Entry(e.chatJSON).reactions, e.reactions)
        XCTAssertTrue(entry([:]).reactions.isEmpty)
        XCTAssertTrue(Entry(entry([:]).chatJSON).reactions.isEmpty)
        // Any message Beetle holds can be given one: not a note of the chat's, not one still only here.
        XCTAssertTrue(ChatActs.reactable(e))
        XCTAssertTrue(ChatActs.reactable(entry(["id": "dm-9"])))
        XCTAssertFalse(ChatActs.reactable(entry(["id": "local-1"])))
        XCTAssertFalse(ChatActs.reactable(entry(["role": "system"])))
        XCTAssertEqual(ChatActs.quick.count, 6)
    }

    // ---------- reactions as Silicon DM has them ----------

    func testAReactionGoesBesideTheOthersAndOnlyThatOneIsTakenBack() {
        let e = entry(["id": "a1", "role": "silicon", "reactions": [
            ["emoji": "👍", "count": 2, "mine": true, "names": ["You", "Mira"],
             "who": [["id": "c:me", "name": "Dev", "kind": "carbon", "me": true], ["id": "c:mira", "name": "Mira", "kind": "carbon"]]],
            ["emoji": "\u{2764}", "count": 1, "mine": true, "names": ["You"]],
            ["emoji": ":party_cat:", "count": 1, "mine": false, "names": ["Mira"], "image": "https://e.example/p.png"],
            ["emoji": ":plain:", "image": "http://e.example/x.png"]]])
        // Several can be the carbon's own; the heart is the same one with or without its colour mark.
        XCTAssertEqual(ChatActs.given(e), ["👍", "❤️"])
        XCTAssertEqual(ChatActs.tapped("😂", on: e), ChatReact(emoji: "😂"))
        XCTAssertEqual(ChatActs.tapped("❤️", on: e), ChatReact(emoji: "\u{2764}", remove: true))
        XCTAssertEqual(ChatActs.tapped(e.reactions[0]), ChatReact(emoji: "👍", remove: true))
        XCTAssertEqual(ChatActs.tapped(e.reactions[2]), ChatReact(emoji: ":party_cat:", image: "https://e.example/p.png"))
        // What goes to Beetle: the emoji to add; `remove` only to take that one back; a custom one's picture with it.
        XCTAssertEqual(ChatActs.body(ChatReact(emoji: "😂")), ["emoji": "😂"])
        XCTAssertEqual(ChatActs.body(ChatReact(emoji: "👍", remove: true)), ["emoji": "👍", "remove": true])
        XCTAssertEqual(ChatActs.body(ChatReact(emoji: ":party_cat:", image: "https://e.example/p.png")), ["emoji": ":party_cat:", "image": "https://e.example/p.png"])
        // A custom one's picture (https only), and what it is called aloud.
        XCTAssertEqual(e.reactions[2].image, "https://e.example/p.png")
        XCTAssertNil(e.reactions[3].image)
        XCTAssertEqual(e.reactions[2].spoken, "party cat")
        XCTAssertEqual(e.reactions[0].spoken, "👍")
        // Who gave it, earliest first; from names alone when that is all there is.
        XCTAssertEqual(e.reactions[0].people.map(\.name), ["Dev", "Mira"])
        XCTAssertEqual(e.reactions[0].people.map(\.me), [true, false])
        XCTAssertEqual(e.reactions[1].people.map(\.name), ["You"])
        XCTAssertEqual(e.reactions[1].people.map(\.me), [true])
        XCTAssertEqual(Entry(e.chatJSON).reactions, e.reactions)
    }

    func testAHeldMessageOffersItsActionsInTheMenusOrder() {
        let all: [ChatAct] = [.reply, .copy, .forward, .edit, .select, .info, .inspect, .delete]
        let plain = entry(["id": "a1"])
        XCTAssertEqual(ChatActs.items(for: plain, acts: all).map(\.title), ["Reply", "Copy", "Forward", "Edit", "Select", "Info", "Inspect", "Delete"])
        let given = entry(["id": "a1", "reactions": [["emoji": "👍", "count": 1]]])
        let items = ChatActs.items(for: given, acts: all)
        XCTAssertEqual(items.map(\.title), ["Reply", "Copy", "Forward", "Edit", "Select", "Reactions", "Info", "Inspect", "Delete"])
        XCTAssertEqual(items.filter(\.danger).map(\.title), ["Delete"])
        XCTAssertEqual(items.first { $0.title == "Reactions" }?.act, .reactions)
        // Only what the message allows; nothing at all for one that offers nothing.
        XCTAssertEqual(ChatActs.items(for: given, acts: [.reply, .select]).map(\.title), ["Reply", "Select", "Reactions"])
        XCTAssertTrue(ChatActs.items(for: given, acts: []).isEmpty)
    }

    func testCustomEmojiAreFoundInWords() {
        let e = entry(["text": "hi :Party_Cat: and :nope:", "emojis": [["name": "party_cat", "image": "https://e.example/p.png"], ["name": "x1", "image": "ftp://no"], ["image": "https://e.example/q.png"]]])
        XCTAssertEqual(e.emojis, [CustomEmoji(name: "party_cat", image: "https://e.example/p.png")])
        XCTAssertEqual(e.emojis[0].emoji, ":party_cat:")
        XCTAssertEqual(e.emojiPictures, ["party_cat": "https://e.example/p.png"])
        XCTAssertEqual(Entry(e.chatJSON).emojis, e.emojis)
        let known = Set(e.emojiPictures.keys)
        XCTAssertEqual(ChatEmojiText.parts(e.text, known: known), [.text("hi "), .emoji("party_cat"), .text(" and :nope:")])
        XCTAssertEqual(ChatEmojiText.parts(":party_cat::party_cat:", known: known), [.emoji("party_cat"), .emoji("party_cat")])
        XCTAssertEqual(ChatEmojiText.parts("at 12:30:45", known: known), [.text("at 12:30:45")])
        XCTAssertEqual(ChatEmojiText.parts(":party_cat:", known: []), [.text(":party_cat:")])
        // One to three of them and nothing else is drawn big.
        XCTAssertEqual(ChatEmojiText.only(" :party_cat: :PARTY_CAT:\n", emojis: e.emojis)?.count, 2)
        XCTAssertNil(ChatEmojiText.only(":party_cat: hi", emojis: e.emojis))
        XCTAssertNil(ChatEmojiText.only(":nope: :party_cat:", emojis: e.emojis))
        XCTAssertNil(ChatEmojiText.only(":party_cat::party_cat::party_cat::party_cat:", emojis: e.emojis))
        XCTAssertNil(ChatEmojiText.only(":party_cat:", emojis: []))
    }

    func testEveryEmojiIsReadByKind() {
        let file = #"{"dim":1,"categories":["Smileys","Food","Empty"],"items":[["😀","grinning face",["grinning"],0,["smile","happy"]],["🎉","party popper",["tada"],0,["party","celebration"]],["🥳","partying face",["partying_face"],0,["party"]],["🍕","pizza",["pizza"],1],["",""],["x"]]}"#
        let set = EmojiSet(JSON.parse(file)!)!
        XCTAssertEqual(set.items.map(\.emoji), ["😀", "🎉", "🥳", "🍕"])
        XCTAssertEqual(set.byCategory.map(\.name), ["Smileys", "Food"])
        XCTAssertEqual(set.byCategory[0].items.count, 3)
        XCTAssertEqual(set.items[2].spoken, "partying face")
        XCTAssertNil(EmojiSet(JSON.parse("{}")!))
    }

    // ---------- a message held down ----------

    func testAHeldBubbleStaysPutWhenThereIsRoomAndMovesJustEnoughWhenNot() {
        let screen = CGRect(x: 0, y: 47, width: 390, height: 763)          // between the status bar and the home bar
        let bar = CGSize(width: 310, height: 50), card = CGSize(width: 250, height: 220)
        // Room all round: it does not move; the bar sits above it and the card below, on its side.
        let mid = ChatLiftFit.plan(bubble: CGRect(x: 14, y: 300, width: 200, height: 60), mine: false, bar: bar, card: card, in: screen)
        XCTAssertEqual(mid.bubble, CGRect(x: 14, y: 300, width: 200, height: 60))
        XCTAssertEqual(mid.bar, CGRect(x: 14, y: 242, width: 310, height: 50))
        XCTAssertEqual(mid.card, CGRect(x: 14, y: 368, width: 250, height: 220))
        // The carbon's own: both keep to the trailing side.
        let own = ChatLiftFit.plan(bubble: CGRect(x: 296, y: 300, width: 80, height: 36), mine: true, bar: bar, card: card, in: screen)
        XCTAssertEqual(own.bar.maxX, 376)
        XCTAssertEqual(own.card.maxX, 376)
        // Near the top it comes down so the bar clears the status bar; near the bottom it goes up for the card.
        let high = ChatLiftFit.plan(bubble: CGRect(x: 14, y: 20, width: 200, height: 60), mine: false, bar: bar, card: card, in: screen)
        XCTAssertEqual(high.bar.minY, 57)
        XCTAssertEqual(high.bubble.minY, 115)
        let low = ChatLiftFit.plan(bubble: CGRect(x: 14, y: 760, width: 200, height: 60), mine: false, bar: bar, card: card, in: screen)
        XCTAssertEqual(low.card.maxY, 800)
        XCTAssertEqual(low.bubble.maxY, 572)
        // Taller than the room: shown from its top, as much as fits between the bar and the card.
        let tall = ChatLiftFit.plan(bubble: CGRect(x: 90, y: -400, width: 286, height: 1600), mine: true, bar: bar, card: card, in: screen)
        XCTAssertEqual(tall.bar.minY, 57)
        XCTAssertEqual(tall.bubble.minY, 115)
        XCTAssertEqual(tall.card.maxY, 800)
        XCTAssertEqual(tall.bubble.height, 800 - 228 - 115)
        // A very short screen: the card gives way before the bubble does.
        let short = ChatLiftFit.plan(bubble: CGRect(x: 14, y: 60, width: 200, height: 300), mine: false, bar: bar, card: card, in: CGRect(x: 0, y: 0, width: 390, height: 320))
        XCTAssertEqual(short.bubble.height, ChatLiftFit.least)
        XCTAssertEqual(short.card.height, 320 - 20 - 58 - 72 - 8)
        // Nothing to react with (a message that cannot be): no room is kept for the bar.
        let bare = ChatLiftFit.plan(bubble: CGRect(x: 14, y: 20, width: 200, height: 60), mine: false, bar: .zero, card: card, in: screen)
        XCTAssertEqual(bare.bubble.minY, 57)
    }

    // ---------- uploads ----------

    func testAnUploadSaysHowItIsGoing() {
        XCTAssertEqual(ChatActs.uploadWords(sent: 0, size: 8_400_000, took: 0.2), "Starting…")
        XCTAssertEqual(ChatActs.uploadWords(sent: 8_400_000, size: 8_400_000, took: 9), "Finishing…")
        XCTAssertEqual(ChatActs.uploadWords(sent: 2_100_000, size: 8_400_000, took: 1), "2.1 of 8.4 MB · 25%")
        // The time left, a second and a half in and with five seconds or more to go.
        XCTAssertEqual(ChatActs.uploadWords(sent: 2_100_000, size: 8_400_000, took: 4), "2.1 of 8.4 MB · 25% · 12 s left")
        XCTAssertEqual(ChatActs.uploadWords(sent: 2_100_000, size: 8_400_000, took: 40), "2.1 of 8.4 MB · 25% · 2 min left")
        XCTAssertEqual(ChatActs.uploadWords(sent: 8_000_000, size: 8_400_000, took: 20), "8.0 of 8.4 MB · 95%")
        XCTAssertEqual(ChatActs.uploadWords(sent: 8_000_000, size: 20_000_000, took: 1), "8 of 20 MB · 40%")
        XCTAssertEqual(ChatActs.uploadWords(sent: 168_000, size: 420_000, took: 1), "168 of 420 KB · 40%")
        XCTAssertEqual(ChatActs.uploadWords(sent: 10, size: 0, took: 1), "Starting…")
        XCTAssertEqual(ChatActs.sizeWords(8_400_000), "8.4 MB")
        XCTAssertEqual(ChatActs.sizeWords(420_000), "420 KB")
        XCTAssertEqual(ChatActs.sizeWords(20_000_000), "20 MB")
        XCTAssertEqual(ChatActs.sizeWords(nil), "")
        // Send, pressed too soon, says how far along they all are together.
        XCTAssertEqual(ChatActs.stillUploading([(sent: 620, size: 1000)]), "Still uploading (62%). One moment.")
        XCTAssertEqual(ChatActs.stillUploading([(sent: 500, size: 1000), (sent: 0, size: 1000)]), "Still uploading (25%). One moment.")
        XCTAssertEqual(ChatActs.stillUploading([]), "Still uploading (0%). One moment.")
    }

    @MainActor func testAnUploadKeepsCountOfWhatHasGone() {
        let up = ChatUpload(size: 1000)
        XCTAssertEqual(up.words, "Starting…")
        up.told(sent: 400, of: 1000)
        up.told(sent: 250, of: 1000)                    // word of it out of turn: never backwards
        XCTAssertEqual(up.sent, 400)
        XCTAssertEqual(up.part, 0.4, accuracy: 0.0001)
        up.told(sent: 1000, of: 1000)
        XCTAssertEqual(up.part, 1)
        XCTAssertEqual(up.words, "Finishing…")
        // A size not known before it goes is taken from the request's own.
        let blind = ChatUpload(size: 0)
        blind.told(sent: 10, of: 40)
        XCTAssertEqual(blind.part, 0.25, accuracy: 0.0001)
    }

    // ---------- a group's picture ----------

    func testAGroupPictureIsMadeFitToSend() {
        func png(_ w: CGFloat, _ h: CGFloat) -> Data {
            let f = UIGraphicsImageRendererFormat()
            f.scale = 1
            return UIGraphicsImageRenderer(size: CGSize(width: w, height: h), format: f).pngData { ctx in
                UIColor.systemTeal.setFill()
                ctx.fill(CGRect(x: 0, y: 0, width: w, height: h))
            }
        }
        // Small and of a kind Beetle takes: as it came.
        let small = png(300, 200)
        XCTAssertEqual(GroupPicture.mime(of: small), "image/png")
        XCTAssertEqual(GroupPicture.fit(small)?.mime, "image/png")
        XCTAssertEqual(GroupPicture.fit(small)?.data, small)
        // A big photo: about 512 on its longer side, as a JPEG.
        let fit = GroupPicture.fit(png(2400, 1200))
        XCTAssertEqual(fit?.mime, "image/jpeg")
        XCTAssertEqual(fit.map { GroupPicture.mime(of: $0.data) }, "image/jpeg")
        let size = fit.flatMap { UIImage(data: $0.data) }.map { CGSize(width: $0.size.width * $0.scale, height: $0.size.height * $0.scale) }
        XCTAssertEqual(size, CGSize(width: 512, height: 256))
        XCTAssertLessThanOrEqual(fit?.data.count ?? .max, GroupPicture.most)
        // A GIF goes as it is (it keeps moving); what is no picture does not go.
        let gif = Data([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 1, 0, 1, 0, 0, 0, 0, 0x3B])
        XCTAssertEqual(GroupPicture.fit(gif)?.mime, "image/gif")
        XCTAssertEqual(GroupPicture.mime(of: Data([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])), "image/webp")
        XCTAssertNil(GroupPicture.mime(of: Data("hello".utf8)))
        XCTAssertNil(GroupPicture.fit(Data("hello, not a picture".utf8)))
    }

    // ---------- pages ----------

    /// Messages m<n>, a minute apart, oldest first.
    private func run(_ range: ClosedRange<Int>) -> [Entry] {
        range.map { entry(["id": "m\($0)", "text": "t\($0)", "at": String(format: "2026-12-08T10:%02d:00.000Z", $0)]) }
    }
    private func ids(_ range: ClosedRange<Int>) -> [String] { range.map { "m\($0)" } }

    func testHistoryCarriesWhatAsksForThePageBefore() {
        XCTAssertEqual(History(JSON.parse(#"{"entries":[],"older":"abc"}"#)!).older, "abc")
        XCTAssertNil(History(JSON.parse(#"{"entries":[],"older":null}"#)!).older)
        XCTAssertNil(History(JSON.parse(#"{"entries":[],"older":""}"#)!).older)
        XCTAssertNil(History(JSON.parse(#"{"entries":[]}"#)!).older)
    }

    func testAnOlderPageGoesAboveOldestFirstAndNoneTwice() {
        var held = run(10...19)
        held[0].text = "as held"
        // The page before, and (as if one was read twice) two that are held already.
        let out = ChatPages.older(run(5...11), above: held)
        XCTAssertEqual(out.map(\.id), ids(5...19))
        XCTAssertEqual(out.first { $0.id == "m10" }?.text, "as held")
        XCTAssertEqual(out.map { $0.at ?? "" }, out.map { $0.at ?? "" }.sorted())
        // Page upon page, to the chat's start.
        XCTAssertEqual(ChatPages.older(run(0...4), above: out).map(\.id), ids(0...19))
        XCTAssertEqual(ChatPages.older([], above: held).map(\.id), ids(10...19))
        XCTAssertEqual(ChatPages.older(run(0...3), above: []).map(\.id), ids(0...3))
    }

    func testTheNewestPageReadAgainKeepsThePagesBeforeIt() {
        let held = run(0...19)                 // two pages read before (0–9), and the newest (10–19)
        // The same page again: all that was above it stays.
        XCTAssertEqual(ChatPages.above(held: held, page: run(10...19)).map(\.id), ids(0...9))
        // One more arrived, so the page starts one later: what fell off its top stays too.
        XCTAssertEqual(ChatPages.above(held: held, page: run(11...20)).map(\.id), ids(0...10))
        // One of the page's own was deleted, so it reaches one further back: none twice, and the deleted one gone.
        let page = run(9...19).filter { $0.id != "m15" }
        let above = ChatPages.above(held: held, page: page)
        XCTAssertEqual(above.map(\.id), ids(0...8))
        XCTAssertEqual((above + page).map(\.id), ids(0...19).filter { $0 != "m15" })
        // The page's first was deleted: it is not kept as if it were of a page before.
        XCTAssertEqual(ChatPages.above(held: held, page: run(9...19).filter { $0.id != "m10" }).map(\.id), ids(0...8))
        // So much arrived that nothing of the page is held: what lies between is not known, so nothing stays.
        XCTAssertEqual(ChatPages.above(held: held, page: run(30...39)).map(\.id), [])
        // Nothing held above, or an empty page.
        XCTAssertEqual(ChatPages.above(held: run(10...19), page: run(10...19)).map(\.id), [])
        XCTAssertEqual(ChatPages.above(held: held, page: []).map(\.id), [])
    }

    func testAChatOpenedAgainStartsFromItsNewestPage() {
        let held = run(0...19)
        XCTAssertEqual(ChatPages.newest(held, from: "m10").map(\.id), ids(10...19))
        // Nothing read before it, its first not known, or no longer held: as it is.
        XCTAssertEqual(ChatPages.newest(held, from: "m0").map(\.id), ids(0...19))
        XCTAssertEqual(ChatPages.newest(held, from: nil).map(\.id), ids(0...19))
        XCTAssertEqual(ChatPages.newest(held, from: "gone").map(\.id), ids(0...19))
    }
}

extension ChatTests {
    func testRequestPreviewIsPlainTextWithFullSenderAndExpandableExcerpt() {
        let text = "First\n**Second**\nhttps://example.com/view\nFourth"
        let sender: JSON = ["id": "c:ana", "name": "Ana"]
        let request = Invitation(.of(["kind": "request", "id": "123", "with": sender, "preview": text,
                                      "previewSource": "request", "previewAt": "2026-12-19T09:20:30Z"]))
        XCTAssertEqual(request.sender.id, "c:ana")
        XCTAssertEqual(request.sender.label, "Ana")
        XCTAssertFalse(request.isHistory)
        XCTAssertEqual(request.excerpt, "First\n**Second**\nhttps://example.com/view")
        XCTAssertEqual(request.requestText, text)
        XCTAssertEqual(request.previewAt, "2026-12-19T09:20:30Z")
        let long = String(repeating: "🌍", count: 500)
        let history = Invitation(.of(["kind": "request", "preview": long, "previewSource": "history"]))
        XCTAssertTrue(history.isHistory)
        XCTAssertEqual(history.excerpt.count, 160)
        XCTAssertEqual(history.requestText, long)
    }

    func testRequestWithoutDeliveredTextDoesNotInventAMessage() {
        for data: JSON in [["kind": "request"], ["kind": "request", "preview": " \n", "previewSource": "history"]] {
            let request = Invitation(data)
            XCTAssertEqual(request.requestText, "No message was delivered with this request")
            XCTAssertEqual(request.excerpt, request.requestText)
            XCTAssertFalse(request.isHistory)
        }
        let attachment = Invitation(["kind": "request", "preview": "Voice message"])
        XCTAssertEqual(attachment.excerpt, "Voice message")
        XCTAssertNil(Invitation(["kind": "group", "preview": "Hidden"]).preview)
    }

    func testCloudDraftArrivingDuringAMessageEditWaitsForTheComposer() {
        let before = DraftState(draft: Draft(text: "Before"), version: "1")
        let remote = Draft(text: "From the other device")
        var state = before
        state.answered(before, remote: remote, rev: "2", conflict: false, editing: true)
        XCTAssertEqual(state, before)
        state.answered(before, remote: remote, rev: "2", conflict: false)
        XCTAssertEqual(state.draft, remote)
        XCTAssertEqual(state.version, "2")
        state.edit(Draft(text: "Local write"))
        let sent = state
        state.answered(sent, remote: sent.draft, rev: "3", conflict: false, editing: true)
        XCTAssertNil(state.change)
        XCTAssertEqual(state.version, "3")
    }

    func testDraftConflictAndLateAcknowledgement() {
        var file = Attachment()
        file.local = "file:///private/voice.aac"
        file.voice = true
        var state = DraftState()
        state.edit(Draft(text: "A", attachments: [file]))
        XCTAssertFalse(state.request.text.contains("private"))
        let sent = state
        state.edit(Draft(text: "AB", attachments: [file]))
        let remote = Draft(text: "another device")
        state.answered(DraftState(), remote: remote, rev: "read", conflict: false)
        XCTAssertEqual(state.draft?.text, "AB")
        state.answered(sent, remote: sent.draft, rev: "1", conflict: false)
        XCTAssertEqual(state.version, "1")
        XCTAssertNotNil(state.change)
        let next = state
        state.answered(next, remote: remote, rev: "2", conflict: true)
        XCTAssertEqual(state.other, remote)
        XCTAssertEqual(state.draft, next.draft)
        XCTAssertEqual(DraftState(state.json), state)
        state.edit(Draft())
        XCTAssertTrue(state.request["draft"].isNull)
    }

    func testRailChangesFetchFullDraftAndClearAcrossClients() throws {
        let snapshot: JSON = [
            "items": [["key": "c:123", "draftPreview": "First line…", "draftVersion": "opaque-1"]],
            "hidden": [["key": "s:scout", "draftPreview": "Other draft", "draftVersion": "opaque-2"]]
        ]
        let rail = Rail(snapshot)
        let row = try XCTUnwrap(rail.items.first)
        XCTAssertEqual(row.draftPreview, "First line…")
        XCTAssertEqual(rail.hidden.first?.draftVersion, "opaque-2")
        let cached = Rail.cache(snapshot)
        XCTAssertFalse(cached.text.contains("draftPreview"))
        XCTAssertFalse(cached.text.contains("draftVersion"))
        XCTAssertEqual(Rail(cached).hidden.first?.key, "s:scout")
        var local = DraftState()
        XCTAssertTrue(local.needsRead(for: row))
        let text = "First line\nRest of the draft 🌍"
        let received: JSON = .of(["version": row.draftVersion, "draft": JSON.of(["text": text, "attachments": JSON.array([])])])
        try local.answered(local, response: received)
        XCTAssertEqual(local.draft?.text, text)
        XCTAssertFalse(local.needsRead(for: row))
        let clear = RailItem(["key": "c:123", "draftVersion": "", "draftPreview": .null])
        XCTAssertFalse(local.needsRead(for: clear.keepingPreview(of: row)))
        XCTAssertTrue(local.needsRead(for: clear))
        XCTAssertTrue(local.needsRead(for: RailItem(["key": "c:123"])))
        try local.answered(local, response: ["version": "", "draft": .null])
        XCTAssertNil(local.draft)
        XCTAssertFalse(local.needsRead(for: clear))
    }

    @MainActor
    func testOfflineChangesMaskOlderRailUntilAcknowledged() throws {
        let repo = Repo()
        let remote = RailItem(["key": "s:scout", "draftPreview": "From another device", "draftVersion": "v2"])
        var local = DraftState(version: "v1")
        local.edit(Draft(text: "First\n\n  second"))
        repo.draftChanged(remote.key, state: DraftState(local.json))
        XCTAssertEqual(repo.draftPreview(for: remote), "First second")
        XCTAssertEqual(repo.draftPreview(for: RailItem(["key": "c:different"])), nil)
        local.edit(Draft())
        repo.draftChanged(remote.key, state: local)
        XCTAssertNil(repo.draftPreview(for: remote))
        try local.answered(local, response: ["version": "v2", "conflict": true, "draft": ["text": "From another device"]])
        repo.draftChanged(remote.key, state: local)
        XCTAssertEqual(repo.draftPreview(for: remote), "From another device")
        XCTAssertNil(local.change)
    }

    func testLostWriteReplyIdentifiesOnlyAnAttemptedSave() throws {
        var local = DraftState(version: "base")
        local.edit(Draft(text: "A"))
        local.edit(Draft(text: "AB"))
        XCTAssertNil(local.request.so("previousChange"))
        local.attempted = true
        let inFlight = local
        local = DraftState(local.json)
        local.edit(Draft(text: "ABC"))
        local.edit(Draft(text: "ABCD"))
        XCTAssertEqual(local.request.so("previousChange"), inFlight.change)
        XCTAssertEqual(local.request["draft"].s("text"), "ABCD")
        var clear = DraftState(local.json)
        clear.edit(Draft())
        XCTAssertTrue(clear.request["draft"].isNull)
        XCTAssertEqual(clear.request.so("previousChange"), inFlight.change)
        try local.answered(inFlight, response: ["version": "next", "draft": ["text": "AB"]])
        XCTAssertEqual(local.draft?.text, "ABCD")
        XCTAssertEqual(local.version, "next")
        XCTAssertNil(local.request.so("previousChange"))
        try local.answered(local, response: ["version": "elsewhere", "draft": ["text": "Somebody else"], "conflict": true])
        XCTAssertEqual(local.other?.text, "Somebody else")
        XCTAssertEqual(local.draft?.text, "ABCD")
    }

    func testDraftFilesUseOnlySealedReferencesAndRejectRemoteLocalPaths() throws {
        let voice = Attachment(["voice": true, "name": "recording", "ref": "sealed", "url": "https://example.com/private",
                                "local": "file:///private/voice", "transcript": "private notes"])
        var local = DraftState()
        local.edit(Draft(replyTo: "dm-123", attachments: [voice]))
        XCTAssertEqual(local.pendingPreview, "Voice note")
        XCTAssertEqual(local.request["draft"]["attachments"], [["ref": "sealed"]])
        let before = local
        XCTAssertThrowsError(try local.answered(before, response: ["version": "v2", "draft": ["attachments": [voice.json]]]))
        XCTAssertEqual(local, before)
        XCTAssertThrowsError(try local.answered(before, response: ["version": "v2"]))
        XCTAssertEqual(local, before)
        XCTAssertEqual(Draft(replyTo: "dm-123").preview, "Reply")
        XCTAssertEqual(Draft(attachments: [Attachment(["name": "Budget.pdf"])]).preview, "Budget.pdf")
    }
}
