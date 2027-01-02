import SwiftUI
import UIKit

/// "Send to…": the chats, newest first, for what another app shared (`Sharing.pending`, which also
/// takes in anything shared while this page is open). Picking one opens it with what was shared in
/// its composer, ready to send.
struct ShareToScreen: View {
    private var repo = Beetle.repo
    private var sharing = Sharing.shared
    private var accounts = Accounts.shared
    @State private var who = Accounts.shared.now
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
                    if accounts.several, search.isBlank { AccountPicks(now: who) { sharing.look(in: $0) }.plain() }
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
        // (Nor when another account's chats are looked at: it goes along.)
        .onDisappear { if who == accounts.now { sharing.drop() } }
    }

    private func pick(_ key: String) {
        Feel.tap()
        sharing.send(to: key)
    }
}

/// Which account's chats these are, and the others to pick from.
private struct AccountPicks: View {
    var now: Owner?
    var pick: (Owner) -> Void

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 8) {
                ForEach(Accounts.shared.rows.filter { $0.state == .ok }) { a in
                    let on = a.owner == now
                    Button { Feel.tick(); pick(a.owner) } label: {
                        HStack(spacing: 7) {
                            AccountFace(a, size: 24)
                            Text(verbatim: a.place).type(on ? Txt.label : Txt.label.color(Ui.secondary)).lineLimit(1)
                        }
                        .padding(.leading, 6).padding(.trailing, 12).frame(height: 38)
                        .background(on ? Ui.muted : .clear, in: Shapes.control)
                        .overlay { Shapes.control.strokeBorder(Ui.border, lineWidth: on ? 0 : 1) }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Chats in \(a.place)")
                    .accessibilityAddTraits(on ? .isSelected : [])
                }
            }
            .padding(.horizontal, 14).padding(.vertical, 6)
        }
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
