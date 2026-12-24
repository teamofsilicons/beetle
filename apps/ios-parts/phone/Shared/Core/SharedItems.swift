import Foundation

/// What the share sheet handed Beetle: words and files. The share extension copies the files into
/// the app group and leaves this beside them; the app takes it from there (`SharedBox.take()`), and
/// it waits in `Sharing` until it is in a chat's composer.
struct SharedItems: Hashable, Sendable {
    struct File: Hashable, Sendable {
        /// The file's name inside the box's folder.
        var stored: String
        /// What it was called where it came from.
        var name: String
        var mime: String

        var url: URL { SharedBox.dir.appendingPathComponent(stored) }
    }

    var text: String?
    var files: [File] = []
    /// The chat it was shared to (a suggested conversation in the share sheet), if one was picked there.
    var key: String?

    var isEmpty: Bool { (text ?? "").isBlank && files.isEmpty }

    init(text: String? = nil, files: [File] = [], key: String? = nil) {
        self.text = text; self.files = files; self.key = key
    }

    init(_ j: JSON) {
        text = j.so("text"); key = j.so("key")
        files = j.list("files") { File(stored: $0.s("stored"), name: $0.s("name"), mime: $0.s("mime")) }
    }

    var json: JSON {
        .of(["text": text, "key": key,
             "files": JSON.array(files.map { .of(["stored": $0.stored, "name": $0.name, "mime": $0.mime]) })])
    }
}

/// The folder in the app group where shared things wait for the app.
enum SharedBox {
    static var dir: URL {
        let base = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: Config.group) ?? FileManager.default.temporaryDirectory
        let d = base.appendingPathComponent("shared", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }

    private static var manifest: URL { dir.appendingPathComponent("items.json") }

    /// Replaces whatever waited.
    static func save(_ items: SharedItems) {
        try? items.json.data.write(to: manifest, options: .atomic)
    }

    /// What waits, without taking it.
    static func peek() -> SharedItems? {
        guard let d = try? Data(contentsOf: manifest), let j = JSON.parse(d) else { return nil }
        let items = SharedItems(j)
        return items.isEmpty ? nil : items
    }

    /// What waits; the files stay until `clear()`.
    static func take() -> SharedItems? {
        let items = peek()
        try? FileManager.default.removeItem(at: manifest)
        return items
    }

    /// Once everything shared is in a chat (or dropped): the files go.
    static func clear() {
        for f in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? [] { try? FileManager.default.removeItem(at: f) }
    }
}
