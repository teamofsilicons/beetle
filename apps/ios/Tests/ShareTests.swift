import XCTest
import UIKit
import UniformTypeIdentifiers
@testable import Beetle

/// Taking in what another app shares: the box the share extension leaves things in, reading the
/// share sheet's item providers, and where a share goes once the app has it.
final class ShareTests: XCTestCase {
    private var root: URL!
    private var kept: URL!

    override func setUp() {
        super.setUp()
        root = FileManager.default.temporaryDirectory.appendingPathComponent("share-tests-\(UUID().uuidString)", isDirectory: true)
        kept = root.appendingPathComponent("kept", isDirectory: true)
        try? FileManager.default.createDirectory(at: kept, withIntermediateDirectories: true)
        SharedBox.under = root
    }

    override func tearDown() {
        SharedBox.under = nil
        try? FileManager.default.removeItem(at: root)
        super.tearDown()
    }

    /// Moves a file into the test's own "app storage".
    private func keep(_ from: URL, _ name: String) -> URL? {
        let dir = kept.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let to = dir.appendingPathComponent(name)
        return (try? FileManager.default.moveItem(at: from, to: to)) != nil ? to : nil
    }

    /// A share as the extension leaves it: its files in a folder of its own, the manifest last.
    @discardableResult
    private func share(text: String? = nil, files: [(String, String)] = [], key: String? = nil, at: Date = Date()) -> URL {
        let folder = SharedBox.open(now: at)
        var list: [SharedItems.File] = []
        for (i, f) in files.enumerated() {
            let stored = "f-\(i)." + (f.0 as NSString).pathExtension
            try? Data(f.1.utf8).write(to: folder.appendingPathComponent(stored))
            list.append(.init(stored: stored, name: f.0, mime: "application/octet-stream"))
        }
        SharedBox.save(SharedItems(text: text, files: list, key: key), in: folder)
        return folder
    }

    private func boxIsEmpty() -> Bool {
        ((try? FileManager.default.contentsOfDirectory(atPath: SharedBox.dir.path)) ?? []).isEmpty
    }

    // ---------- the box ----------

    func testSignOutClearsFilesWaitingForThePicker() {
        let folder = share(text: "private", files: [("a.txt", "private")])
        SharedBox.clear()
        XCTAssertEqual(SharedBox.waiting, 0)
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
    }

    func testSuggestedRecipientsCountOnlyRecentSendsAndIncludePeopleAndSilicons() {
        func chat(_ key: String, _ kind: String, request: Bool = false) -> RailItem {
            RailItem(.of(["key": key, "title": key, "kind": kind, "request": request]))
        }
        let chats = [chat("s:scout", "silicon"), chat("c:a", "carbon"), chat("c:b", "carbon"),
                     chat("c:c", "carbon"), chat("c:x", "carbon", request: true), chat("c:g", "group")]
        let recent = ["c:b", "c:g", "c:c", "c:g", "c:x", "c:x", "c:x", "c:a"]
        let ranked = ShareSuggestions.ranked(chats, recent: recent)
        XCTAssertEqual(ranked.map(\.key), ["c:g", "s:scout", "c:b", "c:c", "c:a"])
        let past = Array(repeating: "c:c", count: 50) + Array(repeating: "c:a", count: 60)
        XCTAssertEqual(ShareSuggestions.ranked(chats, recent: past).first?.key, "c:c")
    }

    func testSharedItemsRoundTrip() {
        let items = SharedItems(text: "hello", files: [.init(stored: "a-0.jpg", name: "photo.jpg", mime: "image/jpeg")], key: "s:scout")
        XCTAssertEqual(SharedItems(items.json), items)
        XCTAssertTrue(SharedItems(text: "  ").isEmpty)
    }

