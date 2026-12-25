import SwiftUI
import UniformTypeIdentifiers

// Pictures and files dragged into a chat, and out of it to another app, as an iPad does it.

@MainActor
enum ChatDrag {
    /// A message's file for whatever it is dropped on: fetched only once something there wants it.
    static func out(_ a: Attachment) -> NSItemProvider {
        let p = NSItemProvider()
        let type = a.mime.flatMap { UTType(mimeType: $0) } ?? UTType(filenameExtension: (a.name as NSString).pathExtension)
            ?? (a.kind == "image" ? .jpeg : a.kind == "gif" ? .gif : a.kind == "video" ? .mpeg4Movie : .data)
        p.suggestedName = a.name.nilIfBlank ?? (a.kind == "video" ? "Video" : a.kind == "file" ? "File" : "Photo")
        p.registerFileRepresentation(forTypeIdentifier: type.identifier, fileOptions: [], visibility: .all) { done in
            let fetch = Task { @MainActor in
                do { done(try await ChatFiles.local(a), false, nil) } catch { done(nil, false, error) }
            }
            let progress = Progress(totalUnitCount: 1)
            progress.cancellationHandler = { fetch.cancel() }
            return progress
        }
        return p
    }

    /// As what a dragged thing comes in: of a picture offered in several kinds, one that every device shows. Nil for a link
    /// or a piece of text, which the message box takes itself.
    nonisolated static func kind(_ types: [String], named: Bool) -> UTType? {
        let all = types.compactMap { UTType($0) }.filter { $0.conforms(to: .data) && !$0.conforms(to: .url) }
        for want in [UTType.jpeg, .png, .gif, .image, .mpeg4Movie, .movie, .audio, .pdf] { if let t = all.first(where: { $0.conforms(to: want) }) { return t } }
        return all.first { named || !$0.conforms(to: .text) }
    }

    nonisolated static func files(_ list: [NSItemProvider]) -> [(NSItemProvider, UTType)] {
        list.compactMap { p in kind(p.registeredTypeIdentifiers, named: p.suggestedName != nil).map { (p, $0) } }
    }
}

extension View {
    @ViewBuilder func dragsOut(_ a: Attachment?) -> some View {
        if Device.isPad, let a, a.kind != "link" { onDrag { ChatDrag.out(a) } } else { self }
    }

    /// Files let go of here go with the next message.
    func takesDrops(_ take: @escaping (URL) -> Void) -> some View { modifier(ChatDrops(take: take)) }
}

private struct ChatDrops: ViewModifier {
    var take: (URL) -> Void
    @State private var over = false

    func body(content: Content) -> some View {
        content
            .overlay {
                if over {
                    Shapes.container.fill(Ui.accent.opacity(0.06))
                        .overlay { Shapes.container.strokeBorder(Ui.accent, lineWidth: 2) }
                        .overlay {
                            Label { Text("Add to your message") } icon: { PhIcon(Ph.paperclip, size: 18, tint: Ui.accent) }
                                .type(Txt.label.color(Ui.accent)).padding(.horizontal, 14).padding(.vertical, 10).background(Ui.background, in: Shapes.control)
                        }
                        .padding(8).transition(.opacity).allowsHitTesting(false)
                }
            }
            .animation(.easeOut(duration: 0.15), value: over)
            .onDrop(of: [.item], delegate: Taker(over: $over, take: take))
    }

    private struct Taker: DropDelegate {
        @Binding var over: Bool
        var take: (URL) -> Void

        func validateDrop(info: DropInfo) -> Bool { !ChatDrag.files(info.itemProviders(for: [.item])).isEmpty }
        func dropEntered(info: DropInfo) { over = true }
        func dropExited(info: DropInfo) { over = false }
        func dropUpdated(info: DropInfo) -> DropProposal? { DropProposal(operation: .copy) }

        func performDrop(info: DropInfo) -> Bool {
            over = false
            let files = ChatDrag.files(info.itemProviders(for: [.item]))
            let take = take
            for (p, type) in files {
                _ = p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in
                    // The file is there only until this returns.
                    let kept = url.flatMap(ChatFiles.copy)
                    Task { @MainActor in if let kept { take(kept) } else { Toast.show("That file can’t be read.") } }
                }
            }
            return !files.isEmpty
        }
    }
}
