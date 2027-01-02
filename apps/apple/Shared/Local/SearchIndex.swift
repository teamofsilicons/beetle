import Foundation

/// What is ready to be looked through, handed from who makes it to who searches.
final class SearchReady: @unchecked Sendable {
    private let lock = NSLock()
    private var kept = SearchSlots(), by: Embedder?
    var slots: SearchSlots { get { lock.withLock { kept } } set { lock.withLock { kept = newValue } } }
    var embedder: Embedder? { get { lock.withLock { by } } set { lock.withLock { by = newValue } } }
}

/// Makes the index and keeps it right: follows what changes in the archive, in small steps, and says what it has
/// dealt with in the same breath as it keeps it, so it can stop anywhere.
///
/// A message's number is its time in milliseconds and, in the last 16 bits, something of its own. So the newest are
/// found first and a range of time is a range of numbers, without looking anything up.
actor SearchIndex {
    /// Raised when what is kept is kept in another way: it is then made anew.
    static let version: Int64 = 1
    private static let batch = 200, texts = 32, grow = 4096

    private let archive: Archive
    private let folder: URL
    private let ready: SearchReady
    private let reader: SearchReader
    private let mine: @Sendable () -> Bool
    private var db: SearchDB?
    private var slots = SearchSlots()
    private var free: [Int] = []
    /// Another embedder, cleared or closed: what was being made meanwhile is for nobody.
    private var round = 0
    private var closed = false, clearing = 0

    init(_ archive: Archive, _ folder: URL, _ ready: SearchReady, _ reader: SearchReader, mine: @escaping @Sendable () -> Bool) {
        self.archive = archive; self.folder = folder; self.ready = ready; self.reader = reader; self.mine = mine
    }

    static func maker(_ e: Embedder) -> String { "\(e.id)|\(e.size)" }
    static func file(_ folder: URL) -> URL { folder.appendingPathComponent("words.db") }
    private var numbers: URL { folder.appendingPathComponent("numbers") }

    // ---------- the file ----------

    private func opened() throws -> SearchDB? {
        if closed || clearing > 0 { return nil }
        if let db { return db }
        do { try open() } catch let e as SearchTrouble where e.broken { wipe(); try open() }
        return db
    }

    private func open() throws {
        var flags = URLResourceValues(), dir = folder
        flags.isExcludedFromBackup = true
        var how: [FileAttributeKey: Any] = [.posixPermissions: 0o700]
        #if os(iOS)
        how[.protectionKey] = FileProtectionType.completeUntilFirstUserAuthentication
        #endif
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: how)
        try dir.setResourceValues(flags)
        var d = try SearchDB(Self.file(folder))
        if let v = try d.one("PRAGMA user_version"), v != 0, v != Self.version { d = try again() }
        try d.make("""
        CREATE TABLE IF NOT EXISTS kept (name TEXT PRIMARY KEY, value) WITHOUT ROWID;
        CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE);
        CREATE TABLE IF NOT EXISTS message (id INTEGER PRIMARY KEY, chat INTEGER NOT NULL, name TEXT NOT NULL, said TEXT NOT NULL, made INTEGER NOT NULL DEFAULT 0);
        CREATE UNIQUE INDEX IF NOT EXISTS message_name ON message (chat, name);
        CREATE INDEX IF NOT EXISTS message_waits ON message (id) WHERE made = 0;
        CREATE TABLE IF NOT EXISTS passage (slot INTEGER PRIMARY KEY, message INTEGER NOT NULL, scale REAL NOT NULL);
        CREATE INDEX IF NOT EXISTS passage_message ON passage (message);
        CREATE VIRTUAL TABLE IF NOT EXISTS words USING fts5 (chat, said, content = '', prefix = '2 3', tokenize = "unicode61 remove_diacritics 2 categories 'L* N* Co Mn Mc'");
        PRAGMA user_version = \(Self.version);
        """)
        try load(d)
        db = d
    }

    /// An empty file in place of the one there.
    private func again() throws -> SearchDB { wipe(); return try SearchDB(Self.file(folder)) }

    /// The reader is shut before, or holds a file that was no good anyway.
    private func wipe() {
        db = nil
        for end in ["", "-wal", "-shm"] { try? FileManager.default.removeItem(atPath: Self.file(folder).path + end) }
        try? FileManager.default.removeItem(at: numbers)
    }

    private func load(_ d: SearchDB) throws {
        var s = SearchSlots()
        try d.rows("SELECT value FROM kept WHERE name = 'maker'") { s.maker = $0.text(0) }
        let size = s.maker.split(separator: "|").last.flatMap { Int($0) } ?? 0
        let long = Int(try d.one("SELECT max(slot) + 1 FROM passage") ?? 0)
        let have = (try? FileManager.default.attributesOfItem(atPath: numbers.path)[.size] as? Int) ?? 0
        if long > 0, size <= 0 || have < long * size { try forget(d, maker: ""); return }
        if long > 0 {
            s.numbers = try SearchNumbers(numbers, size: size, room: long)
            s.ids = .init(repeating: 0, count: long); s.chats = .init(repeating: 0, count: long); s.scales = .init(repeating: 0, count: long)
            try d.rows("SELECT p.slot, p.message, p.scale, m.chat FROM passage p JOIN message m ON m.id = p.message") { r in
                let i = Int(r.int(0))
                s.ids[i] = r.int(1); s.scales[i] = Float(r.double(2)); s.chats[i] = Int32(r.int(3))
            }
        }
        slots = s
        free = s.scales.indices.filter { s.scales[$0] == 0 }
        ready.slots = s
    }

    /// Every number goes, and all messages wait for new ones.
    private func forget(_ d: SearchDB, maker: String) throws {
        try d.whole {
            try d.run("DELETE FROM passage")
            try d.run("UPDATE message SET made = 0 WHERE made = 1")
            try d.run("INSERT OR REPLACE INTO kept VALUES ('maker', ?)", maker)
        }
        // A new file, not the old one again: that one may still be looked through.
        try? FileManager.default.removeItem(at: numbers)
        slots = SearchSlots(maker: maker)
        free = []
        ready.slots = slots
    }

    // ---------- one step at a time ----------

    enum Step { case more, done, trouble }

    /// The next changes of the archive, for the search by words.
    func follow() async -> Step {
        do {
            guard let d = try opened(), mine() else { return .done }
            let stamp = try d.one("SELECT value FROM kept WHERE name = 'stamp'") ?? 0, now = round
            let news = await archive.changes(after: stamp, limit: Self.batch)
            if news.isEmpty {
                // Nothing even where it was last, but something from the start: another archive, which counts anew.
                guard stamp > 0, await archive.changes(after: stamp - 1, limit: 1).isEmpty, await !archive.changes(after: 0, limit: 1).isEmpty, now == round, mine() else { return .done }
                await clear()
                return .more
            }
            // Somebody else may have signed in while it was read.
            guard now == round, mine() else { return .done }
            var gone: [Int] = []
            try d.whole {
                for c in news { gone += try take(c, d) }
                try d.run("INSERT OR REPLACE INTO kept VALUES ('stamp', ?)", news[news.count - 1].stamp)
            }
            if !gone.isEmpty {
                for s in gone { slots.scales[s] = 0 }
                free += gone
                ready.slots = slots
            }
            return .more
        } catch { return await failed(error) }
    }

    /// Answers the places of the numbers that are of no use any more.
    private func take(_ c: ArchiveChange, _ d: SearchDB) throws -> [Int] {
        var chat = try d.one("SELECT id FROM chat WHERE name = ?", c.id.chat)
        var old: (id: Int64, said: String)?
        if let chat { try d.rows("SELECT id, said FROM message WHERE chat = ? AND name = ?", chat, c.id.id) { old = ($0.int(0), $0.text(1)) } }
        let said = (c.text ?? "").replacingOccurrences(of: "\0", with: ""), time = SearchTimes.ms(c.at)
        if let old, old.said == said, old.id >> 16 == time { return [] }
        var gone: [Int] = []
        if let old, let chat {
            try d.run("INSERT INTO words (words, rowid, chat, said) VALUES ('delete', ?, ?, ?)", old.id, "k\(chat)", SearchWords.spaced(old.said))
            try d.rows("SELECT slot FROM passage WHERE message = ?", old.id) { gone.append(Int($0.int(0))) }
            try d.run("DELETE FROM passage WHERE message = ?", old.id)
            try d.run("DELETE FROM message WHERE id = ?", old.id)
        }
        guard !said.isBlank else { return gone }
        if chat == nil {
            try d.run("INSERT INTO chat (name) VALUES (?)", c.id.chat)
            chat = try d.one("SELECT id FROM chat WHERE name = ?", c.id.chat)
        }
        var own = c.id.id.utf8.reduce(UInt32(2_166_136_261)) { ($0 ^ UInt32($1)) &* 16_777_619 }
        own ^= own >> 16
        while try d.one("SELECT 1 FROM message WHERE id = ?", time << 16 | Int64(own & 0xffff)) != nil { own &+= 1 }
        let id = time << 16 | Int64(own & 0xffff)
        try d.run("INSERT INTO message (id, chat, name, said) VALUES (?, ?, ?, ?)", id, chat, c.id.id, said)
        try d.run("INSERT INTO words (rowid, chat, said) VALUES (?, ?, ?)", id, "k\(chat ?? 0)", SearchWords.spaced(said))
        return gone
    }

    /// The numbers of the newest messages that have none yet.
    func number() async -> Step {
        do {
            guard let e = ready.embedder, let d = try opened(), mine() else { return .done }
            let maker = Self.maker(e)
            if slots.maker != maker { try forget(d, maker: maker) }
            var parts: [(id: Int64, chat: Int32, text: String)] = [], ids: [Int64] = []
            try d.rows("SELECT id, chat, said FROM message WHERE made = 0 ORDER BY id DESC LIMIT ?", Self.batch) { r in
                guard parts.count < Self.texts else { return }
                ids.append(r.int(0))
                for t in SearchWords.passages(r.text(2)) { parts.append((r.int(0), Int32(r.int(1)), t)) }
            }
            guard !ids.isEmpty else { return .done }
            let now = round
            var made: [[Float]?] = []
            for from in stride(from: 0, to: parts.count, by: Self.texts) {
                made += try await Self.turn(parts[from..<min(from + Self.texts, parts.count)].map(\.text), e)
                guard now == round, mine(), !Task.isCancelled else { return .done }
            }
            var open = free, next = slots.scales.count, put: [(slot: Int, part: Int, scale: Float)] = []
            let room = next + max(0, parts.count - open.count)
            if slots.numbers == nil || room > slots.numbers!.room { slots.numbers = try SearchNumbers(numbers, size: e.size, room: (room / Self.grow + 1) * Self.grow) }
            for (i, v) in made.enumerated() {
                guard let v else { continue }
                let slot = open.popLast() ?? next
                guard let scale = try slots.numbers?.put(v, at: slot) else { if slot < next { open.append(slot) }; continue }
                if slot == next { next += 1 }
                put.append((slot, i, scale))
            }
            try d.whole {
                for p in put { try d.run("INSERT INTO passage VALUES (?, ?, ?)", p.slot, parts[p.part].id, Double(p.scale)) }
                for id in ids { try d.run("UPDATE message SET made = 1 WHERE id = ?", id) }
            }
            for p in put {
                let id = parts[p.part].id, chat = parts[p.part].chat
                if p.slot < slots.ids.count { slots.ids[p.slot] = id; slots.chats[p.slot] = chat; slots.scales[p.slot] = p.scale } else { slots.ids.append(id); slots.chats.append(chat); slots.scales.append(p.scale) }
            }
            free = open
            ready.slots = slots
            return .more
        } catch { return await failed(error) }
    }

    /// nil for a text the embedder can't do. When it can do none of them, the trouble is its own.
    private static func turn(_ texts: [String], _ e: Embedder) async throws -> [[Float]?] {
        struct Odd: Error {}
        do {
            let got = try await e.passages(texts)
            guard got.count == texts.count, got.allSatisfy({ $0.count == e.size }) else { throw Odd() }
            return got
        } catch {
            var out: [[Float]?] = [], last: Error = error
            for t in texts {
                try Task.checkCancellation()
                do { out.append(try await e.passages([t]).first.flatMap { $0.count == e.size ? $0 : nil }) } catch { last = error; out.append(nil) }
            }
            if out.allSatisfy({ $0 == nil }) { throw last }
            return out
        }
    }

    private func failed(_ error: Error) async -> Step {
        if (error as? SearchTrouble)?.broken == true { await clear() }
        return .trouble
    }

    // ---------- from outside ----------

    func changedEmbedder() { round += 1 }

    func progress() -> (done: Int, of: Int) {
        guard let d = try? opened(), let all = try? d.one("SELECT count(*) FROM message") else { return (0, 0) }
        // Another embedder came and the index has not got to it yet: what the one before made counts for nothing.
        let old = ready.embedder.map { slots.maker != Self.maker($0) } ?? false
        let wait = ready.embedder == nil ? 0 : (try? d.one(old ? "SELECT count(*) FROM message WHERE made < 2" : "SELECT count(*) FROM message WHERE made = 0")) ?? 0
        return (Int(all - wait), Int(all))
    }

    func clear() async {
        round += 1
        clearing += 1
        await reader.shut(true)
        wipe()
        slots = SearchSlots(); free = []
        ready.slots = slots
        clearing -= 1
        if !closed, clearing == 0 { _ = try? opened(); await reader.shut(false) }
    }

    /// Nothing is left of it, and nothing comes back.
    func remove() async {
        closed = true
        await clear()
        try? FileManager.default.removeItem(at: folder)
    }
}

