import Foundation

/// Files on this Mac, for a silicon allowed them. Where a path really leads is looked at first, and
/// what is opened is opened without following any link, so nothing changes in between.
struct FileJobs: Sendable {
    /// Beetle's own places, and the Keychain's.
    var closed: [String]

    struct No: LocalizedError {
        var what: String
        var refused = false
        var errorDescription: String? { what }
    }

    private static let noFollowAny: Int32 = 0x2000_0000

    /// The real path, if it may be used at all.
    func place(_ p: String) throws -> String {
        guard !p.contains("\0") else { throw No(what: "That is not a path.") }
        let r = Paths.real(p)
        if Paths.inside(r, closed.map(Paths.real)) { throw No(what: "Beetle’s own files are out of reach.", refused: true) }
        return r
    }

    /// Stands in for `writing outside the folders`: also what a link inside them leads to.
    static func fits(_ real: String, _ folders: [String]?) -> Bool { folders.map { Paths.inside(real, $0) } ?? true }

    func list(_ p: String, all: Bool) throws -> JSON {
        let r = try place(p)
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: r, isDirectory: &isDir) else { throw No(what: "There is nothing at \(Paths.short(r)).") }
        if !isDir.boolValue { return ["path": .string(r), "entries": .array([entry(r)])] }
        let fd = Darwin.open(r, O_RDONLY | O_DIRECTORY | Self.noFollowAny | O_CLOEXEC | O_NONBLOCK)
        if fd >= 0 { defer { close(fd) }; try stay(fd) }
        let names: [String]
        do { names = try FileManager.default.contentsOfDirectory(atPath: r) } catch { throw No(what: "That folder could not be read: \(error.localizedDescription)") }
        let shown = names.filter { all || !$0.hasPrefix(".") }.sorted { $0.localizedStandardCompare($1) == .orderedAscending }
        return JSON.of(["path": r, "entries": JSON.array(shown.prefix(2000).map { entry(r == "/" ? "/" + $0 : r + "/" + $0) }), "more": shown.count > 2000 ? shown.count - 2000 : nil])
    }

    private func entry(_ p: String) -> JSON {
        let a = try? FileManager.default.attributesOfItem(atPath: p)
        let type = a?[.type] as? FileAttributeType
        return JSON.of(["name": (p as NSString).lastPathComponent, "folder": type == .typeDirectory, "link": type == .typeSymbolicLink ? true : nil,
                        "size": (a?[.size] as? NSNumber)?.intValue, "at": (a?[.modificationDate] as? Date).map { ISO8601DateFormatter().string(from: $0) }])
    }

    /// Open, read or write, on the real path only.
    func open(_ real: String, _ flags: Int32, make: Bool = false) throws -> FileHandle {
        if make { try? FileManager.default.createDirectory(atPath: (real as NSString).deletingLastPathComponent, withIntermediateDirectories: true) }
        let fd = Darwin.open(real, flags | Self.noFollowAny | O_CLOEXEC | O_NONBLOCK, 0o644)
        guard fd >= 0 else { throw No(what: "\(Paths.short(real)): \(String(cString: strerror(errno))).") }
        var st = stat()
        guard fstat(fd, &st) == 0, st.st_mode & S_IFMT == S_IFREG else { close(fd); throw No(what: "\(Paths.short(real)) is not a file.") }
        do { try stay(fd) } catch { close(fd); throw error }
        return FileHandle(fileDescriptor: fd, closeOnDealloc: true)
    }

    /// Once more on what was really opened, by the name the system has for it, whatever way led there.
    private func stay(_ fd: Int32) throws {
        var at = [CChar](repeating: 0, count: Int(MAXPATHLEN))
        guard fcntl(fd, F_GETPATH, &at) == 0, !Paths.inside(Paths.plain(String(cString: at)), closed.map(Paths.real)) else { throw No(what: "Beetle’s own files are out of reach.", refused: true) }
    }

    /// Whether macOS lets Beetle at this place, or at the folder a new file would go into: 0, or its error. EPERM is
    /// macOS's own no. The first time, macOS asks the person here, and this waits for their answer.
    static func reach(_ real: String) -> Int32 {
        var at = real, st = stat()
        while lstat(at, &st) != 0 {
            guard errno == ENOENT, at.count > 1 else { return errno }
            at = (at as NSString).deletingLastPathComponent
        }
        guard [S_IFREG, S_IFDIR].contains(st.st_mode & S_IFMT) else { return 0 }
        let fd = Darwin.open(at, O_RDONLY | noFollowAny | O_CLOEXEC | O_NONBLOCK)
        guard fd >= 0 else { return errno }
        defer { close(fd) }
        guard st.st_mode & S_IFMT == S_IFDIR, let d = fdopendir(dup(fd)) else { return 0 }
        defer { closedir(d) }
        errno = 0
        return readdir(d) == nil ? errno : 0
    }

    func size(_ f: FileHandle) -> Int { var st = stat(); return fstat(f.fileDescriptor, &st) == 0 ? Int(st.st_size) : 0 }

    func read(_ p: String, from: Int, length: Int) throws -> JSON {
        let r = try place(p)
        let f = try open(r, O_RDONLY)
        let total = size(f)
        try f.seek(toOffset: UInt64(max(0, min(from, total))))
        let d = try f.read(upToCount: length) ?? Data()
        let whole = from + d.count >= total ? d.count : Tape.whole(d)
        let bytes = d.prefix(whole)
        if let t = String(data: bytes, encoding: .utf8), !t.contains("\0") { return JSON.of(["path": r, "size": total, "from": from, "next": from + bytes.count, "text": t]) }
        return JSON.of(["path": r, "size": total, "from": from, "next": from + d.count, "base64": d.base64EncodedString()])
    }

    func write(_ real: String, text: String, append: Bool) throws -> JSON {
        let f = try open(real, O_WRONLY | O_CREAT | (append ? O_APPEND : 0), make: true)
        if !append { try f.truncate(atOffset: 0) }
        try f.write(contentsOf: Data(text.utf8))
        return JSON.of(["path": real, "size": size(f)])
    }
}
