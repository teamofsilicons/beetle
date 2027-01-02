import SwiftUI
import UIKit

/// "Send to…": the chats, newest first, for what another app shared (`Sharing.pending`, which also
/// takes in anything shared while this page is open). Picking one opens it with what was shared in
/// its composer, ready to send.
struct ShareToScreen: View {
    private var repo = Beetle.repo
    private var sharing = Sharing.shared
    @State private var search = ""

    private var chats: [RailItem] {
        let all = repo.items.filter { !$0.unfinished && !$0.request }
        let q = search.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return all }
        return all.filter { $0.name.lowercased().contains(q) || ($0.accountId ?? "").lowercased().contains(q) }
    }

    var body: some View {
        Group {
            if let shared = sharing.pending {
                List {
                    SharedPreview(items: shared).plain(insets: EdgeInsets(top: 6, leading: 14, bottom: 10, trailing: 14))
                    if search.isBlank {
                        let suggestions = ShareSuggestions.ranked(chats, recent: Beetle.prefs.shareSends)
                        if !suggestions.isEmpty {
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(alignment: .top, spacing: 8) {
                                    ForEach(suggestions) { item in
                                        Button { pick(item.key) } label: {
                                            VStack(spacing: 5) {
                                                Avatar(item.who, size: 48, group: item.isGroup)
                                                Text(verbatim: item.name).type(Txt.tiny).lineLimit(1)
                                            }
                                            .frame(width: 76).contentShape(Rectangle())
                                        }
                                        .buttonStyle(.plain)
                                        .accessibilityLabel("Send to \(item.name)")
                                    }
                                }
                                .padding(.horizontal, 10).padding(.vertical, 8)
                            }.plain()
                        }
                    }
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
                .autocorrectionDisabled()
            } else {
                Empty(Ph.shareNetwork, "Nothing to send", "Share something to Beetle from another app.").padding(.top, 40).frame(maxHeight: .infinity, alignment: .top)
            }
        }
        .background(Ui.background)
        .navigationTitle("Send to…")
        .navigationBarTitleDisplayMode(.inline)
        // Left without picking a chat: what was shared is let go. (Picked, it is no longer waiting here.)
        .onDisappear { sharing.drop() }
    }

    private func pick(_ key: String) {
        Feel.tap()
        sharing.send(to: key)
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
