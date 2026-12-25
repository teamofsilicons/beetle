import PencilKit
import XCTest
@testable import Beetle

/// Pins, shared files, search, mentions, contacts, requests, stickers, access to the other apps, and
/// what an edit or reaction must not do.
final class FindsTests: XCTestCase {
    private func json(_ text: String) -> JSON { JSON.parse(text)! }

    // ---------- pins, pages, search ----------

    func testPinsStayNewestFirstWithoutSayingWho() {
        let a = Entry(json(#"{ "id": "a", "code": "a", "role": "user", "text": "one", "at": "2026-12-01T00:00:00Z", "pinned": { "by": null, "at": "2026-12-20T00:00:00Z" } }"#))
        let b = Entry(json(#"{ "id": "b", "code": "b", "role": "user", "text": "two", "at": "2026-12-02T00:00:00Z", "pinned": { "by": null, "at": "2026-12-21T00:00:00Z" } }"#))
        XCTAssertNil(a.pinned?.by)
        XCTAssertEqual(Pins.took(b, [a]).map(\.id), ["b", "a"])
        var off = b
        off.pinned = nil
        XCTAssertEqual(Pins.took(off, [b, a]).map(\.id), ["a"])
        XCTAssertEqual(Pins.took(off, [a]).map(\.id), ["a"])
    }

    func testAPageIsPutUnderTheLastOnceAndEnds() {
        let one = EntryPage(json(#"{ "items": [{ "id": "a" }, { "id": "b" }], "older": "x" }"#))
        let two = one.adding(EntryPage(json(#"{ "items": [{ "id": "b" }, { "id": "c" }], "older": "y" }"#)))
        XCTAssertEqual(two.items.map(\.id), ["a", "b", "c"])
        XCTAssertEqual(two.older, "y")
        XCTAssertNil(two.adding(EntryPage(json(#"{ "items": [], "older": "y" }"#))).older, "the same place again is the end")
    }

    func testWhereTheyAreAskedFor() {
        XCTAssertEqual(FindPaths.pin("/api/chats/g1", "m 1"), "/api/chats/g1/chat/messages/m%201/pin")
        XCTAssertEqual(FindPaths.shared("/api/chats/g1", .audio), "/api/chats/g1/chat/shared?kind=audio")
        XCTAssertTrue(FindPaths.everywhere("a&b").hasSuffix("?q=a%26b"))
    }

    func testAFoundMessageKnowsWhoseChatItIs() {
        let f = FoundMessage(json(#"{ "chat": { "key": "c:g9", "cid": "g9", "id": "c:bo", "title": "Bo", "kind": "carbon", "uuid": "u-1" }, "entry": { "id": "m", "text": "hi" } }"#))
        XCTAssertEqual(f.key, "c:g9")
        XCTAssertEqual(f.who.id, "c:bo")
        XCTAssertEqual(f.who.name, "Bo")
    }

    func testLinksInWordsAreFoundOnceAndNotInCode() {
        let links = SharedThing.links(in: "See https://a.example/x and https://a.example/x\n\n```\nhttps://b.example\n```")
        XCTAssertEqual(links.map(\.absoluteString), ["https://a.example/x"])
    }

    // ---------- mentions and contacts ----------

    func testOnlySavedPeopleAndOnesOwnSiliconsGoByAName() {
        let list = Mentions.named(json("""
        { "items": [ { "id": "c:ana", "name": "Ana", "saved": true }, { "id": "c:bo", "name": "Bo B." }, { "id": "si:scout", "name": "Scout", "mine": true }, { "name": "nobody" } ] }
        """))
        XCTAssertEqual(list.map(\.label), ["Ana", "c:bo", "Scout"])
    }

    func testAContactIsFoundByAccountOrId() {
        let list = [Who(id: "c:ana", name: "Ana", uuid: "u-1")]
        XCTAssertNotNil(Contacts.saved(Who(id: "c:renamed", uuid: "u-1"), in: list))
        XCTAssertNotNil(Contacts.saved(Who(id: "c:ana"), in: list))
        XCTAssertNil(Contacts.saved(Who(id: "c:bo", uuid: "u-2"), in: list))
        XCTAssertNil(Contacts.saved(Who(), in: [Who()]), "someone without an id is nobody")
    }

    // ---------- requests ----------

    private let request = #"{ "kind": "request", "id": "g7", "cid": "g7", "title": "courier", "with": { "id": "c:courier", "name": "courier" }, "at": "2026-12-20T00:00:00Z", "unread": 2, "preview": "hello", "previewAt": "2026-12-20T00:00:00Z", "previewSource": "request" }"#

    func testARequestIsAChatThatWaits() {
        let item = Invitation(json(request)).item
        XCTAssertEqual(item?.key, "c:g7")
        XCTAssertEqual(item?.request, true)
        XCTAssertEqual(item?.unread, 2)
        XCTAssertEqual(item?.last?.text, "hello")
        XCTAssertTrue(ChatAsked.shows(item))
        XCTAssertFalse(ChatAsked.shows(ChatAsked.sent(item)), "writing back keeps the chat")
    }

    func testAnOlderRequestHasNoChatToOpen() {
        XCTAssertNil(Invitation(json(#"{ "kind": "request", "id": "9a", "title": "Bo", "with": { "id": "c:bo" } }"#)).item)
        XCTAssertNil(Invitation(json(#"{ "kind": "group", "id": "9a", "cid": "g1", "title": "Team", "with": { "id": "c:bo" } }"#)).item)
    }

    // ---------- stickers ----------

    func testAStickerGoesByItsIdAndHasNothingToUpload() {
        let o = Outgoing(text: "", attachments: [Sticker(json(#"{ "id": "st1", "emoji": "🎉", "url": "https://x.example/s.webp" }"#)).attachment])
        XCTAssertEqual(o.body["attachments"].array.first?["sticker"].s("id"), "st1")
        XCTAssertNil(o.body["attachments"].array.first?["ref"].string)
        // Kept for later and read back, it is still a sticker.
        XCTAssertEqual(Outgoing(o.json).attachments.first?.sticker?.id, "st1")
        let came = Entry(json(#"{ "id": "m", "role": "user", "text": "", "attachments": [{ "kind": "gif", "url": "https://x.example/s.webp", "name": "Sticker 🎉", "sticker": { "id": "st1", "pack": "p", "emoji": "🎉" } }] }"#))
        XCTAssertEqual(came.label, "Sticker 🎉")
    }

    func testEmptyPacksAndBrokenStickersAreLeftOut() {
        let p = StickerPack(json(#"{ "id": "p", "stickers": [{ "id": "a", "url": "https://x.example/a.webp" }, { "id": "b" }] }"#))
        XCTAssertEqual(p.stickers.map(\.id), ["a"])
        XCTAssertEqual(p.name, "Stickers")
    }

    func testAnEditIsKnownFromANewMessage() {
        XCTAssertTrue(Entry(json(#"{ "id": "m", "role": "silicon", "text": "old words", "changed": true }"#)).changed)
        XCTAssertFalse(Entry(json(#"{ "id": "m", "role": "silicon", "text": "new words" }"#)).changed)
    }

    // ---------- the carbon's other apps ----------

    func testAccessToTheOtherApps() {
        let a = AppsAccess(json("""
        { "apps": { "briefcase": { "state": "denied", "name": "Silicon Briefcase" }, "write": { "state": "not_asked" }, "calc": { "state": "allowed" }, "present": { "state": "unavailable" }, "odd": { "state": "sideways" } } }
        """))
        XCTAssertEqual(a.state("briefcase"), .denied)
        XCTAssertEqual(a.state("write"), .notAsked)
        XCTAssertEqual(a.state("present"), .unavailable)
        XCTAssertEqual(a.state("dm"), .allowed, "not said: as before")
        XCTAssertEqual(a.askable, ["write"])
        XCTAssertEqual(a.name("briefcase"), "Briefcase")
    }

    func testSigningInAgainIsTheSamePerson() {
        XCTAssertEqual(Owner(base: "https://x.example", accountId: "c:ana"), Owner(base: "https://x.example", accountId: "c:ana"))
        XCTAssertNotEqual(Owner(base: "https://x.example", accountId: "c:ana"), Owner(base: "https://x.example", accountId: "c:bo"))
    }

    // ---------- windows, Focus, drawing ----------

    func testTheChatBesideTheOneOpen() {
        XCTAssertEqual(Nav.beside(.chat("b"), in: ["a", "b", "c"], by: 1), "c")
        XCTAssertEqual(Nav.beside(.chat("c"), in: ["a", "b", "c"], by: 1), "a")
        XCTAssertEqual(Nav.beside(.chat("a"), in: ["a", "b", "c"], by: -1), "c")
        XCTAssertEqual(Nav.beside(nil, in: ["a", "b"], by: 1), "a")
        XCTAssertNil(Nav.beside(nil, in: [], by: 1))
    }

    func testAFocusLetsOnlyItsChatsThrough() {
        XCTAssertTrue(BeetleFocusFilter.predicate(["s:scout"]).evaluate(with: "s:scout"))
        XCTAssertFalse(BeetleFocusFilter.predicate(["s:scout"]).evaluate(with: "c:g1"))
        XCTAssertTrue(BeetleFocusFilter.predicate([]).evaluate(with: "c:g1"), "none picked: all of them")
    }

    func testADrawingBecomesAPicture() {
        XCTAssertNil(SketchPaper.png(PKDrawing()))
        let points = (0..<8).map { PKStrokePoint(location: CGPoint(x: 20 + $0 * 12, y: 40), timeOffset: Double($0) * 0.02, size: CGSize(width: 6, height: 6), opacity: 1, force: 1, azimuth: 0, altitude: .pi / 2) }
        let line = PKStroke(ink: PKInk(.pen, color: .black), path: PKStrokePath(controlPoints: points, creationDate: Date()))
        XCTAssertNotNil(SketchPaper.png(PKDrawing(strokes: [line])).flatMap(UIImage.init(data:)))
    }

    func testAPickedPhotoIsMadeSmall() {
        let f = UIGraphicsImageRendererFormat()
        f.scale = 1
        let big = UIGraphicsImageRenderer(size: CGSize(width: 2600, height: 1300), format: f).image { $0.fill(CGRect(x: 0, y: 0, width: 2600, height: 1300)) }
        XCTAssertEqual(PhotoAsk.small(big).flatMap(UIImage.init(data:))?.size, CGSize(width: 1280, height: 640))
        XCTAssertLessThanOrEqual(PhotoAsk.fit([big, big, big], most: 30_000).reduce(0) { $0 + $1.count }, 30_000, "several go in one request")
    }
}