    func testAShareIsTakenWithItsFilesMovedOut() throws {
        share(text: "look", files: [("report.pdf", "PDF"), ("notes.txt", "words")], key: "s:scout")
        XCTAssertEqual(SharedBox.waiting, 1)
        let got = SharedBox.takeAll(keep: keep)
        XCTAssertEqual(got.count, 1)
        XCTAssertEqual(got[0].text, "look")
        XCTAssertEqual(got[0].key, "s:scout")
        XCTAssertEqual(got[0].files.map(\.name), ["report.pdf", "notes.txt"])
        // The files are the app's own now: they are where `keep` put them, and nothing is left behind.
        for f in got[0].files {
            XCTAssertTrue(f.url.path.hasPrefix(kept.path))
            XCTAssertTrue(FileManager.default.fileExists(atPath: f.url.path))
        }
        XCTAssertEqual(try String(contentsOf: got[0].files[0].url, encoding: .utf8), "PDF")
        XCTAssertTrue(boxIsEmpty())
        XCTAssertTrue(SharedBox.takeAll(keep: keep).isEmpty)
    }

    /// The fault the owner met: a second share while the first still waited threw the first away.
    func testSharesWaitSideBySideOldestFirst() {
        share(text: "first", files: [("a.pdf", "A")], at: Date(timeIntervalSince1970: 1_000))
        share(text: "second", files: [("b.zip", "B")], key: "s:scout", at: Date(timeIntervalSince1970: 2_000))
        share(text: "third", at: Date(timeIntervalSince1970: 3_000))
        XCTAssertEqual(SharedBox.waiting, 3)
        let got = SharedBox.takeAll(keep: keep)
        XCTAssertEqual(got.map(\.text), ["first", "second", "third"])
        XCTAssertEqual(got.flatMap(\.files).map(\.name), ["a.pdf", "b.zip"])
        XCTAssertTrue(got.flatMap(\.files).allSatisfy { FileManager.default.fileExists(atPath: $0.url.path) })
        XCTAssertTrue(boxIsEmpty())
    }

    func testAShareStillBeingWrittenIsLeftAlone() {
        // Its files are there but not its manifest: the extension has not finished.
        let half = SharedBox.open()
        try? Data("x".utf8).write(to: half.appendingPathComponent("f-0.bin"))
        share(text: "whole")
        let got = SharedBox.takeAll(keep: keep)
        XCTAssertEqual(got.map(\.text), ["whole"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: half.appendingPathComponent("f-0.bin").path))
        // Finished a moment later, it is taken the next time.
        SharedBox.save(SharedItems(files: [.init(stored: "f-0.bin", name: "late.bin", mime: "application/octet-stream")]), in: half)
        XCTAssertEqual(SharedBox.takeAll(keep: keep).first?.files.first?.name, "late.bin")
        XCTAssertTrue(boxIsEmpty())
    }

    func testAShareLeftByAnOlderBeetleIsTaken() {
        // Before each share had a folder: one manifest and its files, loose in the box.
        try? Data("old".utf8).write(to: SharedBox.dir.appendingPathComponent("abc-0.txt"))
        let old = SharedItems(text: "from before", files: [.init(stored: "abc-0.txt", name: "old.txt", mime: "text/plain")])
        try? old.json.data.write(to: SharedBox.dir.appendingPathComponent("items.json"))
        let got = SharedBox.takeAll(keep: keep)
        XCTAssertEqual(got.first?.text, "from before")
        XCTAssertEqual(got.first?.files.first?.name, "old.txt")
        XCTAssertTrue(boxIsEmpty())
    }

    func testAFileThatIsNotThereOrNotItsOwnIsLeftOut() {
        let outside = root.appendingPathComponent("secret.txt")
        try? Data("no".utf8).write(to: outside)
        let folder = SharedBox.open()
        try? Data("yes".utf8).write(to: folder.appendingPathComponent("ok.txt"))
        SharedBox.save(SharedItems(files: [
            .init(stored: "../../secret.txt", name: "secret.txt", mime: "text/plain"),
            .init(stored: "gone.txt", name: "gone.txt", mime: "text/plain"),
            .init(stored: "items.json", name: "items.json", mime: "application/json"),
            .init(stored: "ok.txt", name: "ok.txt", mime: "text/plain"),
        ]), in: folder)
        let got = SharedBox.takeAll(keep: keep)
        XCTAssertEqual(got.first?.files.map(\.name), ["ok.txt"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: outside.path))
    }

