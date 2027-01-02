import XCTest
#if os(iOS)
@testable import Beetle
#endif

final class ChatArchiveTests: XCTestCase {
    private let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private let owner = Owner(base: "0", accountId: "1")
    private let chat = "c:1"
    override func tearDown() { try? FileManager.default.removeItem(at: root) }

    private func book(_ other: Owner? = nil) -> ChatArchive {
        ChatArchive(root: { [root] in root }, current: { [owner] in other ?? owner })
    }
    private func item(_ i: Int) -> Entry {
        var e = Entry()
        e.id = "\(i)"
        e.at = "2026-01-01T00:00:00.000Z"
        e.text = "test \(i)"
        return e
    }

    func testCutsAndRestart() async {
        var a = book()
        await a.page(chat,[item(9),item(10)],older: "9",owner: owner)
        await a.put(chat,[item(2)])
        let gap = await a.cached(chat,before: "9",owner: owner)
        XCTAssertNil(gap)
        await a.page(chat,[item(7),item(8)],before: "9",older: "7",owner: owner,checked: "10")
        a = book()
        let next = await a.frontier(chat,checked: "10")
        XCTAssertEqual(next,"7")
        let stale = await a.frontier(chat,checked: "11")
        XCTAssertNil(stale)
        await a.page(chat,[item(6)],before: next,older: nil,owner: owner)
        let local = await a.cached(chat,before: "9",owner: owner)
        XCTAssertEqual(local?.entries.map(\.id), ["7","8"])
        XCTAssertEqual(local?.older,"7")
        await a.page(chat,[item(8),item(10)],older: "8",owner: owner)
        let read = await a.newest(chat,4)
        XCTAssertEqual(read.map(\.id),["6","7","8","10"])
        let bridge = await a.cached(chat,before: "8",owner: owner)
        XCTAssertEqual(bridge?.entries.map(\.id),["7"])
        await a.page(chat,[item(14)],older: "14",owner: owner)
        let missing = await a.cached(chat,before: "14",owner: owner)
        XCTAssertNil(missing)
        await a.page(chat,[item(12),item(13)],before: "14",older: "12",owner: owner)
        let detached = await a.before(chat,"12",2)
        XCTAssertEqual(detached.map(\.id),["8","10"])
        let opening = await a.opening(chat,owner: owner)
        XCTAssertEqual(opening.0.entries.map(\.id),["14"])
    }

    func testAllPagesBackToOneMessage() async {
        let a = book()
        await a.page(chat,[item(9),item(10)],older: "9",owner: owner)
        await a.page(chat,[item(7),item(8)],before: "9",older: "7",owner: owner)
        await a.page(chat,[item(5),item(6)],before: "7",older: "5",owner: owner)
        await a.put(chat,[item(2)])
        let far = await a.cached(chat,before: "9",owner: owner,to: "6")
        XCTAssertEqual(far?.entries.map(\.id),["5","6","7","8"])
        XCTAssertEqual(far?.older,"5")
        let edge = await a.cached(chat,before: "9",owner: owner,to: "7")
        XCTAssertEqual(edge?.entries.map(\.id),["7","8"])
        for id in ["2","10","nothing"] { let none = await a.cached(chat,before: "9",owner: owner,to: id); XCTAssertNil(none,id) }
        await a.page(chat,[item(3),item(4)],before: "5",older: nil,owner: owner)
        let start = await a.cached(chat,before: "9",owner: owner,to: "3")
        XCTAssertEqual(start?.entries.count,6)
        XCTAssertNil(start?.older)
    }

    func testPageOvertakenByDelete() async {
        let a = book()
        await a.page(chat,[item(1),item(2),item(3)],older: nil,owner: owner)
        let revision = await a.revision(chat)
        await a.heard(chat,owner: owner,gone: ["2"])
        let accepted = await a.page(chat,[item(1),item(2),item(3)],older: nil,owner: owner,revision: revision)
        XCTAssertFalse(accepted)
        let result = await a.around(chat,"2",3)
        XCTAssertTrue(result.isEmpty)
        await a.forget(chat)
        let gone = await a.changes(after: 0,limit: 10)
        XCTAssertEqual(gone.count,3)
        XCTAssertTrue(gone.allSatisfy { $0.text == nil })
    }

    func testFeedAdvancesOnlyCheckedPages() async {
        let a = book()
        await a.advance(chat,from: "1",to: "2",owner: owner)
        let unread = await a.frontier(chat,checked: "2")
        XCTAssertNil(unread)
        await a.page(chat,[item(1)],older: "before",owner: owner,checked: "1")
        await a.advance(chat,from: "1",to: "2",owner: owner)
        let next = await a.frontier(chat,checked: "2")
        XCTAssertEqual(next,"before")
        // After a break, the list knows about 3 but we never read it.
        await a.advance(chat,from: "3",to: "4",owner: owner)
        let missed = await a.frontier(chat,checked: "4")
        XCTAssertNil(missed)
    }

    func testFeedDeleteWaitsForMessage() async {
        let a = book(), key = chat, who = owner
        let message: JSON = .of(["type":"message","entry":item(1).chatJSON])
        ChatWrites.send {
            try? await Task.sleep(for: .milliseconds(30))
            await a.event(key,message,owner: who)
        }
        ChatWrites.send { await a.event(key,["type":"message.gone","id":"1"],owner: who) }
        await withCheckedContinuation { done in ChatWrites.send { done.resume() } }
        let changes = await a.changes(after: 0,limit: 5)
        XCTAssertEqual(changes.count,1)
        XCTAssertNil(changes.first?.text)
    }

