import XCTest
#if os(iOS)
@testable import Beetle     // The iPhone's tests take this file too.
#endif

/// An archive as the tests need it: messages in memory, each change with the next stamp.
final class TestArchive: Archive, @unchecked Sendable {
    private let lock = NSLock()
    private var all: [ArchiveID: (change: ArchiveChange, entry: Entry)] = [:]
    private var order: [ArchiveChange] = []
    private var stamp: Int64 = 0
    private var ears: [AsyncStream<Void>.Continuation] = []
    /// What was asked for after which stamp.
    private(set) var asked: [Int64] = []

    func say(_ chat: String, _ id: String, _ text: String?, _ at: Date? = Date(timeIntervalSince1970: 1_800_000_000), quiet: Bool = false) {
        lock.withLock {
            stamp += 1
            let c = ArchiveChange(id: ArchiveID(chat: chat, id: id), at: at, mine: false, text: text, stamp: stamp)
            var e = Entry(); e.id = id; e.text = text ?? ""; e.at = at.map { When.iso($0) }
            if all[c.id] != nil { order.removeAll { $0.id == c.id } }
            all[c.id] = (c, e)
            order.append(c)
        }
        if !quiet { tell() }
    }
    func tell() { lock.withLock { ears }.forEach { $0.yield() } }
    func forgetAll() { lock.withLock { all = [:]; order = []; stamp = 0 } }

    func changes(after: Int64, limit: Int) async -> [ArchiveChange] {
        lock.withLock {
            asked.append(after)
            var a = 0, b = order.count
            while a < b { let m = (a + b) / 2; if order[m].stamp > after { b = m } else { a = m + 1 } }
            return Array(order[a...].prefix(limit))
        }
    }
    func news() -> AsyncStream<Void> { AsyncStream { c in lock.withLock { ears.append(c) } } }
    func messages(_ ids: [ArchiveID]) async -> [ArchiveID: Entry] {
        lock.withLock { Dictionary(uniqueKeysWithValues: ids.compactMap { id in all[id].flatMap { $0.change.text == nil ? nil : (id, $0.entry) } }) }
    }
    func put(_ chat: String, _ entries: [Entry]) async {}
    func drop(_ chat: String, _ ids: [String]) async {}
    func forget(_ chat: String) async {}
    func newest(_ chat: String, _ limit: Int) async -> [Entry] { [] }
    func before(_ chat: String, _ id: String, _ limit: Int) async -> [Entry] { [] }
    func around(_ chat: String, _ id: String, _ limit: Int) async -> [Entry] { [] }
}

/// Texts that share words are close. Words in `same` mean the same.
final class TestEmbedder: Embedder, @unchecked Sendable {
    let id: String, size = 256
    var same: [String: String] = ["car": "auto", "vehicle": "auto"]
    /// A text with this in it can't be done.
    var bad: String?
    var slow: Duration = .zero
    private let lock = NSLock()
    private var texts: [String] = []
    var did: [String] { lock.withLock { texts } }
    init(_ id: String = "test-1") { self.id = id }

    func vector(_ text: String) -> [Float] {
        var v = [Float](repeating: 0, count: size)
        for w in text.lowercased().split(whereSeparator: { !$0.isLetter && !$0.isNumber }).map(String.init) {
            var g = Seeded((same[w] ?? w).utf8.reduce(UInt64(5381)) { ($0 &* 33) ^ UInt64($1) })
            for i in v.indices { v[i] += Float.random(in: -1...1, using: &g) }
        }
        let long = v.reduce(0) { $0 + $1 * $1 }.squareRoot()
        return long > 0 ? v.map { $0 / long } : v
    }
    func passages(_ t: [String]) async throws -> [[Float]] {
        XCTAssertLessThanOrEqual(t.count, 32)
        if slow > .zero { try await Task.sleep(for: slow) }
        if let bad, t.contains(where: { $0.contains(bad) }) { throw CocoaError(.featureUnsupported) }
        lock.withLock { texts += t }
        return t.map(vector)
    }
    func query(_ text: String) async throws -> [Float] { vector(text) }
}

