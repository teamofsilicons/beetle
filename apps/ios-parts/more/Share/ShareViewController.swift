import UIKit
import Intents
import UniformTypeIdentifiers

/// The share sheet's "Beetle": what another app shares (words, links, pictures, files) is left in
/// the app group, and Beetle opens on the chat it goes to (the one picked in the share sheet, or the
/// list to pick from). Nothing is sent from here: it lands in the chat's composer, ready to send.
final class ShareViewController: UIViewController {
    private let mark = UIImageView()
    private let line = UILabel()
    private let spinner = UIActivityIndicatorView(style: .medium)
    private var started = false

    override func viewDidLoad() {
        super.viewDidLoad()
        Fonts.register()
        view.backgroundColor = UIColor(Ui.background)
        mark.image = UIImage(named: "BeetleMark")
        mark.contentMode = .scaleAspectFit
        line.font = Txt.label.uiFont()
        line.textColor = UIColor(Ui.secondary)
        line.textAlignment = .center
        line.numberOfLines = 0
        line.text = "Opening Beetle…"
        spinner.color = UIColor(Ui.faint)
        spinner.startAnimating()
        let stack = UIStackView(arrangedSubviews: [mark, line, spinner])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 14
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            mark.widthAnchor.constraint(equalToConstant: 72), mark.heightAnchor.constraint(equalToConstant: 72),
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor, constant: -20),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 32),
            stack.trailingAnchor.constraint(lessThanOrEqualTo: view.trailingAnchor, constant: -32),
        ])
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard !started else { return }
        started = true
        guard SessionStore.shared.current != nil else {
            say("Sign in to Beetle first, then share again.")
            return
        }
        let providers = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).flatMap { $0.attachments ?? [] }
        let words = (extensionContext?.inputItems as? [NSExtensionItem] ?? []).compactMap { $0.attributedContentText?.string.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
        // Shared on a suggested conversation: the chat is known already.
        let key = (extensionContext?.intent as? INSendMessageIntent)?.conversationIdentifier
        Task {
            let items = await ShareGather.gather(providers, words: words, key: key)
            guard !items.isEmpty else { say("There was nothing Beetle could take."); return }
            SharedBox.save(items)
            let opened = await openBeetle()
            if opened {
                extensionContext?.completeRequest(returningItems: nil)
            } else {
                // It waits in the app group: Beetle shows it the next time it is opened on "Send to…".
                say("Open Beetle to send it.", done: true)
            }
        }
    }

    /// A line in place of the spinner, then the sheet closes by itself.
    private func say(_ text: String, done: Bool = false) {
        spinner.stopAnimating()
        line.text = text
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.6) { [weak self] in
            if done { self?.extensionContext?.completeRequest(returningItems: nil) } else {
                self?.extensionContext?.cancelRequest(withError: NSError(domain: "com.teamofsilicons.beetle.share", code: 1))
            }
        }
    }

    /// Brings Beetle to the front on what was shared. An extension has no `UIApplication.shared`:
    /// the one hosting this sheet is found up the responder chain and asked to open Beetle's link.
    private func openBeetle() async -> Bool {
        guard let url = URL(string: "beetle://share") else { return false }
        var responder: UIResponder? = self
        while let r = responder {
            if let app = r as? UIApplication {
                return await withCheckedContinuation { c in
                    app.open(url, options: [:]) { ok in c.resume(returning: ok) }
                }
            }
            responder = r.next
        }
        return false
    }
}

/// Reading what was shared out of the share sheet's item providers.
enum ShareGather {
    static let most = 10

    static func gather(_ providers: [NSItemProvider], words: [String], key: String?) async -> SharedItems {
        // What waited from an earlier share and was never taken makes way for this one.
        if SharedBox.peek() != nil { SharedBox.clear() }
        var text = words
        var files: [SharedItems.File] = []
        for p in providers {
            if isFile(p) {
                if files.count < most, let f = await file(p, index: files.count) { files.append(f) }
            } else if p.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                if let u = await item(p, UTType.url) as? URL {
                    if u.isFileURL { if files.count < most, let f = copy(u, name: u.lastPathComponent, type: UTType(filenameExtension: u.pathExtension), index: files.count) { files.append(f) } }
                    else { text.append(u.absoluteString) }
                }
            } else if p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                if let s = await item(p, UTType.plainText) as? String { text.append(s.trimmingCharacters(in: .whitespacesAndNewlines)) }
            }
        }
        var seen: [String] = []
        for t in text where !t.isEmpty && !seen.contains(t) { seen.append(t) }
        // A page's title shared with its link: the title that the link already says is dropped.
        let joined = seen.joined(separator: "\n")
        return SharedItems(text: joined.isEmpty ? nil : joined, files: files, key: key?.isEmpty == false ? key : nil)
    }

    /// Something with bytes of its own (a picture, a video, a document), not a link or plain words.
    private static func isFile(_ p: NSItemProvider) -> Bool {
        for t in [UTType.image, .movie, .audio, .pdf, .fileURL] where p.hasItemConformingToTypeIdentifier(t.identifier) { return true }
        if p.hasItemConformingToTypeIdentifier(UTType.url.identifier) || p.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) { return false }
        return p.hasItemConformingToTypeIdentifier(UTType.data.identifier)
    }

    private static func item(_ p: NSItemProvider, _ type: UTType) async -> NSSecureCoding? {
        await withCheckedContinuation { c in
            p.loadItem(forTypeIdentifier: type.identifier, options: nil) { value, _ in c.resume(returning: value) }
        }
    }

    /// The provider's file, copied into the app group while the system still lends it.
    private static func file(_ p: NSItemProvider, index: Int) async -> SharedItems.File? {
        let known = p.registeredTypeIdentifiers.compactMap { UTType($0) }
        let type = known.first { $0.conforms(to: .image) || $0.conforms(to: .movie) || $0.conforms(to: .audio) }
            ?? known.first { $0 != .fileURL && $0 != .url && $0.conforms(to: .data) } ?? .data
        return await withCheckedContinuation { c in
            p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                guard let url else { c.resume(returning: nil); return }
                let name = p.suggestedName.flatMap { $0.isEmpty ? nil : $0 } ?? url.lastPathComponent
                c.resume(returning: copy(url, name: name, type: UTType(filenameExtension: url.pathExtension) ?? type, index: index))
            }
        }
    }

    static func copy(_ url: URL, name: String, type: UTType?, index: Int) -> SharedItems.File? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        var ext = url.pathExtension
        if ext.isEmpty { ext = type?.preferredFilenameExtension ?? "" }
        let stored = "\(UUID().uuidString.lowercased().prefix(12))-\(index)" + (ext.isEmpty ? "" : ".\(ext)")
        let to = SharedBox.dir.appendingPathComponent(stored)
        do { try FileManager.default.copyItem(at: url, to: to) } catch { return nil }
        var shown = name
        if !ext.isEmpty && (shown as NSString).pathExtension.isEmpty { shown += ".\(ext)" }
        return SharedItems.File(stored: stored, name: shown, mime: type?.preferredMIMEType ?? "application/octet-stream")
    }
}
