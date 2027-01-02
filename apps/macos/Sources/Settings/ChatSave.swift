import AppKit
import SwiftUI
import UniformTypeIdentifiers

extension ChatSave {
    /// The whole chat. From the copy on this Mac when all of it is here, so also without a connection; else from Beetle, a
    /// page at a time, which marks nothing as read.
    static func all(_ key: String, so: @escaping @MainActor (Int) -> Void) async throws -> [Entry] {
        if let owner = Beetle.store.owner, await ChatArchive.shared.frontier(key) == "", await !ChatArchive.shared.opening(key, owner: owner).0.entries.isEmpty {
            return await ChatArchive.shared.newest(key, Int(Int32.max))
        }
        var pages: [[Entry]] = [], before: String?, n = 0
        while true {
            try Task.checkCancellation()
            let j = try await Beetle.api.get("\(chatPath(key))/chat?peek=1" + (before.map { "&before=\($0.enc)" } ?? ""))
            if let p = j.so("problem") { throw ApiError(status: 502, code: "", message: p) }
            let h = History(j)
            pages.insert(h.entries, at: 0)
            n += h.entries.count
            await so(n)
            guard let older = h.older, older != before else { return pages.flatMap { $0 } }
            before = older
        }
    }
}

/// Which chat, and how: then where to put it.
struct SaveChat: View {
    var done: () -> Void
    @State private var key = Beetle.nav.page?.chatKey ?? ""
    @State private var kind = ChatSave.Kind.text
    @State private var said = ""
    @State private var work: Task<Void, Never>?

    private var chats: [RailItem] { Beetle.repo.items.filter { !$0.unfinished } }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            SheetTitle("Save a chat as a file", close: stop)
            VStack(alignment: .leading, spacing: 14) {
                HStack { Text("Chat").type(Txt.label); Spacer(); Picker("Chat", selection: $key) { ForEach(chats) { Text(verbatim: $0.name).tag($0.key) } }.labelsHidden().pickerStyle(.menu).frame(maxWidth: 240) }
                HStack { Text("As").type(Txt.label); Spacer(); Segments([(.text, "Text to read"), (.json, "JSON")], $kind) }
                Text("Photos and files are named in it, not saved with it.").type(Txt.small)
                HStack(spacing: 8) { Text(verbatim: said).type(Txt.small); Spacer(); Btn("Cancel", look: .secondary, action: stop); Btn("Save…", look: .accent, busy: work != nil, action: save).disabled(chats.isEmpty).keyboardShortcut(.defaultAction) }.padding(.top, 6)
            }
            .padding(.horizontal, 20)
        }
        .onAppear { if !chats.contains(where: { $0.key == key }) { key = chats.first?.key ?? "" } }
    }

    private func stop() { work?.cancel(); work = nil; done() }

    private func save() {
        guard work == nil, let chat = chats.first(where: { $0.key == key }) else { return }
        said = "Reading it…"
        work = Task {
            defer { work = nil }
            do {
                let all = try await ChatSave.all(chat.key) { said = "\($0.formatted()) messages…" }
                guard !Task.isCancelled else { return }
                let p = NSSavePanel()
                p.nameFieldStringValue = ChatSave.name(chat.name) + "." + kind.rawValue
                p.allowedContentTypes = [kind == .text ? .plainText : .json]
                guard p.runModal() == .OK, let to = p.url else { said = ""; return }
                let me = Beetle.repo.me?.account?.who.label ?? "You"
                try (kind == .text ? Data(ChatSave.text(all, title: chat.name, me: me).utf8) : ChatSave.json(all, title: chat.name, me: me)).write(to: to, options: .atomic)
                Toast.show("Saved \(chat.name).", label: "Show") { NSWorkspace.shared.activateFileViewerSelecting([to]) }
                done()
            } catch { said = error is CancellationError ? "" : error.saying }
        }
    }
}
