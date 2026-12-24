import UIKit
import UniformTypeIdentifiers

/// Reading what was shared out of the share sheet's item providers: every kind another app hands
/// over (pictures, videos, sounds, documents, archives, contacts, links, words), each read the first
/// way that works, and its bytes copied into the share's own folder while the system still lends them.
enum ShareGather {
    static func gather(_ providers: [NSItemProvider], words said: [String], key: String?, into folder: URL) async -> SharedItems {
        var text = said
        var files: [SharedItems.File] = []
        for p in providers {
            switch kind(of: p.registeredTypeIdentifiers.compactMap { UTType($0) }, name: p.suggestedName) {
            case .file:
                if let f = await file(p, index: files.count, into: folder) { files.append(f) }
                // Nothing of it could be read as a file: its words or its link, if it has any.
                else if let s = await words(of: p) { text.append(s) }
            case .link:
                if let u = await item(p, UTType.url) as? URL {
                    if u.isFileURL { if let f = copy(u, name: u.lastPathComponent, type: UTType(filenameExtension: u.pathExtension), index: files.count, into: folder) { files.append(f) } }
                    else { text.append(u.absoluteString) }
                } else if let s = await words(of: p) { text.append(s) }
            case .words:
                if let s = await words(of: p) { text.append(s) }
            case .nothing: break
            }
        }
        return SharedItems(text: joined(text), files: files, key: key?.isEmpty == false ? key : nil)
    }

    /// The words of a share on their lines, none twice.
    static func joined(_ text: [String]) -> String? {
        var seen: [String] = []
        for t in text.map({ $0.trimmingCharacters(in: .whitespacesAndNewlines) }) where !t.isEmpty && !seen.contains(t) { seen.append(t) }
        let all = seen.joined(separator: "\n")
        return all.isEmpty ? nil : all
    }

    enum Kind { case file, link, words, nothing }

    /// What a shared thing is, from the types its app says it can be read as. A file on the phone,
    /// or anything with bytes of its own (a picture, a video, a document, a contact card), is a file;
    /// a web address is a link; plain words are words. A page shared with its text is a link first.
    static func kind(of types: [UTType], name: String? = nil) -> Kind {
        func any(_ t: UTType) -> Bool { types.contains { $0.conforms(to: t) } }
        if any(.fileURL) { return .file }
        for t in [UTType.image, .movie, .audio, .pdf, .archive, .vCard, .calendarEvent, .spreadsheet, .presentation, .font, .threeDContent] where any(t) { return .file }
        if any(.url) { return .link }
        // CSV, Markdown and named text documents may offer just a text representation.
        if any(.commaSeparatedText) || any(.tabSeparatedText) { return .file }
        if any(.plainText) {
            if let name, !(name as NSString).pathExtension.isEmpty { return .file }
            return .words
        }
        // Written words in another dress (rich text, a web page's markup) with no plain form: the file.
        if any(.data) || any(.content) || any(.directory) { return .file }
        return types.isEmpty ? .nothing : .file
    }

    private static func item(_ p: NSItemProvider, _ type: UTType) async -> NSSecureCoding? {
        guard p.hasItemConformingToTypeIdentifier(type.identifier) else { return nil }
        return await withCheckedContinuation { c in
            p.loadItem(forTypeIdentifier: type.identifier, options: nil) { value, _ in c.resume(returning: value) }
        }
    }

    /// A provider's words: its plain text, or the address of its link.
    private static func words(of p: NSItemProvider) async -> String? {
        if let v = await item(p, UTType.plainText) {
            if let s = v as? String { return s }
            if let s = v as? NSAttributedString { return s.string }
            if let d = v as? Data, let s = String(data: d, encoding: .utf8) { return s }
            if let u = v as? URL { return u.isFileURL ? (try? String(contentsOf: u, encoding: .utf8)) : u.absoluteString }
        }
        if let u = await item(p, UTType.url) as? URL, !u.isFileURL { return u.absoluteString }
        return nil
    }

    /// The type to read a provider's file as: a picture, video or sound first, then whatever else it
    /// has bytes for.
    static func fileType(_ types: [UTType]) -> UTType? {
        types.first { $0.conforms(to: .image) || $0.conforms(to: .movie) || $0.conforms(to: .audio) }
            ?? types.first { !$0.conforms(to: .url) && !$0.conforms(to: .plainText) && ($0.conforms(to: .data) || $0.conforms(to: .directory)) }
            ?? types.first { !$0.conforms(to: .url) && $0.conforms(to: .data) }
    }

