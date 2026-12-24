import SwiftUI
import UIKit

/// "Send to…": the chats, newest first, for what another app shared. Picking one opens it with what
/// was shared in its composer, ready to send.
struct ShareToScreen: View {
    private var repo = Beetle.repo
    private var sharing = Sharing.shared
    @Environment(\.scenePhase) private var phase
    @State private var search = ""
    @State private var picked = false

    private var chats: [RailItem] {
        let all = repo.items.filter { !$0.unfinished }
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return all }
        return all.filter { $0.name.lowercased().contains(q) || ($0.accountId ?? "").lowercased().contains(q) }
    }

    var body: some View {
        Group {
            if let shared = sharing.pending {
                List {
                    SharedPreview(items: shared).plain(insets: EdgeInsets(top: 6, leading: 14, bottom: 10, trailing: 14))
                    ForEach(chats) { item in
                        Button { pick(item.key) } label: { ChatRow(item: item) }
                            .buttonStyle(RowPress())
                            .plain()
                    }
                    if chats.isEmpty {
                        Empty(Ph.magnifyingGlass, search.isBlank ? "No chats yet" : "No chat called that").plain()
                    }
                }
                .listStyle(.plain)
                .scrollContentBackground(.hidden)
                .searchable(text: $search, placement: .navigationBarDrawer(displayMode: .automatic), prompt: "Search")
            } else {
                Empty(Ph.shareNetwork, "Nothing to send", "Share something to Beetle from another app.").padding(.top, 40).frame(maxHeight: .infinity, alignment: .top)
            }
        }
        .background(Ui.background)
        .navigationTitle("Send to…")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { arrive() }
        // Shared again while this page was already open.
        .onChange(of: phase) { _, new in if new == .active { arrive() } }
        // Left without picking a chat: what was shared is let go.
        .onDisappear { if !picked { sharing.drop() } }
    }

    /// Takes what the share sheet left in the app group; shared to a chat by name, it goes straight there.
    private func arrive() {
        if let fresh = SharedBox.take() { sharing.hold(fresh, key: fresh.key) }
        guard let p = sharing.pending, let key = p.key else { return }
        if let item = repo.item(key), !item.unfinished { pick(key) }
    }

    private func pick(_ key: String) {
        picked = true
        Feel.tap()
        sharing.aimAt(key)
        Beetle.nav.openChat(key)
    }
}

/// What is about to be sent, in a glance: the pictures, the first words, how many files.
private struct SharedPreview: View {
    var items: SharedItems

    private var pictures: [SharedItems.File] { items.files.filter { $0.mime.hasPrefix("image/") } }
    private var others: Int { items.files.count - pictures.count }

    private var words: String {
        var parts: [String] = []
        if let line = items.text?.split(separator: "\n").first { parts.append(String(line.prefix(120))) }
        if !pictures.isEmpty { parts.append(pictures.count == 1 ? "1 picture" : "\(pictures.count) pictures") }
        if others > 0 { parts.append(others == 1 ? (items.files.first { !$0.mime.hasPrefix("image/") }?.name ?? "1 file") : "\(others) files") }
        return parts.joined(separator: " · ")
    }

    var body: some View {
        HStack(spacing: 10) {
            if pictures.isEmpty {
                PhIcon(items.files.isEmpty ? Ph.textAa : Ph.paperclip, size: 18, tint: Ui.textMuted)
                    .frame(width: 40, height: 40).background(Ui.muted, in: Shapes.control)
            } else {
                HStack(spacing: -14) {
                    ForEach(Array(pictures.prefix(3).enumerated()), id: \.offset) { i, f in
                        SharedThumb(url: f.url)
                            .frame(width: 40, height: 40)
                            .clipShape(Shapes.control)
                            .overlay { Shapes.control.strokeBorder(Ui.background, lineWidth: 2) }
                            .zIndex(Double(3 - i))
                    }
                }
            }
            Text(words).type(Txt.small.color(Ui.secondary)).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(10)
        .background(Ui.canvas, in: Shapes.container)
        .overlay { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Sending \(words)")
    }
}

private struct SharedThumb: View {
    var url: URL
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            Ui.muted
            if let image { Image(uiImage: image).resizable().scaledToFill() }
        }
        .task(id: url) {
            let u = url
            image = await Task.detached(priority: .userInitiated) {
                (try? Data(contentsOf: u, options: .mappedIfSafe)).flatMap { Pictures.decode($0, pixels: 160) }
            }.value
        }
    }
}
