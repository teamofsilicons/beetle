import Foundation

/// What something printed: its last 2 MB in memory, by how many bytes came before, and all of it in
/// a file on this Mac. Positions count the text's own UTF-8 bytes, and it only ever holds whole
/// characters, so a piece sent off never begins or ends in the middle of one.
final class Tape: @unchecked Sendable {
    static let most = 2 << 20
    /// The file keeps at least this much of the end; what is older goes, nothing is refused.
    static let fileMost = 64 << 20

    private let lock = NSLock()
    private var bytes = Data()
    private var from = 0
    private var part = Data()       // the beginning of a character whose rest hasn't come
    private var file: FileHandle?
    private var fileURL: URL?
    private var written = 0

    init(file: URL? = nil) {
        guard let file else { return }
        FileManager.default.createFile(atPath: file.path, contents: nil, attributes: [.posixPermissions: 0o600])
        self.file = try? FileHandle(forWritingTo: file)
        fileURL = file
    }

    var start: Int { lock.withLock { from } }
    var end: Int { lock.withLock { from + bytes.count } }

    /// Takes what came. Bytes that are no text become �, as any terminal shows them.
    @discardableResult
    func add(_ raw: Data) -> String {
        lock.lock(); defer { lock.unlock() }
        part.append(raw)
        let whole = Self.whole(part)
        guard whole > 0 else { return "" }
        let text = String(decoding: part.prefix(whole), as: UTF8.self)
        part = Data(part.dropFirst(whole))
        put(Data(text.utf8))
        return text
    }

    /// Nothing more comes: half a character left over is shown as what it is.
    func finish() {
        lock.lock(); defer { lock.unlock() }
        if !part.isEmpty { put(Data(String(decoding: part, as: UTF8.self).utf8)); part = Data() }
        try? file?.close()
        file = nil
    }

    private func put(_ d: Data) {
        bytes.append(d)
        if bytes.count > Self.most + (256 << 10) {
            var cut = bytes.count - Self.most
            // Never inside a character.
            while cut < bytes.count, bytes[bytes.startIndex + cut] & 0xC0 == 0x80 { cut += 1 }
            bytes = Data(bytes.dropFirst(cut))
            from += cut
        }
        guard let file else { return }
        try? file.write(contentsOf: d)
        written += d.count
        if written > Self.fileMost, let fileURL {
            try? file.close()
            let old = fileURL.appendingPathExtension("1")
            try? FileManager.default.removeItem(at: old)
            try? FileManager.default.moveItem(at: fileURL, to: old)
            FileManager.default.createFile(atPath: fileURL.path, contents: nil, attributes: [.posixPermissions: 0o600])
            self.file = try? FileHandle(forWritingTo: fileURL)
            written = 0
        }
    }

    /// At most `max` bytes from `at` on. `at` comes back later than asked for where that part is gone.
    func read(_ at: Int, max: Int = 256 << 10) -> (at: Int, text: String, next: Int) {
        lock.lock(); defer { lock.unlock() }
        let s = Swift.max(from, Swift.min(at, from + bytes.count))
        var n = Swift.min(max, from + bytes.count - s)
        let b = bytes.startIndex + (s - from)
        while n > 0, b + n < bytes.endIndex, bytes[b + n] & 0xC0 == 0x80 { n -= 1 }
        return (s, String(decoding: bytes[b..<(b + n)], as: UTF8.self), s + n)
    }

    /// The end of it, colours and movements taken out.
    func tail(_ max: Int = 4000) -> String { Plain.text(read(Swift.max(0, end - max), max: max).text) }

    /// How many of these bytes are whole characters: all but a character still coming in.
    static func whole(_ d: Data) -> Int {
        let n = d.count
        for back in 1...3 where back <= n {
            let b = d[d.startIndex + n - back]
            if b & 0xC0 == 0x80 { continue }
            let need = b >= 0xF0 && b < 0xF8 ? 4 : b >= 0xE0 && b < 0xF0 ? 3 : b >= 0xC0 && b < 0xE0 ? 2 : 1
            return need > back ? n - back : n
        }
        return n
    }
}

/// What a terminal printed as plain lines.
enum Plain {
    private static let codes = try! NSRegularExpression(pattern: "\u{1B}(?:\\[[0-?]*[ -/]*[@-~]|\\][^\u{07}\u{1B}]*(?:\u{07}|\u{1B}\\\\)?|[PX^_][^\u{1B}]*(?:\u{1B}\\\\)?|[()*+][0-9A-Za-z]|[ -~])")

    static func text(_ s: String) -> String {
        let bare = codes.stringByReplacingMatches(in: s, range: NSRange(location: 0, length: (s as NSString).length), withTemplate: "")
        return bare.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n").map { line in
            // A line drawn over itself (a progress bar): what it said last.
            let parts = line.components(separatedBy: "\r").filter { !$0.isEmpty }
            return (parts.last ?? "").filter { $0 == "\t" || $0 >= " " }
        }.joined(separator: "\n")
    }

    /// The last line with something on it.
    static func last(_ s: String) -> String {
        text(s).components(separatedBy: "\n").last { !$0.trimmingCharacters(in: .whitespaces).isEmpty }?.trimmingCharacters(in: .whitespaces) ?? ""
    }
}

/// Keys by name, as a silicon sends them, in the bytes a terminal sends for them.
enum Keys {
    static func bytes(_ name: String) -> String? {
        let esc = "\u{1B}"
        switch name.lowercased() {
        case "enter", "return": return "\r"
        case "tab": return "\t"
        case "shift-tab": return esc + "[Z"
        case "esc", "escape": return esc
        case "backspace": return "\u{7F}"
        case "delete": return esc + "[3~"
        case "insert": return esc + "[2~"
        case "space": return " "
        case "up": return esc + "[A"
        case "down": return esc + "[B"
        case "right": return esc + "[C"
        case "left": return esc + "[D"
        case "home": return esc + "[H"
        case "end": return esc + "[F"
        case "page-up": return esc + "[5~"
        case "page-down": return esc + "[6~"
        case "ctrl-space": return "\0"
        default: break
        }
        if name.lowercased().hasPrefix("f"), let n = Int(name.dropFirst()), (1...12).contains(n) {
            return esc + ["OP", "OQ", "OR", "OS", "[15~", "[17~", "[18~", "[19~", "[20~", "[21~", "[23~", "[24~"][n - 1]
        }
        if name.lowercased().hasPrefix("ctrl-"), name.count == 6, let c = name.uppercased().unicodeScalars.last, (0x40...0x5F).contains(c.value) {
            return String(UnicodeScalar(UInt8(c.value - 0x40)))
        }
        if name.lowercased().hasPrefix("alt-"), name.count == 5 { return esc + String(name.last!) }
        return nil
    }
}