struct Seeded: RandomNumberGenerator {
    var s: UInt64
    init(_ seed: UInt64) { s = seed }
    mutating func next() -> UInt64 {
        s &+= 0x9E37_79B9_7F4A_7C15
        var z = s
        z = (z ^ (z >> 30)) &* 0xBF58_476D_1CE4_E5B9
        z = (z ^ (z >> 27)) &* 0x94D0_49BB_1331_11EB
        return z ^ (z >> 31)
    }
}

final class SearchTests: XCTestCase {
    private var folder: URL!
    private let t0 = Date(timeIntervalSince1970: 1_800_000_000)

    override func setUp() { folder = FileManager.default.temporaryDirectory.appendingPathComponent("search-\(UUID().uuidString)") }
    override func tearDown() { try? FileManager.default.removeItem(at: folder) }

    private func day(_ n: Double) -> Date { t0.addingTimeInterval(n * 86_400) }
    private func made(_ a: Archive, _ e: Embedder? = nil) -> LocalSearch { LocalSearch(a, e, folder: folder) }

    private func until(_ what: String, _ seconds: Double = 20, file: StaticString = #filePath, line: UInt = #line, _ ok: () async -> Bool) async {
        let end = Date().addingTimeInterval(seconds)
        while Date() < end { if await ok() { return }; try? await Task.sleep(for: .milliseconds(10)) }
        XCTFail("not in time: \(what)", file: file, line: line)
    }
    private func whole(_ s: LocalSearch, _ n: Int, file: StaticString = #filePath, line: UInt = #line) async {
        await until("\(n) messages", file: file, line: line) { let p = await s.progress(); return p.done == n && p.of == n }
    }
    private func ids(_ s: LocalSearch, _ q: String, chat: String? = nil, from: Date? = nil, to: Date? = nil, limit: Int = 100) async -> [String] {
        await s.find(q, chat: chat, from: from, to: to, limit: limit).map(\.id.id)
    }

    // ---------- words ----------