    func testSharesJoin() {
        let a = SharedItems(text: "one", files: [.init(stored: "a", name: "a.pdf", mime: "application/pdf")])
        let b = SharedItems(text: "two", files: [.init(stored: "b", name: "b.pdf", mime: "application/pdf")], key: "s:scout")
        let both = a.adding(b)
        XCTAssertEqual(both.text, "one\ntwo")
        XCTAssertEqual(both.files.map(\.name), ["a.pdf", "b.pdf"])
        XCTAssertEqual(both.key, "s:scout")
        // The same words or the same file twice count once.
        XCTAssertEqual(a.adding(a).text, "one")
        XCTAssertEqual(a.adding(a).files.count, 1)
        XCTAssertNil(SharedItems(files: a.files).adding(SharedItems()).text)
    }

    // ---------- where a share goes ----------

    @MainActor private func sharing(known: Set<String> = ["s:scout", "c:ana"]) -> (Sharing, () -> [(String, SharedItems)], () -> Int) {
        let s = Sharing()
        var delivered: [(String, SharedItems)] = []
        var asked = 0
        s.deliver = { items, key in delivered.append((key, items)) }
        s.ask = { asked += 1 }
        s.known = { known.contains($0) }
        s.keep = { [unowned self] in self.keep($0, $1) }
        return (s, { delivered }, { asked })
    }

    @MainActor func testAShareWithNoChatWaitsForOneToBePicked() {
        let (s, delivered, asked) = sharing()
        share(text: "hi", files: [("a.pdf", "A")])
        XCTAssertTrue(s.arrive())
        XCTAssertEqual(asked(), 1)
        XCTAssertTrue(delivered().isEmpty)
        XCTAssertEqual(s.pending?.files.map(\.name), ["a.pdf"])
        s.send(to: "c:ana")
        XCTAssertEqual(delivered().map(\.0), ["c:ana"])
        XCTAssertEqual(delivered().first?.1.text, "hi")
        XCTAssertNil(s.pending)
        // Nothing waits any more: looking again finds nothing and asks for nothing.
        XCTAssertFalse(s.arrive())
        XCTAssertEqual(asked(), 1)
    }

    /// The owner's "worked once, then would not accept files": a share to a chat picked in the
    /// share sheet goes to that chat's composer by itself, whatever is on screen, every time.
    @MainActor func testAShareToAChatGoesThereEveryTime() {
        let (s, delivered, asked) = sharing()
        for n in 1...3 {
            share(files: [("f\(n).pdf", "x")], key: "s:scout")
            XCTAssertTrue(s.arrive())
            XCTAssertEqual(delivered().count, n)
            XCTAssertEqual(delivered().last?.0, "s:scout")
            XCTAssertEqual(delivered().last?.1.files.map(\.name), ["f\(n).pdf"])
            XCTAssertNil(s.pending)
        }
        XCTAssertEqual(asked(), 0)
    }

    @MainActor func testASecondShareJoinsTheOneThatWaits() {
        let (s, delivered, asked) = sharing()
        share(text: "one", files: [("a.pdf", "A")], at: Date(timeIntervalSince1970: 10))
        s.arrive()
        share(text: "two", files: [("b.zip", "B")], at: Date(timeIntervalSince1970: 20))
        s.opened()
        XCTAssertEqual(asked(), 2)
        XCTAssertEqual(s.pending?.text, "one\ntwo")
        XCTAssertEqual(s.pending?.files.map(\.name), ["a.pdf", "b.zip"])
        s.send(to: "s:scout")
        XCTAssertEqual(delivered().first?.1.files.count, 2)
    }

    @MainActor func testSharesTakenTogetherEachFindTheirChat() {
        let (s, delivered, _) = sharing()
        share(text: "for scout", key: "s:scout", at: Date(timeIntervalSince1970: 10))
        share(text: "for ana", key: "c:ana", at: Date(timeIntervalSince1970: 20))
        s.arrive()
        XCTAssertEqual(delivered().map(\.0), ["s:scout", "c:ana"])
        XCTAssertEqual(delivered().map(\.1.text), ["for scout", "for ana"])
    }

