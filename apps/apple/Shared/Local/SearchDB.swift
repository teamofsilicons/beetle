import Foundation
import SQLite3

/// What SQLite answered when something did not go.
struct SearchTrouble: Error {
    var code: Int32
    /// The file itself is no good: only making it again helps.
    var broken: Bool { code & 0xff == SQLITE_CORRUPT || code & 0xff == SQLITE_NOTADB }
}

/// One connection to the file of the search. Whoever holds it uses it from one place at a time.
final class SearchDB {
    private var db: OpaquePointer?
    private var ready: [String: OpaquePointer] = [:]

    init(_ file: URL) throws {
        var flags = SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX
        #if os(iOS)
        flags |= SQLITE_OPEN_FILEPROTECTION_COMPLETEUNTILFIRSTUSERAUTHENTICATION
        #endif
        let code = sqlite3_open_v2(file.path, &db, flags, nil)
        // (Closed by `deinit`, which runs for one that never opened too.)
        guard code == SQLITE_OK else { throw SearchTrouble(code: code) }
        sqlite3_busy_timeout(db, 3000)
        // Asked every so often while something is looked for: whoever wanted it may be gone.
        sqlite3_progress_handler(db, 2000, { _ in Task.isCancelled ? 1 : 0 }, nil)
        try rows("PRAGMA journal_mode = WAL") { _ in }
        try run("PRAGMA synchronous = NORMAL")
    }

    deinit {
        ready.values.forEach { sqlite3_finalize($0) }
        sqlite3_close_v2(db)
    }

    /// Several statements at once, without values.
    func make(_ sql: String) throws {
        let code = sqlite3_exec(db, sql, nil, nil, nil)
        if code != SQLITE_OK { throw SearchTrouble(code: code) }
    }

    func run(_ sql: String, _ values: Any?...) throws { try step(sql, values) { _ in } }
    func rows(_ sql: String, _ values: Any?..., each: (Row) throws -> Void) throws { try step(sql, values, each) }
    func one(_ sql: String, _ values: Any?...) throws -> Int64? {
        var out: Int64?
        try step(sql, values) { out = $0.int(0) }
        return out
    }

    /// All of it or nothing.
    func whole(_ work: () throws -> Void) throws {
        try run("BEGIN IMMEDIATE")
        do { try work(); try run("COMMIT") } catch { try? make("ROLLBACK"); throw error }
    }

    struct Row {
        fileprivate let s: OpaquePointer
        func int(_ i: Int32) -> Int64 { sqlite3_column_int64(s, i) }
        func double(_ i: Int32) -> Double { sqlite3_column_double(s, i) }
        func text(_ i: Int32) -> String { sqlite3_column_text(s, i).map { String(cString: $0) } ?? "" }
    }

    private func step(_ sql: String, _ values: [Any?], _ each: (Row) throws -> Void) throws {
        let s: OpaquePointer
        if let have = ready[sql] { s = have } else {
            var made: OpaquePointer?
            let code = sqlite3_prepare_v2(db, sql, -1, &made, nil)
            guard code == SQLITE_OK, let made else { throw SearchTrouble(code: code) }
            ready[sql] = made
            s = made
        }
        defer { sqlite3_reset(s); sqlite3_clear_bindings(s) }
        for (i, v) in values.enumerated() {
            let n = Int32(i + 1)
            switch v {
            case let v as Int64: sqlite3_bind_int64(s, n, v)
            case let v as Int: sqlite3_bind_int64(s, n, Int64(v))
            case let v as Double: sqlite3_bind_double(s, n, v)
            case let v as String: sqlite3_bind_text(s, n, v, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self))
            default: sqlite3_bind_null(s, n)
            }
        }
        while true {
            let code = sqlite3_step(s)
            if code == SQLITE_ROW { try each(Row(s: s)) } else if code == SQLITE_DONE { return } else { throw SearchTrouble(code: code) }
        }
    }
}