    /// (On an iPhone just started its file can't be read yet; on a full disk it can't be made.)
    func testAFileThatCannotBeOpenedIsTroubleAndNoCrash() {
        let nowhere = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString).appendingPathComponent("search.db")
        for _ in 0..<20 { XCTAssertThrowsError(try SearchDB(nowhere)) }
    }

    func testWordsAreFoundNewestFirstAndTheLastOneAsItIsTyped() async {
        let a = TestArchive()
        a.say("c:1", "old", "The hotel in Lisbon", day(0)); a.say("c:2", "new", "Which hotel?", day(3)); a.say("c:1", "no", "Nothing here", day(4))
        let s = made(a)
        await whole(s, 3)
        var got = await ids(s, "hot"); XCTAssertEqual(got, ["new", "old"])
        got = await ids(s, "hotel lis"); XCTAssertEqual(got, ["old"])
        got = await ids(s, "hot lisbon"); XCTAssertEqual(got, [], "only the last word is still being typed")
        got = await ids(s, "hotel", chat: "c:1"); XCTAssertEqual(got, ["old"])
        got = await ids(s, "hotel", chat: "c:nobody"); XCTAssertEqual(got, [])
        got = await ids(s, "k1"); XCTAssertEqual(got, [], "how a chat is kept is not a word of it")
    }

    func testAccentsAndLanguagesWithoutSpaces() async {
        let a = TestArchive()
        a.say("c:1", "cafe", "Un café à Besançon"); a.say("c:1", "apart", "cafe\u{301} encore"); a.say("c:1", "zh", "我们明天在北京的酒店见面"); a.say("c:1", "ja", "明日は東京タワーに行きます")
        a.say("c:1", "th", "พรุ่งนี้ไปโรงแรมที่กรุงเทพ"); a.say("c:1", "ko", "내일 서울에서 만나요"); a.say("c:1", "mix", "新しいiPhoneの写真")
        let s = made(a)
        await whole(s, 7)
        for (q, want) in [("cafe", ["apart", "cafe"]), ("CAFÉ", ["apart", "cafe"]), ("besancon", ["cafe"]), ("酒店", ["zh"]), ("北京的酒", ["zh"]), ("酒北", []), ("東京", ["ja"]), ("タワー", ["ja"]),
                          ("โรงแรม", ["th"]), ("กรุงเทพ", ["th"]), ("서울", ["ko"]), ("서울 만나", ["ko"]), ("iphone", ["mix"]), ("iPhoneの写", ["mix"])] {
            let got = await ids(s, q).sorted()
            XCTAssertEqual(got, want, q)
        }
    }

    func testWhatIsTypedIsNeverTakenForTheLanguageOfTheSearch() async {
        let a = TestArchive()
        a.say("c:1", "q", "He said \"don't panic\" AND left: 100% (really) NEAR the C++ shop"); a.say("c:1", "o", "panic")
        let s = made(a)
        await whole(s, 2)
        for q in ["\"don't", "don't panic\"", "AND left", "100%", "(really)", "C++ sh", "said \" panic", "left: 100", "don't *", "near the"] { let got = await ids(s, q); XCTAssertEqual(got, ["q"], q) }
        for q in ["\"", "\"\"", "*", "()", "^", "- -", "😀😀", "chat:k1", "said:panic OR", "NOT panic", "NEAR(panic said)", "{chat said}:panic", "a\u{0}b", "panic\" OR \"said"] { let got = await ids(s, q); XCTAssertEqual(got, [], q) }
        let got = await ids(s, "panic*"); XCTAssertEqual(Set(got), ["q", "o"])
    }

    func testWhereTheWordsAre() {
        func at(_ q: String, _ t: String) -> [String] { SearchWords.places(q, in: t).map { String(t[$0]) } }
        XCTAssertEqual(at("art", "start art Artist"), ["art", "Art"])
        XCTAssertEqual(at("art is", "art artist is island"), ["art", "is", "is"])
        XCTAssertEqual(at("cafe", "🎉 Un Café"), ["Café"])
        XCTAssertEqual(at("don't", "I don’t know"), ["don’t"])
        XCTAssertEqual(at("酒店", "北京的酒店"), ["酒店"])
        var e = Entry(); e.role = "silicon"; e.text = String(repeating: "Some words before it. ", count: 20) + "**The hotel** is full"
        let w = FoundWords(e, "hotel")
        func shown(_ q: String, _ said: String) -> [String] { let w = FoundWords(Entry(JSON.of(["id": "1", "text": said])), q); return w.at.map { (w.text as NSString).substring(with: NSRange($0)) } }
        XCTAssertEqual(shown("is the hotel", "The hotel is full"), ["The", "hotel", "is"])
        XCTAssertEqual(shown("when is the dentist", "The dentist can see you on Tuesday"), ["dentist"])
        XCTAssertTrue(w.text.hasPrefix("…") && !w.text.contains("*"))
        XCTAssertEqual(w.at.map { (w.text as NSString).substring(with: NSRange($0)) }, ["hotel"])
        var voice = Entry(), said = Attachment(); said.kind = "audio"; said.voice = true; said.transcript = "call the hotel"; voice.attachments = [said]
        XCTAssertEqual(FoundWords(voice, "hotel").text, "call the hotel")
    }

    // ---------- passages ----------

    func testPassages() {
        for t in ["ok", "👍👍", "https://example.com/a/long/path/to-some-page", "Yes!", "はい"] { XCTAssertEqual(SearchWords.passages(t), [], t) }
        XCTAssertEqual(SearchWords.passages("See **the plan** at https://example.com/x?y=1"), ["See the plan at example.com"])
        XCTAssertEqual(SearchWords.passages("明日東京に行きます").count, 1)
        let para = (0..<90).map { "word\($0)" }.joined(separator: " ")
        let cut = SearchWords.passages([para, para, para].joined(separator: "\n\n"))
        XCTAssertEqual(cut.map { $0.split(whereSeparator: \.isWhitespace).count }, [180, 90])
        for long in [String(repeating: "endless ", count: 1000), String(repeating: "東京", count: 600), String(repeating: "A short one. ", count: 300)] {
            let p = SearchWords.passages(long)
            XCTAssertGreaterThan(p.count, 2)
            XCTAssertTrue(p.allSatisfy { $0.split(separator: " ").count <= 200 && $0.count <= 1700 })
        }
        let code = SearchWords.passages("Run this script:\n```sh\n" + String(repeating: "echo something again\n", count: 200) + "```\nand tell me")
        XCTAssertEqual(code.count, 1)
        XCTAssertTrue(code[0].hasSuffix("and tell me") && code[0].count < 400)
    }

    // ---------- meaning ----------

    func testTheVeryWordsComeBeforeWhatOnlyMeansTheSame() async {
        let a = TestArchive()
        a.say("c:1", "means", "my new vehicle", day(5)); a.say("c:1", "says", "a car was parked far away beside the old mill", day(1)); a.say("c:1", "else", "bread with butter", day(6))
        let s = made(a, TestEmbedder())
        await whole(s, 3)
        let hits = await s.find("car")
        XCTAssertEqual(hits.map(\.id.id), ["says", "means"])
        XCTAssertGreaterThan(hits[0].score, 1); XCTAssertLessThan(hits[1].score, 1)
        XCTAssertEqual(hits[0].places.count, 1); XCTAssertTrue(hits[1].places.isEmpty)
        let got = await ids(s, "zxqv wvut"); XCTAssertEqual(got, [])
    }

    func testAnEmbedderThatComesLaterAndThenAnother() async {
        let a = TestArchive()
        for i in 0..<100 { a.say("c:1", "m\(i)", "note \(i) vehicle", day(Double(i)), quiet: true) }
        let s = made(a)
        await whole(s, 100)
        var got = await ids(s, "car"); XCTAssertEqual(got, [])
        let one = TestEmbedder("one")
        await s.use(one)
        await whole(s, 100)
        XCTAssertEqual(one.did.first, "note 99 vehicle", "the newest first")
        got = await ids(s, "car", limit: 200); XCTAssertEqual(got.count, 100)
        let two = TestEmbedder("two"); two.slow = .milliseconds(150)
        await s.use(two)
        got = await ids(s, "vehicle", limit: 200); XCTAssertEqual(got.count, 100, "by words all the while")
        await whole(s, 100)
        XCTAssertEqual(two.did.count, 100)
        got = await ids(s, "car", limit: 200); XCTAssertEqual(got.count, 100)
    }

    func testATextThatCantBeDoneHoldsUpNothing() async {
        let a = TestArchive(), e = TestEmbedder()
        e.bad = "poison"
        a.say("c:1", "bad", "this is poison to it", quiet: true); a.say("c:1", "good", "my own vehicle")
        let s = made(a, e)
        await whole(s, 2)
        var got = await ids(s, "car"); XCTAssertEqual(got, ["good"])
        got = await ids(s, "poison"); XCTAssertEqual(got.first, "bad")
    }

    // ---------- following ----------

    func testItGoesOnWhereItStopped() async {
        let a = TestArchive(), e = TestEmbedder()
        for i in 0..<1000 { a.say("c:1", "m\(i)", "message about thing\(i) here", day(Double(i)), quiet: true) }
        var s: LocalSearch? = made(a, e)
        await until("a part") { await s!.progress().done > 50 }
        s = nil
        try? await Task.sleep(for: .milliseconds(300))
        let first = e.did.count
        XCTAssertLessThan(first, 1000)
        a.say("c:1", "late", "came while nobody looked")
        let t = made(a, e)
        await whole(t, 1001)
        XCTAssertEqual(e.did.count, 1001, accuracy: 32, "at most the batch it was in is done twice")
        for q in ["thing3", "thing999", "nobody"] { let got = await t.find(q); XCTAssertGreaterThan(got.first?.score ?? 0, 1, q) }
        let n = a.asked.filter { $0 == 0 }.count
        XCTAssertEqual(n, 1, "never read from the start again")
    }

    func testChangesAndDeletes() async {
        let a = TestArchive(), e = TestEmbedder()
        a.say("c:1", "x", "the red bicycle"); a.say("c:1", "y", "a green vehicle"); a.say("c:1", "z", "some third thing")
        let s = made(a, e)
        await whole(s, 3)
        a.say("c:1", "x", "the blue vehicle")
        a.say("c:1", "y", nil)
        await until("the change") { await ids(s, "blue") == ["x"] }
        await whole(s, 2)
        var got = await ids(s, "bicycle"); XCTAssertEqual(got, [])
        got = await ids(s, "green"); XCTAssertEqual(got, [])
        got = await ids(s, "car"); XCTAssertEqual(got, ["x"])
        let n = e.did.count
        a.say("c:1", "x", "the blue vehicle")   // A reaction, say: the same words.
        a.say("c:1", "w", "one more message", day(1))
        await whole(s, 3)
        XCTAssertEqual(e.did.count, n + 1)
        // Places that came free are taken again, and belong to the new ones only.
        got = await ids(s, "one more message"); XCTAssertEqual(got.first, "w")
        got = await ids(s, "car"); XCTAssertEqual(got, ["x"])
    }

    func testAnArchiveThatStartedAnewIsReadAnew() async {
        let a = TestArchive()
        for i in 0..<5 { a.say("c:1", "m\(i)", "before \(i)", quiet: true) }
        let s = made(a)
        await whole(s, 5)
        a.forgetAll(); a.tell()
        a.say("c:2", "n", "afterwards")
        await whole(s, 1)
        let got = await ids(s, "after") + ids(s, "before"); XCTAssertEqual(got, ["n"])
    }

    func testClearedItIsMadeAgainAndRemovedItIsGone() async {
        let a = TestArchive()
        for i in 0..<300 { a.say("c:1", "m\(i)", "words of message \(i)", quiet: true) }
        let s = made(a, TestEmbedder())
        await whole(s, 300)
        let size = await s.size(); XCTAssertGreaterThan(size, 50_000)
        await s.clear()
        await whole(s, 300)
        var got = await ids(s, "message 7"); XCTAssertTrue(got.contains("m7"))
        await s.remove()
        a.say("c:1", "more", "words")
        try? await Task.sleep(for: .milliseconds(200))
        XCTAssertFalse(FileManager.default.fileExists(atPath: folder.path))
        got = await ids(s, "words"); XCTAssertEqual(got, [])
    }

    func testAFileThatIsNoGoodIsMadeAnew() async throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data(repeating: 7, count: 9000).write(to: folder.appendingPathComponent("words.db"))
        let a = TestArchive(); a.say("c:1", "m", "still found")
        let s = made(a)
        await whole(s, 1)
        let got = await ids(s, "found"); XCTAssertEqual(got, ["m"])
    }

    func testNothingForSomebodyElse() async {
        let a = TestArchive(); a.say("c:1", "m", "a secret")
        final class Who: @unchecked Sendable { var mine = true }
        let who = Who()
        let s = LocalSearch(a, nil, folder: folder, mine: { who.mine })
        await whole(s, 1)
        who.mine = false
        a.say("c:1", "n", "another secret")
        try? await Task.sleep(for: .milliseconds(200))
        var got = await ids(s, "secret"); XCTAssertEqual(got, [])
        let p = await s.progress(); XCTAssertEqual(p.of, 1, "the other's messages are not put in")
        who.mine = true
        got = await ids(s, "secret"); XCTAssertEqual(got, ["m"])
    }

    // ---------- time ----------

    func testTheEndsOfARangeAreInIt() async {
        let a = TestArchive(), e = TestEmbedder(), ms = 0.001
        a.say("c:1", "a", "one trip", t0.addingTimeInterval(-ms)); a.say("c:1", "b", "one trip", t0); a.say("c:1", "c", "one trip", day(1)); a.say("c:1", "d", "one trip", day(1).addingTimeInterval(ms)); a.say("c:1", "e", "one trip", nil)
        let s = made(a, e)
        await whole(s, 5)
        var got = await ids(s, "trip", from: t0, to: day(1)); XCTAssertEqual(got.sorted(), ["b", "c"])
        got = await ids(s, "trip", from: day(1)); XCTAssertEqual(got.sorted(), ["c", "d"])
        got = await ids(s, "trip", to: t0); XCTAssertEqual(got.sorted(), ["a", "b"])
        got = await ids(s, "trip", from: day(2), to: day(1)); XCTAssertEqual(got, [])
        got = await ids(s, "trip"); XCTAssertEqual(got.count, 5)
    }

    func testSpans() {
        var cal = Calendar(identifier: .gregorian); cal.timeZone = TimeZone(identifier: "Europe/Lisbon")!
        let noon = cal.date(from: DateComponents(year: 2026, month: 3, day: 29, hour: 12))!     // The clocks change on this day.
        let one = Span.dates(noon, noon).ends(noon, cal)
        XCTAssertEqual(one.to!.timeIntervalSince(one.from!), 23 * 3600 - 0.001, accuracy: 0.0005)
        let turned = Span.dates(noon, noon.addingTimeInterval(-5 * 86_400)).ends(noon, cal)
        XCTAssertLessThan(turned.from!, turned.to!)
        XCTAssertNil(Span.dates(nil, noon).ends(noon, cal).from); XCTAssertNil(Span.any.ends().from)
        XCTAssertEqual(noon.timeIntervalSince(Span.week.ends(noon, cal).from!), 7 * 86_400, accuracy: 3600)
    }

    // ---------- how quick, how big ----------

    private func footprint() -> Double {
        var info = task_vm_info_data_t(), n = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<integer_t>.size)
        _ = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(n)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &n) } }
        return Double(info.phys_footprint) / 1_048_576
    }

    func testTwoHundredThousandPassages() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let n = 200_000, size = 256
        var g = Seeded(1)
        let some = (0..<500).map { _ in (0..<size).map { _ in Float.random(in: -1...1, using: &g) } }.map { v in let l = v.reduce(0) { $0 + $1 * $1 }.squareRoot(); return v.map { $0 / l } }
        let before = footprint()
        var s = SearchSlots()
        s.numbers = try SearchNumbers(folder.appendingPathComponent("numbers"), size: size, room: n)
        for i in 0..<n { s.ids.append(Int64(i + 1)); s.chats.append(Int32(i % 50)); s.scales.append(try s.numbers!.put(some[i % 500], at: i) ?? 0) }
        _ = s.nearest(some[7], chat: nil, 0...Int64.max, floor: 0.35, limit: 200)
        var times: [Double] = [], got: [(id: Int64, score: Float)] = []
        for k in 0..<20 {
            let t = DispatchTime.now().uptimeNanoseconds
            got = s.nearest(some[k], chat: nil, 0...Int64.max, floor: 0.35, limit: 200)
            times.append(Double(DispatchTime.now().uptimeNanoseconds - t) / 1e6)
        }
        XCTAssertEqual(got.count, 200)
        XCTAssertTrue(got.allSatisfy { Int($0.id - 1) % 500 == 19 && abs($0.score - 1) < 0.01 })
        let mapped = Double(n * size) / 1_048_576, arrays = Double(s.ids.capacity * 8 + s.chats.capacity * 4 + s.scales.capacity * 4) / 1_048_576
        print("SEARCH 200k passages: median \(times.sorted()[10]) ms, worst \(times.max()!) ms; mapped \(mapped) MB, beside it \(arrays) MB, footprint +\(footprint() - before) MB")
        XCTAssertLessThan(times.sorted()[10], 30)
        XCTAssertLessThan(mapped + arrays, 60)
    }

    func testManyMessagesAndGivingUp() async {
        let a = TestArchive(), n = 20_000
        let words = (0..<3000).map { "w\(String($0, radix: 36))" } + ["the", "there", "then", "that", "this", "hotel"]
        var g = Seeded(3)
        for i in 0..<n { a.say("c:\(i % 40)", "m\(i)", (0..<12).map { _ in words.randomElement(using: &g)! }.joined(separator: " ") + (i % 2 == 0 ? " the" : ""), t0.addingTimeInterval(Double(i)), quiet: true) }
        let start = Date()
        let s = made(a)
        await until("all of them", 120) { await s.progress().of == n }
        print("SEARCH \(n) messages in \(Date().timeIntervalSince(start)) s, \(await s.size() / 1024) KB")
        for q in ["th", "the", "hotel", "the hotel"] {
            let t = Date()
            let got = await s.find(q)
            print("SEARCH \"\(q)\": \(got.count) in \(Date().timeIntervalSince(t) * 1000) ms")
            XCTAssertFalse(got.isEmpty)
        }
        // (Never dearer than to go through with them, on this machine as busy as it is now.)
        let first = Date()
        for _ in 0..<5 { _ = await s.find("th w", limit: 5000) }
        let whole = Date().timeIntervalSince(first) / 5, t = Date()
        for _ in 0..<50 {
            let over = Task { await s.find("th w", limit: 5000) }
            over.cancel()
            let got = await over.value
            XCTAssertTrue(got.isEmpty)
        }
        let given = Date().timeIntervalSince(t) / 50
        print("SEARCH whole \(whole * 1000) ms, given up \(given * 1000) ms")
        XCTAssertLessThan(given, whole * 1.5 + 0.02)
        let got = await s.find("hotel"); XCTAssertFalse(got.isEmpty, "the next one is not given up with them")
    }
}