/// A time as the index counts it.
enum SearchTimes {
    /// Milliseconds since 1970; 0 for a time nobody knows.
    static func ms(_ d: Date?) -> Int64 { d.map { max(1, Int64(($0.timeIntervalSince1970 * 1000).rounded())) } ?? 0 }
    static func date(_ id: Int64) -> Date? { id >> 16 == 0 ? nil : Date(timeIntervalSince1970: Double(id >> 16) / 1000) }
    /// The numbers of the messages between two times, those at the times themselves too. What has no time is only
    /// found when any time will do.
    static func range(_ from: Date?, _ to: Date?) -> ClosedRange<Int64>? {
        if from == nil, to == nil { return 0...Int64.max }
        let a = max(1, ms(from)) << 16, b = to.map { ms($0) << 16 | 0xffff } ?? Int64.max
        return a <= b ? a...b : nil
    }
}

/// Asks the index, over a connection of its own: it never waits for what is being put in.
actor SearchReader {
    private let file: URL
    private var db: SearchDB?
    private var off = false

    init(_ folder: URL) { file = SearchIndex.file(folder) }

    func shut(_ yes: Bool) { off = yes; db = nil }

    private func opened() -> SearchDB? {
        // The one who makes the index makes the file; before that there is nothing to find.
        if db == nil, !off, FileManager.default.fileExists(atPath: file.path), let d = try? SearchDB(file), (try? d.one("PRAGMA user_version")) == SearchIndex.version { db = d }
        return db
    }

    /// The number of a chat; nil when nothing of it is here.
    func chat(_ name: String) -> Int32? {
        guard let id = try? opened()?.one("SELECT id FROM chat WHERE name = ?", name) else { return nil }
        return Int32(id)
    }

    /// Messages with all of the words in them: first those that have them in a row, each newest first.
    func words(_ q: String, chat: Int32?, _ times: ClosedRange<Int64>, limit: Int) -> [Int64] {
        guard let asked = SearchWords.asked(q), let d = opened() else { return [] }
        var out: [Int64] = [], seen = Set<Int64>()
        for said in SearchWords.typed(q).count > 1 ? [asked.row, asked.all] : [asked.all] {
            let match = (chat.map { "chat : \"k\($0)\" AND " } ?? "") + "said : (\(said))"
            do {
                try d.rows("SELECT rowid FROM words WHERE words MATCH ? AND rowid BETWEEN ? AND ? ORDER BY rowid DESC LIMIT ?", match, times.lowerBound, times.upperBound, limit) { r in
                    if seen.insert(r.int(0)).inserted { out.append(r.int(0)) }
                }
            } catch { if Task.isCancelled { return [] }; if (error as? SearchTrouble)?.broken == true { db = nil; return [] } }
        }
        return Array(out.prefix(limit))
    }

    func messages(_ ids: [Int64]) -> [Int64: (who: ArchiveID, said: String)] {
        guard let d = opened() else { return [:] }
        var out: [Int64: (ArchiveID, String)] = [:]
        for id in ids {
            if Task.isCancelled { return [:] }
            try? d.rows("SELECT c.name, m.name, m.said FROM message m JOIN chat c ON c.id = m.chat WHERE m.id = ?", id) { out[id] = (ArchiveID(chat: $0.text(0), id: $0.text(1)), $0.text(2)) }
        }
        return out
    }
}