    /// The provider's file, copied into the share's folder. Tried in turn: the file itself where
    /// the app lends one, its bytes, then whatever the app hands over when simply asked.
    private static func file(_ p: NSItemProvider, index: Int, into folder: URL) async -> SharedItems.File? {
        let known = p.registeredTypeIdentifiers.compactMap { UTType($0) }
        let suggested = p.suggestedName.flatMap { $0.isEmpty ? nil : $0 }
        // A file on the phone (Files, another app's document): its own address says its name and kind.
        if let u = await item(p, UTType.fileURL) as? URL, u.isFileURL,
           let f = copy(u, name: suggested ?? u.lastPathComponent, type: UTType(filenameExtension: u.pathExtension), index: index, into: folder) { return f }
        guard let type = fileType(known) else { return nil }
        // The file where it lies, when its app lets it be read there: it has its real name.
        let there: SharedItems.File? = await withCheckedContinuation { c in
            p.loadInPlaceFileRepresentation(forTypeIdentifier: type.identifier) { url, _, _ in
                guard let url else { c.resume(returning: nil); return }
                c.resume(returning: copy(url, name: suggested ?? url.lastPathComponent, type: UTType(filenameExtension: url.pathExtension) ?? type, index: index, into: folder))
            }
        }
        if let there { return there }
        let lent: SharedItems.File? = await withCheckedContinuation { c in
            p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url else { c.resume(returning: nil); return }
                c.resume(returning: copy(url, name: suggested ?? url.lastPathComponent, type: UTType(filenameExtension: url.pathExtension) ?? type, index: index, into: folder))
            }
        }
        if let lent { return lent }
        let bytes: Data? = await withCheckedContinuation { c in
            p.loadDataRepresentation(forTypeIdentifier: type.identifier) { data, _ in c.resume(returning: data) }
        }
        if let bytes, !bytes.isEmpty { return write(bytes, name: suggested, type: type, index: index, into: folder) }
        switch await item(p, type) {
        case let u as URL where u.isFileURL: return copy(u, name: suggested ?? u.lastPathComponent, type: UTType(filenameExtension: u.pathExtension) ?? type, index: index, into: folder)
        case let d as Data where !d.isEmpty: return write(d, name: suggested, type: type, index: index, into: folder)
        case let i as UIImage: return i.jpegData(compressionQuality: 0.92).flatMap { write($0, name: suggested, type: .jpeg, index: index, into: folder) }
        default: return nil
        }
    }

    private static func stored(_ ext: String, _ index: Int) -> String {
        "\(UUID().uuidString.lowercased().prefix(12))-\(index)" + (ext.isEmpty ? "" : ".\(ext)")
    }

    /// What a file is called in the chat: its own name, with its ending when it has none.
    static func shown(_ name: String?, ext: String, type: UTType?) -> String {
        var shown = (name ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        // (A name that starts with a dot is the system's own for a copy it lent, not the file's.)
        if shown.isEmpty || shown.hasPrefix(".") {
            if type?.conforms(to: .image) == true { shown = "Photo" } else if type?.conforms(to: .movie) == true { shown = "Video" }
            else if type?.conforms(to: .audio) == true { shown = "Audio" } else { shown = "File" }
        }
        // (An ending the system knows stays as it is; "Notes v1.2" has none.)
        let has = (shown as NSString).pathExtension
        if !ext.isEmpty && has.lowercased() != ext.lowercased() && (has.isEmpty || UTType(filenameExtension: has)?.isDeclared != true) { shown += ".\(ext)" }
        return shown
    }

    static func write(_ data: Data, name: String?, type: UTType?, index: Int, into folder: URL) -> SharedItems.File? {
        let ext = (name.map { ($0 as NSString).pathExtension }).flatMap { $0.isEmpty ? nil : $0 } ?? type?.preferredFilenameExtension ?? ""
        let stored = stored(ext, index)
        do { try data.write(to: folder.appendingPathComponent(stored), options: .atomic) } catch { return nil }
        return SharedItems.File(stored: stored, name: shown(name, ext: ext, type: type), mime: mime(ext, type))
    }

    private static func mime(_ ext: String, _ type: UTType?) -> String {
        UTType(filenameExtension: ext)?.preferredMIMEType ?? type?.preferredMIMEType ?? "application/octet-stream"
    }

    static func copy(_ url: URL, name: String, type: UTType?, index: Int, into folder: URL) -> SharedItems.File? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        var isDir: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isDir) else { return nil }
        if isDir.boolValue { return zipped(url, name: name, index: index, into: folder) }
        var ext = url.pathExtension
        if ext.isEmpty { ext = type?.preferredFilenameExtension ?? "" }
        let stored = stored(ext, index)
        let to = folder.appendingPathComponent(stored)
        do { try FileManager.default.copyItem(at: url, to: to) } catch {
            // Lent without the right to copy it: read, then written.
            guard let d = try? Data(contentsOf: url, options: .mappedIfSafe), (try? d.write(to: to, options: .atomic)) != nil else { return nil }
        }
        return SharedItems.File(stored: stored, name: shown(name, ext: ext, type: type), mime: mime(ext, type))
    }

    /// A folder (or a document that is one inside, as Pages' are): as the zip the system makes of it.
    private static func zipped(_ url: URL, name: String, index: Int, into folder: URL) -> SharedItems.File? {
        var made: SharedItems.File?
        var problem: NSError?
        NSFileCoordinator().coordinate(readingItemAt: url, options: .forUploading, error: &problem) { zip in
            let stored = stored("zip", index)
            guard (try? FileManager.default.copyItem(at: zip, to: folder.appendingPathComponent(stored))) != nil else { return }
            made = SharedItems.File(stored: stored, name: (name.isEmpty ? "Folder" : name) + ".zip", mime: "application/zip")
        }
        return made
    }
}