/// What is on screen: this device's first, then Beetle's under them.
@MainActor
final class SearchFindTests: XCTestCase {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("find-\(UUID().uuidString)")
    override func tearDown() async throws { try? FileManager.default.removeItem(at: folder) }

    private func page(_ ids: [(String, String)], _ older: String?) -> JSON {
        .of(["items": JSON.array(ids.map { .of(["chat": JSON.of(["key": "c:1", "title": "Trip"]), "entry": JSON.of(["id": $0.0, "text": "hotel", "at": $0.1])]) }), "older": older])
    }

    private func search(_ n: Int) async -> LocalSearch {
        let a = TestArchive()
        for i in 0..<n { a.say("c:1", "m\(i)", "hotel \(i)", Date(timeIntervalSince1970: 1_700_000_000 + Double(i)), quiet: true) }
        let s = LocalSearch(a, nil, folder: folder)
        while await s.progress().of < n { try? await Task.sleep(for: .milliseconds(5)) }
        return s
    }

    func testThisDevicesFirstThenBeetlesNoneTwiceAndNoneMoved() async {
        let s = await search(3), p = page([("m1", "2027-01-01T00:00:00Z"), ("far", "2020-01-01T00:00:00Z")], nil)
        let f = SearchFind(path: { q, _ in q }, ask: { _ in try await Task.sleep(for: .milliseconds(200)); return p }, here: { s })
        let look = Task { await f.look("hotel", wait: 0) }
        while f.page == nil { try? await Task.sleep(for: .milliseconds(2)) }
        XCTAssertEqual(f.page?.items.map(\.entry.id), ["m2", "m1", "m0"])
        XCTAssertTrue(f.busy)
        await look.value
        XCTAssertEqual(f.page?.items.map(\.entry.id), ["m2", "m1", "m0", "far"])
        XCTAssertEqual(f.page?.items.last?.line.at, [0..<5])
        XCTAssertFalse(f.busy); XCTAssertNil(f.page?.older)
    }

