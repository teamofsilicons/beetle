import XCTest
@testable import Beetle

/// Mute, what is shown before Beetle answers, a silicon's logs and details, what an edited message
/// said before, the Home's page, and a file card's preview and download.
final class RoundSixTests: XCTestCase {
    private func json(_ text: String) -> JSON { JSON.parse(text)! }
    private let base = "https://beetle.teamofsilicons.com"

    // ---------- mute ----------

    func testMutedIsOnlyThereWhenBeetleSaysSo() {
        XCTAssertTrue(RailItem(json(#"{ "key": "s:scout", "kind": "silicon", "title": "Scout", "muted": true }"#)).muted)
        XCTAssertFalse(RailItem(json(#"{ "key": "s:scout", "kind": "silicon", "title": "Scout" }"#)).muted)
        XCTAssertFalse(RailItem(json(#"{ "key": "s:scout", "kind": "silicon", "title": "Scout", "muted": "yes" }"#)).muted)
    }

    func testTheBadgeLeavesMutedChatsOut() {
        let rail = Rail(json("""
        { "items": [ { "key": "s:scout", "kind": "silicon", "title": "Scout", "unread": 3, "muted": true },
                     { "key": "c:g1", "kind": "group", "title": "Plans", "unread": 2 },
                     { "key": "c:c:ana::c:dev", "kind": "carbon", "title": "Ana", "unread": 4, "muted": true },
                     { "key": "s:moss", "kind": "silicon", "title": "Moss", "unread": 1 } ] }
        """))
        XCTAssertEqual(rail.badge, 3)
        XCTAssertEqual(rail.items.first?.unread, 3, "a muted chat keeps its own count, to show grey")
    }

    func testMutedChatsAreKeptForTheNotificationExtension() {
        MutedChats.save(["s:scout", "c:g1"])
        XCTAssertTrue(MutedChats.has("s:scout"))
        XCTAssertTrue(MutedChats.has("c:g1"))
        XCTAssertFalse(MutedChats.has("s:moss"))
        MutedChats.save([])
        XCTAssertFalse(MutedChats.has("s:scout"))
    }

    // ---------- shown before Beetle answers ----------

    func testAReactionShowsAtOnceAndTakenBackToo() {
        let before = [Reaction(json(#"{ "emoji": "👍", "count": 2, "mine": false, "names": ["Ana", "Bo"] }"#))]
        let given = ChatActs.reacted(before, ChatReact(emoji: "👍"))
        XCTAssertEqual(given.count, 1)
        XCTAssertEqual(given[0].count, 3)
        XCTAssertTrue(given[0].mine)
        // Given twice changes nothing.
        XCTAssertEqual(ChatActs.reacted(given, ChatReact(emoji: "👍")), given)
        let back = ChatActs.reacted(given, ChatReact(emoji: "👍", remove: true))
        XCTAssertEqual(back[0].count, 2)
        XCTAssertFalse(back[0].mine)
        // A new one joins the others; the only one of its kind, taken back, is gone.
        let fresh = ChatActs.reacted(before, ChatReact(emoji: "🎉"))
        XCTAssertEqual(fresh.map(\.emoji), ["👍", "🎉"])
        XCTAssertEqual(ChatActs.reacted(fresh, ChatReact(emoji: "🎉", remove: true)).map(\.emoji), ["👍"])
        // Somebody else's can't be taken back.
        XCTAssertEqual(ChatActs.reacted(before, ChatReact(emoji: "👍", remove: true)), before)
    }

    @MainActor func testAMessageGoesOnlyWhenItsFilesAreWithBeetle() {
        var a = Attachment()
        a.kind = "image"; a.name = "hills.jpg"; a.local = "file:///tmp/hills.jpg"
        var o = Outgoing(nonce: "n1", text: "From the walk")
        XCTAssertTrue(ChatModel.ready(o), "words alone can go")
        o.attachments = [a]
        XCTAssertFalse(ChatModel.ready(o), "its picture is still only on this phone")
        o.attachments[0].ref = "sealed"
        XCTAssertTrue(ChatModel.ready(o))
    }

    @MainActor func testThePictureShownWhileSendingStaysWhenItSettles() {
        var sent = Attachment()
        sent.kind = "image"; sent.name = "hills.jpg"; sent.local = "file:///tmp/hills.jpg"; sent.ref = "sealed"
        var got = Attachment()
        got.kind = "image"; got.name = "hills.jpg"; got.url = "/api/media?u=abc"
        let out = ChatModel.settled([got], from: [sent])
        XCTAssertEqual(out[0].local, "file:///tmp/hills.jpg")
        XCTAssertEqual(out[0].url, "/api/media?u=abc")
        // Not the same things: nothing is carried over.
        XCTAssertNil(ChatModel.settled([got, got], from: [sent])[0].local)
        var file = got
        file.kind = "file"
        XCTAssertNil(ChatModel.settled([file], from: [sent])[0].local)
    }

    // ---------- what an edited message said before ----------

    func testEditsAreNewestFirst() {
        let v = ChatEdits.versions(json("""
        { "versions": [ { "text": "Hello", "at": "2026-12-12T08:00:00.000Z", "attachments": 0 },
                        { "text": "", "at": "2026-12-12T08:01:00.000Z", "attachments": 2 },
                        { "text": "Hello there", "at": "2026-12-12T08:02:00.000Z", "attachments": 1 } ] }
        """))
        XCTAssertEqual(v.map(\.text), ["Hello there", "", "Hello"])
        XCTAssertEqual(v.map(\.files), [1, 2, 0])
        XCTAssertEqual(ChatEdits.blank(2), "2 files")
        XCTAssertEqual(ChatEdits.blank(1), "1 file")
        XCTAssertEqual(ChatEdits.blank(0), "No words")
        XCTAssertTrue(ChatEdits.versions(json("{}")).isEmpty)
    }

    // ---------- a silicon's logs ----------

    private func line(_ p: String, _ at: String, _ level: String = "out", _ text: String = "line") -> String {
        #"{ "at": "\#(at)", "level": "\#(level)", "line": "\#(text) \#(p)", "p": "\#(p)" }"#
    }

    func testLogsPageBackToTheFirstLine() {
        var book = LogBook()
        book.start(json(#"{ "items": [\#(line("2:100", "2026-12-12T09:00:00.000Z")), \#(line("2:200", "2026-12-12T09:00:01.000Z"))], "older": "2:100", "begins": "2026-12-10T08:27:00.000Z" }"#))
        XCTAssertEqual(book.lines.map(\.id), ["2:100", "2:200"])
        XCTAssertEqual(book.older, "2:100")
        XCTAssertEqual(book.begins, "2026-12-10T08:27:00.000Z")
        // The page before goes above; a line that came both ways shows once.
        book.earlier(json(#"{ "items": [\#(line("-1:0", "2026-12-10T08:27:00.000Z")), \#(line("1:50", "2026-12-11T10:00:00.000Z")), \#(line("2:100", "2026-12-12T09:00:00.000Z"))], "older": null }"#))
        XCTAssertEqual(book.lines.map(\.id), ["-1:0", "1:50", "2:100", "2:200"])
        XCTAssertNil(book.older, "the very first line kept is shown")
        XCTAssertEqual(book.begins, "2026-12-10T08:27:00.000Z", "a page that doesn't say when the logs begin doesn't unsay it")
        // An empty page with more before it changes nothing but where to read on from.
        var sparse = LogBook()
        sparse.start(json(#"{ "items": [], "older": "3:0" }"#))
        XCTAssertTrue(sparse.isEmpty)
        XCTAssertEqual(sparse.older, "3:0")
    }

    func testEachDayIsSaidOnceOverItsFirstLine() {
        // Midday, so the day is the same in whatever zone the tests run.
        var book = LogBook()
        book.start(json(#"{ "items": [\#(line("2:1", "2026-12-12T12:00:00.000Z")), \#(line("2:2", "2026-12-12T12:00:01.000Z"))], "older": "2:1" }"#))
        XCTAssertEqual(book.lines.map(\.opensDay), [true, false])
        book.earlier(json(#"{ "items": [\#(line("1:1", "2026-12-11T12:00:00.000Z")), \#(line("1:2", "2026-12-12T11:59:00.000Z"))], "older": null }"#))
        XCTAssertEqual(book.lines.map(\.opensDay), [true, true, false, false], "the day over what was the first line moved up to the line that now begins it")
        book.add([json(line("3:1", "2026-12-13T12:00:00.000Z"))])
        XCTAssertEqual(book.lines.last?.opensDay, true)
    }

    func testLiveLinesGoInOnceAndUnderTheFilter() {
        var book = LogBook()
        book.start(json(#"{ "items": [\#(line("2:1", "2026-12-12T12:00:00.000Z"))], "older": null }"#))
        XCTAssertEqual(book.add([json(line("2:1", "2026-12-12T12:00:00.000Z"))]), 0, "already shown")
        XCTAssertEqual(book.add([json(line("2:2", "2026-12-12T12:00:02.000Z", "error", "Boom"))], matching: "boom"), 1)
        XCTAssertEqual(book.add([json(line("2:3", "2026-12-12T12:00:03.000Z", "out", "fine"))], matching: "boom"), 0)
        XCTAssertEqual(book.add([json(line("2:4", "2026-12-12T12:00:04.000Z", "warning", "careful"))], matching: "WARNING"), 1, "a level, word for word")
        XCTAssertEqual(book.lines.map(\.id), ["2:1", "2:2", "2:4"])
        XCTAssertTrue(book.knows(any: [json(line("2:2", "2026-12-12T12:00:02.000Z"))]))
        XCTAssertFalse(book.knows(any: [json(line("9:9", "2026-12-12T12:00:02.000Z"))]))
    }

    func testFollowingTheNewestLetsTheOldestGo() {
        var book = LogBook()
        let items = (0..<700).map { line("1:\($0)", "2026-12-12T12:00:00.000Z") }.joined(separator: ",")
        book.start(json(#"{ "items": [\#(items)], "older": null }"#))
        book.trim(keep: 400)
        XCTAssertEqual(book.count, 700, "not yet far too many")
        book.trim(keep: 100)
        XCTAssertEqual(book.count, 100)
        XCTAssertEqual(book.older, "1:600", "the lines before what is left are read again from its place")
        XCTAssertEqual(book.lines.first?.opensDay, true)
        // One that went can come back when it is read again.
        book.earlier(json(#"{ "items": [\#(line("1:599", "2026-12-12T12:00:00.000Z"))], "older": "1:599" }"#))
        XCTAssertEqual(book.lines.first?.id, "1:599")
    }

    func testLogWords() {
        XCTAssertEqual(LogWords.tint("error"), .error)
        XCTAssertEqual(LogWords.tint("warning"), .warning)
        for l in ["start", "stop", "event", "turn"] { XCTAssertEqual(LogWords.tint(l), .quiet) }
        for l in ["out", "log", "warn", "beetle", "something-new", ""] { XCTAssertEqual(LogWords.tint(l), .plain, l) }
        XCTAssertEqual(LogWords.path("scout"), "/api/silicons/scout/logs?limit=300")
        XCTAssertEqual(LogWords.path("scout", before: "-1:0", q: "turn ended"), "/api/silicons/scout/logs?limit=300&before=-1%3A0&q=turn%20ended")
        XCTAssertEqual(LogWords.begins(nil), "Start of the logs")
        let now = When.parse("2026-12-12T12:00:00.000Z")!
        XCTAssertTrue(LogWords.begins("2026-12-10T12:00:00.000Z", now: now).hasPrefix("Logs begin 10 Dec, "))
        XCTAssertTrue(LogWords.begins("2025-06-10T12:00:00.000Z", now: now).hasPrefix("Logs begin 10 Jun 2025, "))
    }

    // ---------- a silicon's details ----------

    func testSiliconWords() {
        XCTAssertEqual(SiliconWords.made("beetle:classic"), "Classic")
        XCTAssertEqual(SiliconWords.made("s:scribe"), "Scribe")
        XCTAssertEqual(SiliconWords.made(nil), "Nothing: it was written by hand")
        XCTAssertEqual(SiliconWords.state("crashed"), "Stopped unexpectedly")
        XCTAssertEqual(SiliconWords.state(nil), "Stopped")
        XCTAssertEqual(SiliconWords.mindChip(json(#"{ "name": "intuit", "model": "fast" }"#), fallback: nil), "intuit · Fast")
        XCTAssertEqual(SiliconWords.mindChip(json(#"{ "name": "main", "model": "claude/opus" }"#), fallback: nil), "main · claude/opus")
        XCTAssertEqual(SiliconWords.mindChip(json(#"{ "name": "main", "model": "" }"#), fallback: "opus"), "main · opus unless changed")
        XCTAssertEqual(SiliconWords.gene("beetle:guide"), "guide")
        XCTAssertEqual(SiliconWords.gene("guide"), "guide")
        XCTAssertEqual(SiliconWords.allApps(json(#"{ "coreApps": ["dm", "ring"], "apps": ["briefcase", "dm"] }"#)), ["dm", "ring", "briefcase"])
        XCTAssertEqual(SiliconWords.app("briefcase"), "Briefcase")
        XCTAssertEqual(SiliconWords.app("something-else"), "something-else")
        XCTAssertEqual(SiliconWords.mind("worker").0, "Does the work")
        XCTAssertEqual(SiliconWords.mind("scribe").0, "scribe")
    }

    // ---------- the Home's page ----------

    func testTheHomePageIsTheOnlyOtherPageTheSheetLoads() {
        let b = "https://beetle.example"
        XCTAssertEqual(OpenGate.of(URL(string: "https://backend.example/auth/open?t=abc&to=home"), main: true, page: b, server: "https://backend.example"), .allow)
        XCTAssertEqual(OpenGate.of(URL(string: "\(b)/home.html"), main: true, page: b, server: "https://backend.example"), .allow)
        XCTAssertEqual(OpenGate.of(URL(string: "\(b)/"), main: true, page: b, server: "https://backend.example"), .outside, "the rest of the web app is not for the sheet")
        XCTAssertEqual(OpenGate.of(URL(string: "https://claude.ai/login"), main: true, page: b, server: "https://backend.example"), .outside, "a provider's sign-in page is the browser's")
        XCTAssertTrue(OpenGate.expired(URL(string: "\(b)/home.html#expired=1")))
        XCTAssertFalse(OpenGate.expired(URL(string: "\(b)/home.html")))
        XCTAssertEqual(OpenWhat.home.title, "Home")
    }

    func testWhatTheHomePageSays() {
        XCTAssertEqual(OpenMessage(["beetleOpen": 1, "type": "changed"] as [String: Any]), .changed)
        XCTAssertEqual(OpenMessage(["beetleOpen": 1, "type": "close"] as [String: Any]), .close)
        XCTAssertEqual(OpenMessage(["beetleOpen": 1, "type": "external", "url": "https://claude.ai/oauth"] as [String: Any]), .external("https://claude.ai/oauth"))
        XCTAssertEqual(OpenMessage(["beetleOpen": 1, "type": "copy", "text": "ABCD-1234"] as [String: Any]), .copy("ABCD-1234"))
        guard case .bar(let bar)? = OpenMessage(["beetleOpen": 1, "type": "ready", "title": "Home", "sub": "", "icon": "house-simple", "kind": "home", "actions": [Any](), "depth": 1] as [String: Any]) else {
            return XCTFail("ready is the bar")
        }
        XCTAssertEqual(bar.title, "Home")
        XCTAssertEqual(bar.kind, "home")
        XCTAssertTrue(bar.actions.isEmpty)
    }

    func testDoneWhileEditingIsAWord() {
        let acts = OpenAct.list([["id": "done", "label": "Done", "icon": "check"], ["id": "save", "label": "Save", "icon": "floppy-disk", "primary": true],
                                 ["id": "export", "label": "Download as…", "icon": "download-simple"]] as [[String: Any]])
        XCTAssertEqual(acts.filter(\.word).map(\.id), ["done", "save"])
    }

    // ---------- a file's card ----------

    func testAFileCardCarriesItsPreviewAndDownload() {
        let c = OpenCard(json("""
        { "kind": "briefcase", "how": "viewer", "icon": "file-pdf", "title": "report.pdf", "sub": "PDF · 1.5 MB", "size": 1572864,
          "file": { "name": "report.pdf", "mime": "application/pdf", "size": 1572864, "kind": "pdf", "word": "PDF" },
          "download": "/api/open/file?u=abc&download=1", "thumb": "/api/open/thumb?u=abc&v=3", "peek": "/api/open/peek?u=abc&v=3" }
        """))
        XCTAssertTrue(c.isFile)
        XCTAssertTrue(c.drawn)
        XCTAssertEqual(c.sub, "PDF · 1.5 MB")
        XCTAssertEqual(c.size, 1_572_864)
        XCTAssertEqual(c.fileName, "report.pdf")
        XCTAssertEqual(c.download, "/api/open/file?u=abc&download=1")
        XCTAssertEqual(c.thumb, "/api/open/thumb?u=abc&v=3")
        XCTAssertEqual(c.peek, "/api/open/peek?u=abc&v=3")
    }

    func testACardThatIsNoFileHasNoneOfIt() {
        // A quick card, a folder, a document: no file fields; a document keeps its picture.
        let page = OpenCard(json(#"{ "kind": "write", "how": "viewer", "icon": "pencil-simple-line", "title": "Plan", "sub": "Write", "thumb": "/api/open/doc/asset?u=x&a=first:640" }"#))
        XCTAssertFalse(page.isFile)
        XCTAssertEqual(page.thumb, "/api/open/doc/asset?u=x&a=first:640")
        XCTAssertNil(page.download)
        let folder = OpenCard(json(#"{ "kind": "briefcase", "how": "viewer", "icon": "folder", "title": "Plans", "sub": "Briefcase" }"#))
        XCTAssertFalse(folder.isFile)
        // Addresses that are not this Beetle's own paths are never asked for.
        let odd = OpenCard(json(#"{ "kind": "briefcase", "how": "viewer", "title": "x", "file": { "kind": "image" }, "download": "https://elsewhere.example/x", "peek": "//elsewhere.example/p", "thumb": "https://elsewhere.example/t.png" }"#))
        XCTAssertNil(odd.download)
        XCTAssertNil(odd.peek)
        XCTAssertNil(odd.thumb)
    }

    func testHowATextFileBegins() {
        let text = OpenPeek(json(#"{ "kind": "text", "lines": ["Plain notes.", "Second line."], "cut": true }"#))
        XCTAssertEqual(text?.lines, ["Plain notes.", "Second line."])
        XCTAssertEqual(text?.cut, true)
        XCTAssertEqual(text?.rows.isEmpty, true)
        let table = OpenPeek(json(#"{ "kind": "table", "lines": ["Item,Qty"], "rows": [["Item", "Qty"], ["Pens", "12"]], "cut": false }"#))
        XCTAssertEqual(table?.rows, [["Item", "Qty"], ["Pens", "12"]])
        XCTAssertNil(OpenPeek(json(#"{ "kind": "text", "lines": [] }"#)))
        XCTAssertNil(OpenPeek(json(#"{ "error": { "code": "no_preview" } }"#)))
    }

    // ---------- a PDF card's first page ----------

    private func pdfCard(size: String = "6295", more: String = "") -> OpenCard {
        OpenCard(json("""
        { "kind": "briefcase", "how": "viewer", "icon": "file-pdf", "title": "report.pdf", "sub": "PDF · 6 KB", "size": \(size),
          "web": "https://briefcase.teamofsilicons.com/c:dev/Plans/report.pdf", "entry": { "id": "e1", "updated": "2026-12-10T10:00:00.000Z" },
          "file": { "name": "report.pdf", "mime": "application/pdf", "size": \(size), "src": "/api/open/file?u=abc", "kind": "pdf", "word": "PDF" },
          "download": "/api/open/file?u=abc&download=1"\(more) }
        """))
    }

    func testOnlyASmallKnownPdfGetsItsFirstPage() {
        XCTAssertTrue(OpenPdfPages.wanted(pdfCard()))
        XCTAssertEqual(OpenPdfPages.address(pdfCard()), "/api/open/file?u=abc")
        XCTAssertTrue(OpenPdfPages.wanted(pdfCard(size: "12000000")))
        XCTAssertFalse(OpenPdfPages.wanted(pdfCard(size: "12000001")), "never a whole large file for a card")
        XCTAssertFalse(OpenPdfPages.wanted(pdfCard(size: "null")), "its size is not known")
        XCTAssertFalse(OpenPdfPages.wanted(pdfCard(size: "0")))
        XCTAssertFalse(OpenPdfPages.wanted(pdfCard(more: #", "needs": "briefcase_sign_in""#)), "it needs a sign-in")
        XCTAssertFalse(OpenPdfPages.wanted(pdfCard(more: #", "missing": true"#)), "it is not there")
        XCTAssertNil(OpenPdfPages.key(pdfCard(more: #", "missing": true"#)))
        // Not a PDF; and an address that is not this Beetle's own is never fetched.
        XCTAssertFalse(OpenPdfPages.wanted(OpenCard(json(#"{ "kind": "briefcase", "how": "viewer", "title": "a.png", "size": 10, "file": { "kind": "image", "src": "/api/open/file?u=x" } }"#))))
        XCTAssertFalse(OpenPdfPages.wanted(OpenCard(json(#"{ "kind": "briefcase", "how": "viewer", "title": "a.pdf", "size": 10, "file": { "kind": "pdf", "src": "https://elsewhere.example/a.pdf" }, "download": "https://elsewhere.example/a.pdf" }"#))))
    }

    func testAPdfsPictureIsKeptByItsLinkSizeAndChange() {
        let a = OpenPdfPages.key(pdfCard())
        XCTAssertNotNil(a)
        XCTAssertEqual(a, OpenPdfPages.key(pdfCard()))
        XCTAssertNotEqual(a, OpenPdfPages.key(pdfCard(size: "6296")), "another size: another picture")
        var changed = pdfCard()
        changed.updated = "2026-12-11T10:00:00.000Z"
        XCTAssertNotEqual(a, OpenPdfPages.key(changed), "changed since: another picture")
        var other = pdfCard()
        other.web = "https://briefcase.teamofsilicons.com/c:dev/Plans/other.pdf"
        XCTAssertNotEqual(a, OpenPdfPages.key(other))
    }

    func testAPdfsFirstPageIsDrawnSmall() throws {
        // A tall page and a wide one, each with a mark at the top.
        func pdf(_ size: CGSize) -> Data {
            UIGraphicsPDFRenderer(bounds: CGRect(origin: .zero, size: size)).pdfData { c in
                c.beginPage()
                UIColor.red.setFill()
                c.fill(CGRect(x: 0, y: 0, width: size.width, height: size.height / 4))
                c.beginPage()
            }
        }
        let tall = try XCTUnwrap(OpenPdfPages.draw(pdf(CGSize(width: 612, height: 792))).flatMap(UIImage.init(data:)))
        XCTAssertEqual(tall.size.width * tall.scale, 220)
        XCTAssertEqual(tall.size.height * tall.scale, 285, accuracy: 1)
        // The top of the page is at the top of the picture.
        let px = try XCTUnwrap(tall.cgImage?.cropping(to: CGRect(x: 100, y: 20, width: 1, height: 1))?.dataProvider?.data as Data?)
        XCTAssertGreaterThan(px[0], 200, "red at the top")
        XCTAssertLessThan(px[1], 80)
        let low = try XCTUnwrap(tall.cgImage?.cropping(to: CGRect(x: 100, y: 200, width: 1, height: 1))?.dataProvider?.data as Data?)
        XCTAssertGreaterThan(low[1], 200, "white below it")
        // A very long page: only its top, no taller than twice the width.
        let long = try XCTUnwrap(OpenPdfPages.draw(pdf(CGSize(width: 200, height: 4000))).flatMap(UIImage.init(data:)))
        XCTAssertEqual(long.size.height * long.scale, 440)
        // Not a PDF at all.
        XCTAssertNil(OpenPdfPages.draw(Data("<html>Not found</html>".utf8)))
        XCTAssertNil(OpenPdfPages.draw(Data()))
    }

    // ---------- pause, start, restart ----------

    func testWhatASiliconsStateIsTheMomentItIsAsked() {
        XCTAssertEqual(InfoWords.expected("pause"), "paused")
        XCTAssertEqual(InfoWords.expected("resume"), "starting")
        XCTAssertEqual(InfoWords.expected("restart"), "starting")
        XCTAssertEqual(SiliconWords.state("starting"), "Starting")
        XCTAssertEqual(SiliconWords.state("paused"), "Paused")
    }

    // ---------- a silicon that can't think ----------

    private func blocked(_ text: String) -> Blocked { Blocked(json(text)) }
    private func entry(_ id: String, _ role: String, _ text: String = "", error: String = "null") -> Entry {
        Entry(json(#"{ "id": "\#(id)", "role": "\#(role)", "text": "\#(text)", "at": "2026-12-12T12:00:00.000Z", "error": \#(error) }"#))
    }

    func testWhatBeetleSaysOfASiliconThatCantThink() {
        let h = History(json("""
        { "entries": [], "live": null,
          "blocked": { "reason": "limit", "providers": ["Claude"], "resets": "2026-12-12T18:40:00.000Z", "canFix": true } }
        """))
        XCTAssertEqual(h.blocked?.reason, "limit")
        XCTAssertEqual(h.blocked?.providers, ["Claude"])
        XCTAssertEqual(h.blocked?.resets, "2026-12-12T18:40:00.000Z")
        XCTAssertEqual(h.blocked?.canFix, true)
        XCTAssertNil(h.blocked?.custodian)
        XCTAssertNil(History(json(#"{ "entries": [], "blocked": null }"#)).blocked)
        XCTAssertNil(History(json(#"{ "entries": [] }"#)).blocked)
        let guest = blocked(#"{ "reason": "signed_out", "providers": ["Claude", "ChatGPT"], "canFix": false, "custodian": "Dev Carbon" }"#)
        XCTAssertEqual(guest.custodian, "Dev Carbon")
        XCTAssertFalse(guest.canFix)
    }

    func testTheLineShowsOnlyWhileSomethingIsUnanswered() {
        let b = blocked(#"{ "reason": "signed_out", "providers": ["Claude"], "canFix": true }"#)
        let answered = [entry("1", "user", "Hello"), entry("2", "silicon", "Hi")]
        let asked = answered + [entry("3", "user", "Are you there?")]
        // All answered: nothing on opening the chat. Something of the carbon's unanswered: the line.
        XCTAssertNil(ChatStuck.over(answered, sending: false, blocked: b, live: false))
        XCTAssertEqual(ChatStuck.over(asked, sending: false, blocked: b, live: false), [])
        // The silicon can think: nothing, whatever is unanswered.
        XCTAssertNil(ChatStuck.over(asked, sending: false, blocked: nil, live: false))
        // A turn is live: the working indicator shows instead.
        XCTAssertNil(ChatStuck.over(asked, sending: false, blocked: b, live: true))
        // The newest message is still on its way: not yet.
        XCTAssertNil(ChatStuck.over(asked, sending: true, blocked: b, live: false))
        // Turns that failed since (no words) don't answer it: the line is back, and stands in for them.
        let failed = asked + [entry("4", "silicon", error: #""Claude is signed out""#), entry("5", "silicon", error: "true"), entry("6", "silicon")]
        XCTAssertEqual(ChatStuck.over(failed, sending: false, blocked: b, live: false), ["4", "5"])
        // A failed turn after an answered chat is not the carbon's to wait on.
        XCTAssertNil(ChatStuck.over(answered + [entry("7", "silicon", error: #""boom""#)], sending: false, blocked: b, live: false))
        // A new session's line, or nothing at all: nothing to say.
        XCTAssertNil(ChatStuck.over(asked + [entry("8", "divider", "New session")], sending: false, blocked: b, live: false))
        XCTAssertNil(ChatStuck.over([], sending: false, blocked: b, live: false))
    }

    func testWhetherATurnFailed() {
        XCTAssertFalse(entry("1", "silicon").failed)
        XCTAssertFalse(entry("1", "silicon", error: "false").failed)
        XCTAssertFalse(entry("1", "silicon", error: #""""#).failed)
        XCTAssertTrue(entry("1", "silicon", error: "true").failed)
        XCTAssertTrue(entry("1", "silicon", error: #""Signed out""#).failed)
        XCTAssertTrue(entry("1", "silicon", error: #"{ "code": "x" }"#).failed)
    }

    func testTheWordsOfASiliconThatCantThink() {
        let out = blocked(#"{ "reason": "signed_out", "providers": ["Claude"], "canFix": true }"#)
        XCTAssertEqual(ChatStuck.words(out), "Can’t answer: Claude is signed out.")
        XCTAssertEqual(ChatStuck.button(out), "Sign in")
        let guest = blocked(#"{ "reason": "signed_out", "providers": ["Claude"], "canFix": false, "custodian": "Dev Carbon" }"#)
        XCTAssertEqual(ChatStuck.words(guest), "Can’t answer: Claude is signed out. Ask Dev Carbon to sign it in again.")
        XCTAssertNil(ChatStuck.button(guest))
        let two = blocked(#"{ "reason": "signed_out", "providers": ["Claude", "ChatGPT"], "canFix": true }"#)
        XCTAssertEqual(ChatStuck.words(two), "Can’t answer: Claude and ChatGPT are signed out.")
        let three = blocked(#"{ "reason": "limit", "providers": ["Claude", "ChatGPT", "Antigravity"], "canFix": false }"#)
        XCTAssertEqual(ChatStuck.words(three), "Can’t answer: Claude, ChatGPT and Antigravity have reached their limits.")
        XCTAssertNil(ChatStuck.button(three))
        XCTAssertEqual(ChatStuck.words(blocked(#"{ "reason": "signed_out", "providers": [], "canFix": false }"#)), "Can’t answer: its provider is signed out.")

        // A limit: when it is back, by the clock today, with the day otherwise. Midday, so the day
        // is the same in whatever zone the tests run.
        let resets = "2026-12-12T12:40:00.000Z"
        let limit = blocked(#"{ "reason": "limit", "providers": ["Claude"], "resets": "\#(resets)", "canFix": true }"#)
        let today = When.parse("2026-12-12T12:00:00.000Z")!
        XCTAssertEqual(ChatStuck.words(limit, now: today), "Can’t answer: Claude has reached its limit. Back at \(When.clock(resets)).")
        XCTAssertEqual(ChatStuck.button(limit), "Add an account")
        let later = ChatStuck.words(limit, now: When.parse("2026-12-10T12:00:00.000Z")!)
        XCTAssertTrue(later.hasPrefix("Can’t answer: Claude has reached its limit. Back on "), later)
        XCTAssertTrue(later.hasSuffix(" at \(When.clock(resets))."), later)
        XCTAssertTrue(later.contains("12"), later)
        // When it is back is not known: no "Back…".
        XCTAssertEqual(ChatStuck.words(blocked(#"{ "reason": "limit", "providers": ["Claude"], "canFix": false }"#)), "Can’t answer: Claude has reached its limit.")
    }
}