    func testStamps() async {
        let a = book()
        var e = item(1)
        var pending = item(2)
        pending.status = "sending"
        await a.put(chat,[e,pending])
        let first = await a.changes(after: 0,limit: 10)
        XCTAssertEqual(first.count,1)
        let stamp = first.first?.stamp ?? 0
        await a.put(chat,[e])
        let same = await a.changes(after: stamp,limit: 10)
        XCTAssertTrue(same.isEmpty)
        e.text = "2"
        await a.put(chat,[e])
        e.text = "3"
        await a.put(chat,[e])
        let changed = await a.changes(after: stamp,limit: 10)
        XCTAssertEqual(changed.map(\.text),["3"])
        XCTAssertGreaterThan(changed.first?.stamp ?? 0,stamp+1)
        await a.clear()
        let gone = await a.changes(after: changed.first?.stamp ?? 0,limit: 10)
        XCTAssertEqual(gone.count,1)
        XCTAssertNil(gone.first?.text)
    }

    func testTakeoverAndSignOut() async throws {
        let a = book(), other = book(Owner(base: "0",accountId: "2"))
        try MediaDisk.folder(root)
        let file = root.appendingPathComponent(Owner.digest("0|1|" + chat) + ".json")
        try JSON.array([item(1).chatJSON]).data.write(to: file)
        await a.migrate(chat,from: root,owner: owner)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
        let kept = await a.newest(chat,10), separate = await other.newest(chat,10)
        XCTAssertEqual(kept.map(\.id),["1"])
        XCTAssertTrue(separate.isEmpty)
        await other.put(chat,[item(2)])
        let third = book(Owner(base: "0",accountId: "3"))
        await third.put(chat,[item(3)])
        await third.signedOut(Owner(base: "0",accountId: "3"))
        await a.signedOut(owner)
        let empty = await a.newest(chat,10), intact = await other.newest(chat,10)
        XCTAssertTrue(empty.isEmpty)
        XCTAssertEqual(intact.map(\.id),["2"])
        await other.sweep()
        let left = try FileManager.default.contentsOfDirectory(atPath: root.path)
        XCTAssertEqual(left.filter { !$0.hasPrefix(".") }.count,1)
    }

    func testSignOutDuringWrite() async {
        let began = expectation(description: "writer started")
        let lock = NSLock()
        var signedIn = true
        let a = ChatArchive(root: { [root] in root },current: { [owner] in
            lock.withLock {
                guard signedIn else { return nil }
                began.fulfill()
                return owner
            }
        })
        let rows = (0..<1000).map(item)
        let writer = Task { await a.put(chat,rows) }
        await fulfillment(of: [began],timeout: 5)
        lock.withLock { signedIn = false }
        await a.signedOut(owner)
        await writer.value
        await a.heard(chat,owner: owner,entry: item(1001))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent(owner.localKey).path))
    }

    func testSeen() throws {
        try MediaDisk.folder(root)
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        for i in [14,15,16,17] {
            let file = root.appendingPathComponent(String(i))
            try Data([1]).write(to: file)
            try FileManager.default.setAttributes([.modificationDate:now.addingTimeInterval(-Double(i)*86400)],ofItemAtPath: file.path)
            if i == 17 {
                MediaDisk.touch(file,now: now)
                MediaDisk.touch(file,now: now.addingTimeInterval(3600))
                let seen = try FileManager.default.attributesOfItem(atPath: file.path)[.modificationDate] as? Date
                XCTAssertEqual(seen,now)
            }
        }
        XCTAssertEqual(MediaDisk.bytes(root,before: now.addingTimeInterval(-15*86400)),3)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("16").path))
    }

    #if os(iOS)
    func testRefreshRemovesOldTailButKeepsLiveArrival() async {
        let held: Set<String> = ["1","2"]
        let result = await ChatModel.combined([item(1),item(2),item(3)], [item(1)], held: held,
                                              above: true,partial: false,receipts: [:])
        XCTAssertEqual(result.next?.map(\.id), ["1","3"])
        XCTAssertEqual(result.page.map(\.id), ["1","3"])
        let empty = await ChatModel.combined([item(1),item(2)], [], held: held,above: false,partial: false,receipts: [:])
        XCTAssertEqual(empty.next?.count,0)
    }

    func testAutomaticDownloads() {
        for kind in ["file","audio","video"] {
            var a = Attachment()
            a.kind = kind
            XCTAssertFalse(ChatFiles.automatic(a,unmetered: true))
            a.size = 20 * 1024 * 1024
            XCTAssertTrue(ChatFiles.automatic(a,unmetered: true))
            XCTAssertFalse(ChatFiles.automatic(a,unmetered: false))
            a.size = 20 * 1024 * 1024 + 1
            XCTAssertFalse(ChatFiles.automatic(a,unmetered: true))
        }
        for kind in ["image","gif","audio"] {
            var a = Attachment()
            a.kind = kind
            a.voice = kind == "audio"
            XCTAssertTrue(ChatFiles.automatic(a,unmetered: false))
        }
    }
    #endif

    #if os(macOS)
    func testLargeThread() async throws {
        let a = book()
        let rows = (0..<50_000).map(item)
        let start = Date()
        await a.put(chat,rows)
        let write = Date().timeIntervalSince(start)
        var times = [Double]()
        for _ in 0..<21 {
            let t = Date()
            let page = await a.newest(chat,60)
            times.append(Date().timeIntervalSince(t)*1000)
            XCTAssertEqual(page.first?.id,"49940")
        }
        let report = "Write: \(write) s. Read: \(times) ms. Median: \(times.sorted()[10]) ms."
        print(report)
        let dir = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        try? report.write(to: dir.appendingPathComponent("oc-perf.log"),atomically: true,encoding: .utf8)
        XCTAssertLessThan(times.sorted()[10],5)
    }
    #endif
}