    func testThereIsMoreUntilBothAreAtTheirEnd() async {
        let s = await search(100), one = page([("m2", "2023-01-01T00:00:00Z"), ("far", "2020-01-01T00:00:00Z")], "x"), two = page([("end", "2019-01-01T00:00:00Z")], nil)
        let f = SearchFind(path: { q, b in b ?? q }, ask: { $0 == "x" ? two : one }, here: { s })
        await f.look("hotel", wait: 0)
        var marks: [String] = []
        while let m = f.page?.older, marks.count < 20 { marks.append(m); await f.more() }
        XCTAssertEqual(Set(marks).count, marks.count)
        let all = f.page?.items.map(\.entry.id) ?? []
        XCTAssertEqual(all.count, 102); XCTAssertEqual(Set(all).count, 102); XCTAssertEqual(all.last, "end")
    }

    func testBeetlesAreHeldToTheTimeAndOnlyAFewPagesRead() async {
        final class Count: @unchecked Sendable { var n = 0 }
        let n = Count(), new = When.iso(Date().addingTimeInterval(-3600)), old = When.iso(Date().addingTimeInterval(-40 * 86_400))
        let mixed = page([("a", new), ("b", old)], "next"), all = (0..<20).map { page([("p\($0)", new)], "x\($0)") }
        let f = SearchFind(path: { q, _ in q }, ask: { _ in n.n += 1; return mixed }, here: { nil })
        f.span = .week
        await f.look("hotel", wait: 0)
        XCTAssertEqual(f.page?.items.map(\.entry.id), ["a"]); XCTAssertEqual(n.n, 1, "what comes after is older still"); XCTAssertNil(f.page?.older)
        let g = SearchFind(path: { q, _ in q }, ask: { _ in n.n += 1; return all[n.n] }, here: { nil })
        g.span = .week; n.n = 0
        await g.look("hotel", wait: 0)
        XCTAssertEqual(n.n, 5); XCTAssertEqual(g.page?.items.count, 5); XCTAssertNil(g.page?.older)
        g.close()
        XCTAssertEqual(g.span, .any); XCTAssertNil(g.page)
    }

