import Foundation
import SQLite3

// One consumer for both feeds and the pages they update. Enqueue in the order the app heard them.
enum ChatWrites {
    private typealias Write = @Sendable () async -> Void
    private static let queue: AsyncStream<Write>.Continuation = {
        let (stream, input) = AsyncStream<Write>.makeStream()
        Task.detached(priority: .utility) {
            for await write in stream { await write() }
        }
        return input
    }()

    static func send(_ write: @escaping @Sendable () async -> Void) { queue.yield(write) }
}

// Only used inside ChatArchive. Reuse statements, particularly for a whole page of inserts.
private final class Book {
    private var db: OpaquePointer?
    private var statements = [String: OpaquePointer]()
    let owner: Owner
    let dir: URL
    enum Failure: Error { case sqlite }

    init(_ owner: Owner, _ dir: URL) throws {
        self.owner = owner
        self.dir = dir
        try MediaDisk.folder(dir)
        guard sqlite3_open(dir.appendingPathComponent("chats.db").path, &db) == SQLITE_OK else { throw Failure.sqlite }
        guard sqlite3_exec(db, """
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            CREATE TABLE IF NOT EXISTS messages(
              stamp INTEGER PRIMARY KEY AUTOINCREMENT, chat TEXT, id TEXT, at TEXT, n INTEGER,
              mine INTEGER, body TEXT, UNIQUE(chat,id));
            CREATE INDEX IF NOT EXISTS thread ON messages(chat,at,n) WHERE body IS NOT NULL;
            CREATE INDEX IF NOT EXISTS ordinal ON messages(chat,n);
            CREATE TABLE IF NOT EXISTS cuts(chat TEXT, token TEXT, at TEXT, n INTEGER, PRIMARY KEY(chat,token));
            CREATE INDEX IF NOT EXISTS edges ON cuts(chat,at,n);
            CREATE TABLE IF NOT EXISTS spans(chat TEXT PRIMARY KEY, cursor TEXT, latest TEXT, highAt TEXT, highN INTEGER, checked TEXT);
            CREATE TABLE IF NOT EXISTS sizes(url TEXT PRIMARY KEY, w INTEGER, h INTEGER);
            CREATE TABLE IF NOT EXISTS calls(chat TEXT, ringid TEXT, at TEXT, body TEXT, past TEXT, PRIMARY KEY(chat,ringid));
            CREATE INDEX IF NOT EXISTS called ON calls(chat,at);
            CREATE TABLE IF NOT EXISTS callspans(chat TEXT PRIMARY KEY);
            """, nil, nil, nil) == SQLITE_OK else { throw Failure.sqlite }
    }

    deinit {
        for s in statements.values { sqlite3_finalize(s) }
        sqlite3_close(db)
    }

    func run(_ sql: String, _ args: [Any] = [], row: (OpaquePointer) -> Void = { _ in }) throws {
        var statement = statements[sql]
        if statement == nil {
            guard sqlite3_prepare_v2(db, sql, -1, &statement, nil) == SQLITE_OK else { throw Failure.sqlite }
            statements[sql] = statement
        }
        guard let s = statement else { throw Failure.sqlite }
        defer { sqlite3_reset(s); sqlite3_clear_bindings(s) }
        for (i, value) in args.enumerated() {
            let k = Int32(i+1)
            let result: Int32
            switch value {
            case let v as String: result = sqlite3_bind_text(s, k, v, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self))
            case let v as Int64: result = sqlite3_bind_int64(s, k, v)
            case let v as Int: result = sqlite3_bind_int64(s, k, Int64(v))
            default: throw Failure.sqlite
            }
            guard result == SQLITE_OK else { throw Failure.sqlite }
        }
        while true {
            switch sqlite3_step(s) {
            case SQLITE_ROW: row(s)
            case SQLITE_DONE: return
            default: throw Failure.sqlite
            }
        }
    }

    func transaction(_ work: () throws -> Void) throws {
        try run("BEGIN IMMEDIATE")
        do { try work(); try run("COMMIT") }
        catch { try? run("ROLLBACK"); throw error }
    }

    func number(_ sql: String, _ args: [Any]) throws -> Int64 {
        var n: Int64 = 0
        try run(sql, args) { n = sqlite3_column_int64($0, 0) }
        return n
    }
}

