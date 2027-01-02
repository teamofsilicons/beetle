import Foundation

/// What the share sheet handed Beetle: words and files. The share extension copies the files into
/// the app group, each share in a folder of its own, and leaves this beside them; the app takes
/// every share that waits (`SharedBox.takeAll`), moving the files into its own storage as it does,
/// and puts them in a chat's composer (`Sharing`).
struct SharedItems: Hashable, Sendable {
    struct File: Hashable, Sendable {
        /// The file's name inside its share's folder.
        var stored: String
        /// What it was called where it came from.
        var name: String
        var mime: String
        /// Where it is once the app has taken it into its own storage (a file address).
        var at: String?

        init(stored: String, name: String, mime: String, at: String? = nil) {
            self.stored = stored; self.name = name; self.mime = mime; self.at = at
        }

        var url: URL { at.flatMap(URL.init(string:)) ?? SharedBox.dir.appendingPathComponent(stored) }
    }

    var text: String?
    var files: [File] = []
    /// The chat it was shared to (a suggested conversation in the share sheet), if one was picked there.
    var key: String?
    /// The account that chat is in, when it was picked there.
    var account: String?

    var isEmpty: Bool { (text ?? "").isBlank && files.isEmpty }

    init(text: String? = nil, files: [File] = [], key: String? = nil, account: String? = nil) {
        self.text = text; self.files = files; self.key = key; self.account = account
    }

    init(_ j: JSON) {
        text = j.so("text"); key = j.so("key"); account = j.so("account")
        files = j.list("files") { File(stored: $0.s("stored"), name: $0.s("name"), mime: $0.s("mime")) }
    }

    var json: JSON {
        .of(["text": text, "key": key, "account": account,
             "files": JSON.array(files.map { .of(["stored": $0.stored, "name": $0.name, "mime": $0.mime]) })])
    }

    /// This and what was shared after it, as one: the words of both (none twice), the files of both,
    /// and the chat the later one names when it names one.
    func adding(_ later: SharedItems) -> SharedItems {
        var lines: [String] = []
        for t in [text, later.text].compactMap({ $0?.trimmingCharacters(in: .whitespacesAndNewlines) }) where !t.isEmpty && !lines.contains(t) { lines.append(t) }
        var all = files
        for f in later.files where !all.contains(f) { all.append(f) }
        return SharedItems(text: lines.isEmpty ? nil : lines.joined(separator: "\n"), files: all, key: later.key ?? key, account: later.key == nil ? account : later.account)
    }
}

/// The folder in the app group where shared things wait for the app. Every share has a folder of
/// its own in it (`<when>-<id>/`), holding its files and, written last, `items.json`: a folder
/// without one is a share still being written (or one that never finished). Nothing here is ever
/// cleared by a later share: only the app takes things out.
enum SharedBox {
    private static let manifest = "items.json"

    /// Where the box is; `under` puts it somewhere else (tests).
    static var under: URL?

    static var dir: URL {
        let base = under ?? FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Config.group) ?? FileManager.default.temporaryDirectory
        let d = base.appendingPathComponent("shared", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    /// A new share's folder. Named so that folders sort oldest first.
    static func open(now: Date = Date()) -> URL {
        let name = String(format: "%014.0f", now.timeIntervalSince1970 * 1000) + "-" + UUID().uuidString.lowercased().prefix(8)
        let d = dir.appendingPathComponent(name, isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    /// The share in `folder` is whole: from now on the app can take it.
    @discardableResult
    static func save(_ items: SharedItems, in folder: URL) -> Bool {
        do { try items.json.data.write(to: folder.appendingPathComponent(manifest), options: .atomic); return true } catch { return false }
    }

    /// A share's folder, given up on (nothing in it was worth keeping).
    static func discard(_ folder: URL) { try? FileManager.default.removeItem(at: folder) }

    static func clear() { try? FileManager.default.removeItem(at: dir) }

    private static func folders() -> [URL] {
        let all = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isDirectoryKey])) ?? []
        return all.filter { (try? $0.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) == true }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }
    }

    /// How many whole shares wait.
    static var waiting: Int {
        folders().filter { FileManager.default.fileExists(atPath: $0.appendingPathComponent(manifest).path) }.count
    }

    /// Every share that waits, oldest first, taken out of the box. `keep` is handed each file
    /// (where it is now, and what it is called) and answers where it has put it: from then on the
    /// file is the app's own, and nothing depends on the box or on the app it came from. A file it
    /// could not keep is left out.
    static func takeAll(keep: (URL, String) -> URL?) -> [SharedItems] {
        let fm = FileManager.default
        var out: [SharedItems] = []
        // A share from before each had a folder of its own: its manifest and files lie in the box itself.
        let loose = dir.appendingPathComponent(manifest)
        if let d = try? Data(contentsOf: loose), let j = JSON.parse(d) {
            let got = taken(SharedItems(j), from: dir, keep: keep)
            try? fm.removeItem(at: loose)
            if !got.isEmpty { out.append(got) }
        }
        // Loose files nothing names any more (left by a share that was never taken, long ago): gone.
        for f in (try? fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.isDirectoryKey, .contentModificationDateKey])) ?? [] {
            let v = try? f.resourceValues(forKeys: [.isDirectoryKey, .contentModificationDateKey])
            if v?.isDirectory != true, Date().timeIntervalSince(v?.contentModificationDate ?? .distantPast) > 600 { try? fm.removeItem(at: f) }
        }
        for folder in folders() {
            guard let d = try? Data(contentsOf: folder.appendingPathComponent(manifest)), let j = JSON.parse(d) else {
                // Never finished: gone once it is plainly not being written any more.
                let made = (try? folder.resourceValues(forKeys: [.creationDateKey]).creationDate) ?? .distantPast
                if Date().timeIntervalSince(made) > 600 { try? fm.removeItem(at: folder) }
                continue
            }
            let got = taken(SharedItems(j), from: folder, keep: keep)
            try? fm.removeItem(at: folder)
            if !got.isEmpty { out.append(got) }
        }
        return out
    }

    private static func taken(_ items: SharedItems, from folder: URL, keep: (URL, String) -> URL?) -> SharedItems {
        var got = items
        got.files = items.files.compactMap { f -> SharedItems.File? in
            // (Only a plain name: never a way out of the share's own folder.)
            let name = (f.stored as NSString).lastPathComponent
            guard !name.isEmpty, name != manifest else { return nil }
            let from = folder.appendingPathComponent(name)
            guard FileManager.default.fileExists(atPath: from.path), let to = keep(from, f.name) else { return nil }
            try? FileManager.default.removeItem(at: from)
            return SharedItems.File(stored: name, name: f.name, mime: f.mime, at: to.absoluteString)
        }
        return got
    }
}