    func testWithoutAConnectionWhatIsHereIsShownAndOnlyElseTheProblem() async {
        let s = await search(2)
        let f = SearchFind(path: { q, _ in q }, ask: { _ in throw ApiError.unreachable }, here: { s })
        await f.look("hotel", wait: 0)
        XCTAssertEqual(f.page?.items.count, 2); XCTAssertNil(f.problem)
        await f.look("motel", wait: 0)
        XCTAssertEqual(f.page?.items.count, 0); XCTAssertNotNil(f.problem); XCTAssertFalse(f.busy)
    }

    func testAnOvertakenLookPutsNothingOnScreen() async {
        let p = page([("a", "2026-01-01T00:00:00Z")], nil)
        let f = SearchFind(path: { q, _ in q }, ask: { q in try? await Task.sleep(for: .milliseconds(q == "ho" ? 200 : 1)); return q == "ho" ? p : .null }, here: { nil })
        async let first: Void = f.look("ho", wait: 0)
        try? await Task.sleep(for: .milliseconds(50))
        await f.look("hotel", wait: 0)
        await first
        XCTAssertEqual(f.q, "hotel"); XCTAssertEqual(f.page?.items.count, 0); XCTAssertFalse(f.busy)
    }
}

#if os(iOS)
/// Whose it is. Only in the simulator: on a Mac these tests would write among the person's own files.
@MainActor
final class SearchOwnerTests: XCTestCase {
    func testEachAccountHasItsOwnAndSigningOutLeavesNothing() async throws {
        let store = SessionStore.shared, was = store.current
        defer { if let was { store.hold(was) } else { store.clear() } }
        func search(but old: LocalSearch? = nil) async throws -> LocalSearch {
            for _ in 0..<1000 { if let s = LocalSearch.here, s !== old { return s }; try await Task.sleep(for: .milliseconds(10)) }
            throw CancellationError()
        }
        func gone(_ f: URL) async -> Bool {
            for _ in 0..<1000 { if !FileManager.default.fileExists(atPath: f.path) { return true }; try? await Task.sleep(for: .milliseconds(10)) }
            return false
        }
        let a = TestArchive(); a.say("c:1", "m", "a secret")
        store.hold(SignIn(base: "https://x.example", sid: "1", accountId: "c:one"))
        LocalSearch.start(a)
        let one = try await search()
        for _ in 0..<1000 where await one.find("secret").isEmpty { try await Task.sleep(for: .milliseconds(10)) }
        let found = await one.find("secret"); XCTAssertEqual(found.count, 1)
        XCTAssertEqual(try one.folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup, true)
        XCTAssertEqual(StorageParts.all.filter { $0.id == "search" }.count, 1)
        // The same carbon, signed in again: it stays.
        store.hold(SignIn(base: "https://x.example", sid: "2", accountId: "c:one"))
        XCTAssertTrue(LocalSearch.here === one)
        a.forgetAll()
        store.hold(SignIn(base: "https://x.example", sid: "3", accountId: "c:two"))
        XCTAssertFalse(LocalSearch.here === one)
        let two = try await search(but: one)
        XCTAssertNotEqual(one.folder, two.folder)
        var left = await gone(one.folder); XCTAssertTrue(left)
        let none = await two.find("secret") + one.find("secret"); XCTAssertTrue(none.isEmpty)
        store.clear()
        XCTAssertNil(LocalSearch.here)
        left = await gone(two.folder); XCTAssertTrue(left)
    }
}
#endif