private func column(_ s: OpaquePointer, _ i: Int32) -> String {
    sqlite3_column_text(s, i).map { String(cString: $0) } ?? ""
}

private func entry(_ s: OpaquePointer, _ i: Int32 = 0) -> Entry? {
    guard let bytes = sqlite3_column_blob(s, i) else { return nil }
    return JSON.parse(Data(bytes: bytes, count: Int(sqlite3_column_bytes(s, i)))).map(Entry.init)
}

actor ChatArchive: Archive {
    static let shared = ChatArchive()
    private let root: () -> URL
    private let current: () -> Owner?
    /// Whether they are signed in here: nothing is kept of anybody else.
    private let has: (Owner) -> Bool
    private var books: [Owner: Book] = [:]
    private var listeners = [UUID: AsyncStream<Void>.Continuation]()
    private var pending = false
    private var revisions = [String:Int]()
    func revision(_ chat: String) -> Int { revisions[chat,default: 0] }

    init(root: @escaping () -> URL = { Config.own.appendingPathComponent("threads") },
         current: @escaping () -> Owner? = { SessionStore.shared.owner }, has: ((Owner) -> Bool)? = nil) {
        self.root = root
        self.current = current
        self.has = has ?? { $0 == current() || SessionStore.shared.has($0) }
    }

    /// The account in use's, or `who`'s: what comes for another account of this device is kept in its own.
    private func open(_ other: Owner? = nil) -> Book? {
        guard let who = other.map({ has($0) ? $0 : nil }) ?? current() else { return nil }
        if let b = books[who] { return b }
        let b = try? Book(who, root().appendingPathComponent(who.localKey))
        books[who] = b
        return b
    }

    /// What a sign-out that was cut short left behind. Once, as the app starts.
    func sweep() {
        guard current() != nil else { return }
        let kept = Set(SessionStore.shared.all.map(\.owner.localKey) + [current()?.localKey].compactMap { $0 })
        for f in (try? FileManager.default.contentsOfDirectory(at: root(),includingPropertiesForKeys: [.isDirectoryKey])) ?? []
            where !kept.contains(f.lastPathComponent) && (try? f.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true {
            try? FileManager.default.removeItem(at: f)
        }
    }

    func signedOut(_ owner: Owner) {
        books[owner] = nil
        try? FileManager.default.removeItem(at: root().appendingPathComponent(owner.localKey))
        changed()
    }

    nonisolated func news() -> AsyncStream<Void> {
        AsyncStream(bufferingPolicy: .bufferingNewest(1)) { c in
            let id = UUID()
            let added = Task { await self.listen(id, c) }
            c.onTermination = { _ in Task { await added.value; await self.listen(id, nil) } }
        }
    }

    private func listen(_ id: UUID, _ c: AsyncStream<Void>.Continuation?) { listeners[id] = c }
    private func changed() {
        guard !pending else { return }
        pending = true
        Task {
            try? await Task.sleep(for: .milliseconds(350))
            pending = false
            for c in listeners.values { c.yield() }
        }
    }

    private func write(_ b: Book, _ chat: String, _ entries: [Entry], starting: Int64? = nil) throws {
        var n: Int64
        if let starting { n = starting }
        else { n = try b.number("SELECT max(n) FROM messages WHERE chat=?", [chat]) + 1 }
        for e in entries where !e.id.isEmpty && !e.id.hasPrefix("local-") && e.status != "sending" && e.status != "writing" && e.status != "streaming" {
            let data = try JSONSerialization.data(withJSONObject: e.chatJSON.any, options: .sortedKeys)
            let body = String(decoding: data, as: UTF8.self)
            // Only a changed body gets another rowid. Keep the place of an edited message.
            try b.run("""
                INSERT OR REPLACE INTO messages(chat,id,at,n,mine,body)
                SELECT ?,?,?,coalesce((SELECT n FROM messages WHERE chat=? AND id=?),?),?,?
                WHERE NOT EXISTS(SELECT 1 FROM messages WHERE chat=? AND id=? AND body=?)
                """, [chat,e.id,e.at ?? "",chat,e.id,n,e.mine ? 1 : 0,body,chat,e.id,body])
            if starting != nil {
                try b.run("UPDATE messages SET n=? WHERE chat=? AND id=? AND n!=?", [n,chat,e.id,n])
            }
            n += 1
        }
    }

    func put(_ chat: String, _ entries: [Entry]) {
        guard let b = open() else { return }
        put(b,chat,entries)
    }

    private func put(_ b: Book, _ chat: String, _ entries: [Entry]) {
        revisions[chat,default: 0] += 1
        try? b.transaction { try write(b, chat, entries) }
        changed()
    }

    func heard(_ chat: String, owner: Owner, entry: Entry? = nil, gone: [String] = [], forget removed: Bool = false) {
        guard let b = open(owner) else { return }
        if removed { forget(b,chat) }
        else if let entry { put(b,chat,[entry]) }
        else { drop(b,chat,gone) }
    }

    func event(_ chat: String, _ event: JSON, owner: Owner) {
        if event.type == "message" { heard(chat,owner: owner,entry: Entry(event["entry"])) }
        else if let id = event.so("id") { heard(chat,owner: owner,gone: [id]) }
    }

    func received(_ chat: String, _ list: [Entry], owner: Owner) {
        guard let b = open(owner) else { return }
        put(b,chat,list)
    }

    private func remove(_ b: Book, _ chat: String, _ ids: [String]) throws {
        for id in ids {
            try b.run("""
                INSERT OR REPLACE INTO messages(chat,id,at,n,mine)
                SELECT chat,id,at,n,mine FROM messages WHERE chat=? AND id=? AND body IS NOT NULL
                """, [chat,id])
        }
    }

    func drop(_ chat: String, _ ids: [String]) {
        guard let b = open() else { return }
        drop(b,chat,ids)
    }

    private func drop(_ b: Book, _ chat: String, _ ids: [String]) {
        revisions[chat,default: 0] += 1
        try? b.transaction { try remove(b, chat, ids) }
        changed()
    }

    func forget(_ chat: String) {
        guard let b = open() else { return }
        forget(b,chat)
    }

    private func forget(_ b: Book, _ chat: String) {
        revisions[chat,default: 0] += 1
        try? b.transaction {
            try b.run("INSERT OR REPLACE INTO messages(chat,id) SELECT chat,id FROM messages WHERE chat=? AND body IS NOT NULL", [chat])
            try b.run("DELETE FROM cuts WHERE chat=?", [chat])
            try b.run("DELETE FROM spans WHERE chat=?", [chat])
            try b.run("DELETE FROM calls WHERE chat=?", [chat])
            try b.run("DELETE FROM callspans WHERE chat=?", [chat])
        }
        changed()
    }

    func clear() {
        guard let b = open() else { return }
        for chat in revisions.keys { revisions[chat,default: 0] += 1 }
        // Deletions must still reach a search reader that was asleep during the clear.
        try? b.transaction {
            try b.run("INSERT OR REPLACE INTO messages(chat,id) SELECT chat,id FROM messages WHERE body IS NOT NULL")
            try b.run("DELETE FROM cuts")
            try b.run("DELETE FROM spans")
            try b.run("DELETE FROM sizes")
            try b.run("DELETE FROM calls")
            try b.run("DELETE FROM callspans")
        }
        try? b.run("VACUUM")
        try? b.run("PRAGMA wal_checkpoint(TRUNCATE)")
        changed()
    }

    func size() -> Int64 { open().map { MediaDisk.bytes($0.dir) } ?? 0 }

    func dimensions(_ url: String, owner: Owner, save: CGSize? = nil) -> CGSize? {
        guard let b = open(owner), !url.isEmpty else { return nil }
        if let save, save.width > 0, save.height > 0 {
            try? b.run("INSERT OR IGNORE INTO sizes VALUES(?,?,?)", [url,Int(save.width),Int(save.height)])
            return save
        }
        var size: CGSize?
        try? b.run("SELECT w,h FROM sizes WHERE url=?", [url]) {
            size = CGSize(width: Int(sqlite3_column_int($0,0)), height: Int(sqlite3_column_int($0,1)))
        }
        return size
    }

    func migrate(_ chat: String, from dir: URL, owner: Owner) {
        guard current() == owner else { return }
        let name = Owner.digest(owner.base + "|" + owner.accountId + "|" + chat)
        let file = dir.appendingPathComponent(name + ".json")
        guard let data = try? Data(contentsOf: file), let rows = JSON.parse(data)?.arrayOrNil,
              let b = open(), b.owner == owner else { return }
        do {
            if frontier(chat) == nil {
                try b.transaction {
                    let missing = try rows.map(Entry.init).filter {
                        try b.number("SELECT EXISTS(SELECT 1 FROM messages WHERE chat=? AND id=?)", [chat,$0.id]) == 0
                    }
                    try write(b,chat,missing,starting: -Int64(missing.count))
                }
                changed()
            }
            try FileManager.default.removeItem(at: file)
        } catch {}
    }

    private func read(_ clause: String, _ args: [Any], ascending: Bool = false) -> [Entry] {
        guard let b = open() else { return [] }
        var rows = [Entry]()
        let order = ascending ? "at,n" : "at DESC,n DESC"
        try? b.run("SELECT body FROM messages WHERE body IS NOT NULL AND chat=? \(clause) ORDER BY \(order) LIMIT ?", args) {
            if let e = entry($0) { rows.append(e) }
        }
        return ascending ? rows : rows.reversed()
    }

    func newest(_ chat: String, _ limit: Int) -> [Entry] { read("", [chat,max(0,limit)]) }
    func before(_ chat: String, _ id: String, _ limit: Int) -> [Entry] {
        read("AND (at,n)<(SELECT at,n FROM messages WHERE chat=? AND id=?)", [chat,chat,id,max(0,limit)])
    }
    func around(_ chat: String, _ id: String, _ limit: Int) -> [Entry] {
        guard limit > 0 else { return [] }
        let above = before(chat,id,limit/2)
        let rest = read("AND (at,n)>=(SELECT at,n FROM messages WHERE chat=? AND id=? AND body IS NOT NULL)",
                        [chat,chat,id,limit-above.count], ascending: true)
        return rest.first?.id == id ? above + rest : []
    }
    func messages(_ ids: [ArchiveID]) -> [ArchiveID: Entry] {
        guard let b = open() else { return [:] }
        var found = [ArchiveID: Entry]()
        for id in ids {
            try? b.run("SELECT body FROM messages WHERE chat=? AND id=?", [id.chat,id.id]) { found[id] = entry($0) }
        }
        return found
    }
    func changes(after stamp: Int64, limit: Int) -> [ArchiveChange] {
        guard let b = open() else { return [] }
        var rows = [ArchiveChange]()
        try? b.run("SELECT chat,id,at,mine,body,stamp FROM messages WHERE stamp>? ORDER BY stamp LIMIT ?", [stamp,max(0,limit)]) { s in
            let text = entry(s,4).map { e in
                ([e.text] + e.attachments.map(\.transcript)).filter { !$0.isEmpty }.joined(separator: "\n")
            }
            rows.append(ArchiveChange(id: ArchiveID(chat: column(s,0), id: column(s,1)), at: When.parse(column(s,2)),
                                      mine: sqlite3_column_int(s,3) != 0, text: text, stamp: sqlite3_column_int64(s,5)))
        }
        return rows
    }
}

extension ChatArchive {
    // Cuts are the server's page boundaries, not guesses based on the dates of local messages.
    // Only the unbroken stretch from the newest page has cuts. A detached tail is still searchable.
    private struct Point: Comparable {
        let at: String
        let n: Int64
        static func < (l: Self, r: Self) -> Bool { (l.at,l.n) < (r.at,r.n) }
        static let start = Self(at: "", n: .min)
        static let end = Self(at: "\u{10ffff}", n: .max)
    }

    private func point(_ b: Book, _ chat: String, _ token: String, message: Bool = false) throws -> Point? {
        var p: Point?
        let table = message ? "messages WHERE chat=? AND id=?" : "cuts WHERE chat=? AND token=?"
        try b.run("SELECT at,n FROM " + table, [chat,token]) { p = Point(at: column($0,0), n: sqlite3_column_int64($0,1)) }
        return p
    }

    // nil: never read. Empty: reached the start.
    func frontier(_ chat: String, checked: String? = nil) -> String? {
        guard let b = open() else { return nil }
        var token: String?
        try? b.run("SELECT cursor,checked FROM spans WHERE chat=?", [chat]) {
            if checked == nil || (sqlite3_column_type($0,1) != SQLITE_NULL && checked == column($0,1)) { token = column($0,0) }
        }
        return token
    }

    func retry(_ chat: String, owner: Owner) {
        guard let b = open(owner) else { return }
        try? b.run("UPDATE spans SET checked=NULL WHERE chat=?", [chat])
    }

    // Only a page we had already checked can be kept current by an uninterrupted feed.
    func advance(_ chat: String, from old: String, to date: String, owner: Owner) {
        guard let b = open(owner) else { return }
        try? b.run("UPDATE spans SET checked=? WHERE chat=? AND checked=?", [date,chat,old])
    }

    func opening(_ chat: String, owner: Owner) -> (History,Bool) {
        var h = History(.null)
        guard let b = open(owner) else { return (h,false) }
        var known = false
        try? b.run("SELECT latest FROM spans WHERE chat=?", [chat]) {
            known = true
            let token = column($0,0)
            if !token.isEmpty { h.older = token }
        }
        if let token = h.older, let p = try? point(b,chat,token) {
            h.entries = read("AND (at,n)>=(?,?)",[chat,p.at,p.n,-1])
        } else { h.entries = newest(chat,150) }
        return (h,known)
    }

    /// The page before `token`, or all of them back to the one with the message `id`, when nothing is missing on the way.
    func cached(_ chat: String, before token: String, owner: Owner, to id: String? = nil) -> History? {
        guard let b = open(owner), let last = frontier(chat), last != token,
              let upper = try? point(b,chat,token) else { return nil }
        var lower = Point.start, under = "<", from = upper
        if let id {
            guard let there = try? point(b,chat,id,message: true), there < upper,
                  last.isEmpty || (try? point(b,chat,last)).map({ $0 <= there }) == true,
                  let many = try? b.number("SELECT count(*) FROM messages WHERE chat=? AND (at,n)>=(?,?) AND (at,n)<(?,?)",
                                           [chat,there.at,there.n,upper.at,upper.n]), many <= 5000 else { return nil }
            from = there
            under = "<="
        }
        var h = History(.null)
        try? b.run("SELECT at,n,token FROM cuts WHERE chat=? AND (at,n)\(under)(?,?) ORDER BY at DESC,n DESC LIMIT 1",
                   [chat,from.at,from.n]) {
            lower = Point(at: column($0,0), n: sqlite3_column_int64($0,1))
            h.older = column($0,2)
        }
        guard h.older != nil || last.isEmpty else { return nil }
        h.entries = read("AND (at,n)>=(?,?) AND (at,n)<(?,?)", [chat,lower.at,lower.n,upper.at,upper.n,-1])
        return h
    }

    @discardableResult
    func page(_ chat: String, _ list: [Entry], before token: String? = nil, older: String?, owner: Owner,
              checked: String? = nil, revision: Int? = nil) -> Bool {
        guard let b = open(owner), revision == nil || revision == self.revision(chat) else { return false }
        let was = frontier(chat)
        let upper: Point
        if let token {
            guard token == was, let p = try? point(b,chat,token) else { return false }
            upper = p
        } else { upper = .end }
        let next = older == token ? "" : older ?? ""
        do {
            try b.transaction {
                let old = try list.first.flatMap { try point(b,chat,$0.id,message: true) }
                let n: Int64
                if token != nil { n = min(old?.n ?? upper.n,upper.n - Int64(list.count)) }
                else if let old { n = old.n }
                // Leave room for pages in a hole, even if every message on either side has the same date.
                else { n = try b.number("SELECT max(n) FROM messages WHERE chat=?", [chat]) + (1 << 32) }
                let lower = next.isEmpty ? Point.start : Point(at: list.first?.at ?? upper.at, n: n)
                let ids = Set(list.map(\.id))
                var gone = [String]()
                try b.run("SELECT id FROM messages WHERE chat=? AND body IS NOT NULL AND (at,n)>=(?,?) AND (at,n)<(?,?)",
                          [chat,lower.at,lower.n,upper.at,upper.n]) {
                    let id = column($0,0)
                    if !ids.contains(id) { gone.append(id) }
                }
                try remove(b,chat,gone)
                try write(b,chat,list,starting: n)
                if token == nil {
                    let edge = try was.flatMap { try point(b,chat,$0) }
                    var overlaps = false
                    try b.run("SELECT highAt,highN FROM spans WHERE chat=?", [chat]) {
                        let high = Point(at: column($0,0),n: sqlite3_column_int64($0,1))
                        overlaps = old != nil && lower <= high && (was == "" || edge.map { $0 < lower } == true)
                    }
                    let extend = !overlaps || next.isEmpty
                    if extend { try b.run("DELETE FROM cuts WHERE chat=?", [chat]) }
                    else { try b.run("DELETE FROM cuts WHERE chat=? AND (at,n)>=(?,?)", [chat,lower.at,lower.n]) }
                    try b.run("INSERT OR REPLACE INTO spans(chat,cursor,latest,highAt,highN) VALUES(?,?,?,?,?)",
                              [chat,extend ? next : (was ?? next),next,list.last?.at ?? "",n + Int64(list.count) - 1])
                } else { try b.run("UPDATE spans SET cursor=? WHERE chat=?", [next,chat]) }
                if !next.isEmpty {
                    try b.run("INSERT OR REPLACE INTO cuts VALUES(?,?,?,?)", [chat,next,lower.at,lower.n])
                }
                if let checked { try b.run("UPDATE spans SET checked=? WHERE chat=?", [checked,chat]) }
            }
            revisions[chat,default: 0] += 1
            changed()
            return true
        } catch { return false }
    }
}

// The calls of a chat (Chat/ChatCalls.swift), in a table of their own: the messages' pages and the search know nothing of them.
extension ChatArchive {
    private func put(_ b: Book, _ chat: String, _ c: ChatCall) throws {
        guard !c.ringid.isEmpty, !c.at.isEmpty else { return }
        try b.run("""
            INSERT INTO calls(chat,ringid,at,body) VALUES(?,?,?,?)
            ON CONFLICT(chat,ringid) DO UPDATE SET at=excluded.at,body=excluded.body
            """, [chat,c.ringid,c.at,c.json.text])
    }

    /// Those placed from `from` on, oldest first.
    func calls(_ chat: String, from: String = "", owner: Owner) -> [ChatCall] {
        guard let b = open(owner) else { return [] }
        var list = [ChatCall]()
        try? b.run("SELECT body FROM calls WHERE chat=? AND at>=? ORDER BY at,ringid", [chat,from]) {
            if let j = JSON.parse(column($0,0)) { list.append(ChatCall(j)) }
        }
        return list
    }

    /// The ones Beetle has of a stretch of time take the place of what was here of it. Without `until`: up to now.
    func calls(_ chat: String, are list: [ChatCall], from: String, until: String? = nil, owner: Owner) {
        guard let b = open(owner) else { return }
        let ids = Set(list.map(\.ringid))
        try? b.transaction {
            var gone = [String]()
            try b.run("SELECT ringid FROM calls WHERE chat=? AND at>=? AND at<?", [chat,from,until ?? "\u{10ffff}"]) {
                let id = column($0,0)
                if !ids.contains(id) { gone.append(id) }
            }
            for id in gone { try b.run("DELETE FROM calls WHERE chat=? AND ringid=?", [chat,id]) }
            for c in list { try put(b,chat,c) }
            if from.isEmpty { try b.run("INSERT OR IGNORE INTO callspans VALUES(?)", [chat]) }
        }
    }

    /// One the feed told of.
    func call(_ chat: String, _ c: ChatCall, owner: Owner) {
        guard let b = open(owner) else { return }
        try? put(b,chat,c)
    }

    /// Whether all there were of the chat have been read once.
    func allCalls(_ chat: String) -> Bool {
        guard let b = open() else { return true }
        return (try? b.number("SELECT EXISTS(SELECT 1 FROM callspans WHERE chat=?)", [chat])) != 0
    }

    /// What Beetle said of one that was opened, for when it can't be asked. `is`: what it says now, null when it says no more.
    func past(_ chat: String, _ ringid: String, owner: Owner, is now: JSON? = nil) -> JSON? {
        guard let b = open(owner) else { return nil }
        if let now { try? b.run("UPDATE calls SET past=? WHERE chat=? AND ringid=?", [now.isObject ? now.text : "",chat,ringid]); return now }
        var j: JSON?
        try? b.run("SELECT past FROM calls WHERE chat=? AND ringid=?", [chat,ringid]) { j = JSON.parse(column($0,0)) }
        return j?.isObject == true ? j : nil
    }
}