    @MainActor func testAChatThatIsNotThereIsAskedFor() {
        let (s, delivered, asked) = sharing()
        share(text: "hi", key: "c:nobody")
        s.arrive()
        XCTAssertTrue(delivered().isEmpty)
        XCTAssertEqual(asked(), 1)
        XCTAssertNil(s.pending?.key)
    }

    @MainActor func testOpenedWithNothingNewAsksOnlyForWhatWaits() {
        let (s, _, asked) = sharing()
        // The app took the share as it came on screen; the share sheet's link comes a moment later.
        share(text: "hi", key: "s:scout")
        s.arrive()
        s.opened()
        XCTAssertEqual(asked(), 0)
        // With something still waiting for a chat, the link shows "Send to…" again.
        s.hold(SharedItems(text: "a link"), key: nil)
        s.opened()
        XCTAssertEqual(asked(), 2)
    }

    @MainActor func testLeavingSendToLetsItGoWithItsFiles() {
        let (s, _, _) = sharing()
        share(files: [("a.pdf", "A")])
        s.arrive()
        let file = s.pending!.files[0].url
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.path))
        s.drop()
        XCTAssertNil(s.pending)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    // ---------- reading what the share sheet hands over ----------

    func testWhatAThingIs() {
        func kind(_ ids: [String]) -> ShareGather.Kind { ShareGather.kind(of: ids.compactMap { UTType($0) }) }
        XCTAssertEqual(kind(["public.jpeg"]), .file)
        XCTAssertEqual(kind(["public.heic", "public.jpeg"]), .file)
        XCTAssertEqual(kind(["com.apple.quicktime-movie"]), .file)
        XCTAssertEqual(kind(["com.adobe.pdf", "public.file-url"]), .file)
        XCTAssertEqual(kind(["public.zip-archive"]), .file)
        XCTAssertEqual(kind(["org.openxmlformats.wordprocessingml.document"]), .file)
        XCTAssertEqual(kind(["public.vcard"]), .file)
        // A text file from Files is a file; words selected in an app are words.
        XCTAssertEqual(kind(["public.plain-text", "public.file-url"]), .file)
        XCTAssertEqual(kind(["public.plain-text"]), .words)
        XCTAssertEqual(kind(["public.utf8-plain-text"]), .words)
        XCTAssertEqual(ShareGather.kind(of: [.plainText], name: "walk.md"), .file)
        XCTAssertEqual(ShareGather.kind(of: [.commaSeparatedText]), .file)
        XCTAssertEqual(kind(["public.url"]), .link)
        XCTAssertEqual(kind(["public.url", "public.plain-text"]), .link)
        // Rich text with no plain form, and a kind nobody has heard of: taken as files.
        XCTAssertEqual(kind(["public.rtf"]), .file)
        XCTAssertEqual(kind(["public.data"]), .file)
        XCTAssertEqual(kind([]), .nothing)
    }

    func testNamesKeepOrGetTheirEnding() {
        XCTAssertEqual(ShareGather.shown("IMG_0042", ext: "jpeg", type: .jpeg), "IMG_0042.jpeg")
        XCTAssertEqual(ShareGather.shown("report.pdf", ext: "pdf", type: .pdf), "report.pdf")
        XCTAssertEqual(ShareGather.shown("Notes v1.2", ext: "txt", type: .plainText), "Notes v1.2.txt")
        XCTAssertEqual(ShareGather.shown(nil, ext: "mov", type: .quickTimeMovie), "Video.mov")
        XCTAssertEqual(ShareGather.shown("", ext: "", type: nil), "File")
        XCTAssertEqual(ShareGather.shown(".com.apple.Foundation.NSItemProvider.L7dfWs.pdf", ext: "pdf", type: .pdf), "File.pdf")
        XCTAssertEqual(ShareGather.joined(["  a ", "b", "a", ""]), "a\nb")
        XCTAssertNil(ShareGather.joined([" "]))
    }

    /// The real providers another app hands over, read as the extension reads them.
    func testGatheringAMixOfThings() async throws {
        let src = root.appendingPathComponent("src", isDirectory: true)
        try FileManager.default.createDirectory(at: src, withIntermediateDirectories: true)
        let pdf = src.appendingPathComponent("report.pdf")
        try Data("%PDF-1.4 test".utf8).write(to: pdf)
        let zip = src.appendingPathComponent("bundle.zip")
        try Data([0x50, 0x4b, 0x05, 0x06] + [UInt8](repeating: 0, count: 18)).write(to: zip)
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8)).image { c in UIColor.red.setFill(); c.fill(CGRect(x: 0, y: 0, width: 8, height: 8)) }
        let png = NSItemProvider(item: picture.pngData()! as NSData, typeIdentifier: UTType.png.identifier)
        png.suggestedName = "IMG_0001"
        // (As another app's are: each says what its file is called.)
        let one = NSItemProvider(contentsOf: pdf)!
        one.suggestedName = "report.pdf"
        let two = NSItemProvider(contentsOf: zip)!
        two.suggestedName = "bundle"
        let providers: [NSItemProvider] = [
            one,
            two,
            png,
            NSItemProvider(object: picture),
            NSItemProvider(item: URL(string: "https://example.com/page")! as NSURL, typeIdentifier: UTType.url.identifier),
            NSItemProvider(object: "A message from another chat" as NSString),
        ]
        let folder = SharedBox.open()
        let items = await ShareGather.gather(providers, words: ["Page title"], key: "s:scout", into: folder)
        XCTAssertEqual(items.key, "s:scout")
        XCTAssertEqual(items.text, "Page title\nhttps://example.com/page\nA message from another chat")
        XCTAssertEqual(items.files.count, 4)
        XCTAssertEqual(items.files[0].name, "report.pdf")
        XCTAssertEqual(items.files[0].mime, "application/pdf")
        XCTAssertEqual(items.files[1].name, "bundle.zip")
        XCTAssertEqual(items.files[1].mime, "application/zip")
        XCTAssertEqual(items.files[2].name, "IMG_0001.png")
        XCTAssertEqual(items.files[2].mime, "image/png")
        XCTAssertTrue(items.files[3].mime.hasPrefix("image/"))
        // Every file is a copy of its own in the share's folder: the other app can take its away.
        try FileManager.default.removeItem(at: src)
        for f in items.files {
            let at = folder.appendingPathComponent(f.stored)
            XCTAssertTrue(FileManager.default.fileExists(atPath: at.path), f.name)
            XCTAssertGreaterThan((try? Data(contentsOf: at).count) ?? 0, 0, f.name)
        }
        // And the whole of it comes out of the box as one share.
        XCTAssertTrue(SharedBox.save(items, in: folder))
        let got = SharedBox.takeAll(keep: keep)
        XCTAssertEqual(got.first?.files.map(\.name), items.files.map(\.name))
    }

    func testGatheringManyFilesAndAFolder() async throws {
        let src = root.appendingPathComponent("src2", isDirectory: true)
        try FileManager.default.createDirectory(at: src, withIntermediateDirectories: true)
        var providers: [NSItemProvider] = []
        for i in 0..<31 {
            let f = src.appendingPathComponent("photo-\(i).jpg")
            try Data("jpeg \(i)".utf8).write(to: f)
            providers.append(NSItemProvider(contentsOf: f)!)
        }
        let folder = SharedBox.open()
        let items = await ShareGather.gather(providers, words: [], key: nil, into: folder)
        // More than ten at once (the old rule hid Beetle for these, and the old reader stopped at ten).
        XCTAssertEqual(items.files.count, 31)
        XCTAssertEqual(Set(items.files.map(\.stored)).count, 31)
        XCTAssertNil(items.text)

        // A folder comes as its zip.
        let dir = src.appendingPathComponent("Trip", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        try Data("a".utf8).write(to: dir.appendingPathComponent("a.txt"))
        let made = ShareGather.copy(dir, name: "Trip", type: nil, index: 0, into: folder)
        XCTAssertEqual(made?.name, "Trip.zip")
        XCTAssertEqual(made?.mime, "application/zip")
    }
}
