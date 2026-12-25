import SwiftUI

/// What can open over a chat, one at a time.
enum ChatSheet: Identifiable, Hashable {
    /// A panel a silicon added, by its id.
    case panel(String)
    case gifs(String)
    case stickers
    /// "Start fresh?"
    case fresh
    case emoji
    case models
    case forward([String])
    case info(Entry)
    case inspect(Entry)
    /// Every emoji, to give one to a message.
    case react(Entry)
    /// Who gave a message what (by the message's id: the list is read fresh).
    case reactions(String)
    /// What an edited message said before.
    case edits(Entry)
    /// A message too far back to scroll to.
    case found(Entry)
    case share
    case notify

    var id: String {
        switch self {
        case .panel(let id): return "panel-\(id)"
        case .gifs: return "gifs"
        case .stickers: return "stickers"
        case .fresh: return "fresh"
        case .emoji: return "emoji"
        case .models: return "models"
        case .forward(let codes): return "forward-\(codes.joined(separator: ","))"
        case .info(let e): return "info-\(e.id)"
        case .inspect(let e): return "inspect-\(e.id)"
        case .react(let e): return "react-\(e.id)"
        case .reactions(let id): return "reactions-\(id)"
        case .edits(let e): return "edits-\(e.id)"
        case .found(let e): return "found-\(e.id)"
        case .share: return "share"
        case .notify: return "notify"
        }
    }
}

/// A sheet's name, at its top.
private struct ChatSheetTitle: View {
    var text: String
    init(_ text: String) { self.text = text }

    var body: some View {
        Text(verbatim: text).type(Txt.title).frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 20).padding(.bottom, 8)
            .accessibilityAddTraits(.isHeader)
    }
}

/// A sheet that keeps its own height and scrolls inside (a search, a long list).
struct ChatTallSheet<Content: View>: View {
    var detents: Set<PresentationDetent> = [.medium, .large]
    @ViewBuilder var content: () -> Content
    @Environment(\.chatKinds) private var kinds

    var body: some View {
        VStack(spacing: 0) {
            // What else there is to add to a message, beside this.
            if let kinds { Pills(items: kinds.all.map { ($0, $0.label) }, on: Binding(get: { kinds.now }, set: { kinds.pick($0) })).padding(.bottom, 10) }
            content()
        }
            .padding(.top, 22)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .presentationDetents(detents)
            .presentationDragIndicator(.visible)
            .presentationBackground(Ui.background)
            .presentationCornerRadius(28)
    }
}

// ---------- GIFs and emoji ----------

struct ChatGifSheet: View {
    var start: String
    var onPick: (Gif) -> Void
    @State private var q = ""
    @State private var items: [Gif] = []
    @State private var problem: String?
    @State private var loaded = false

    var body: some View {
        ChatTallSheet(detents: [.fraction(0.62), .large]) {
            Field($q, "Search GIFs", icon: Ph.magnifyingGlass).padding(.horizontal, 16).padding(.bottom, 8)
            ScrollView {
                if let problem { Text(verbatim: problem).type(Txt.small).padding(20) } else if loaded && items.isEmpty {
                    Text("No GIFs for that.").type(Txt.small).padding(24)
                }
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 6), GridItem(.flexible(), spacing: 6)], spacing: 6) {
                    ForEach(items, id: \.self) { g in
                        Button { Feel.tap(); onPick(g) } label: {
                            Color.clear.aspectRatio(1.3, contentMode: .fit)
                                .overlay { RemoteImage(g.previewUrl ?? g.url, pixels: 360) { Ui.muted } }
                                .background(Ui.muted)
                                .clipShape(Shapes.container)
                                .contentShape(Shapes.container)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(g.title.isBlank ? "GIF" : g.title)
                    }
                }
                .padding(.horizontal, 12)
                Text("Powered by GIPHY").type(Txt.tiny).frame(maxWidth: .infinity).padding(.vertical, 10)
            }
            .scrollDismissesKeyboard(.immediately)
        }
        .onAppear { if q.isEmpty { q = start } }
        .task(id: q) {
            if !q.isEmpty { try? await Task.sleep(nanoseconds: 300_000_000) }
            if Task.isCancelled { return }
            do {
                let r = try await Beetle.api.get("/api/gifs" + (q.isBlank ? "" : "?q=\(q.enc)"))
                if Task.isCancelled { return }
                items = r.list("items", Gif.init)
                problem = nil
            } catch {
                if error is CancellationError { return }
                problem = error.saying
            }
            loaded = true
        }
    }
}

/// Every emoji, to search and to browse by kind; the carbon's own custom ones (Silicon DM's) first,
/// under "Yours". A pick is told with its picture when it is a custom one.
struct ChatEmojiPicker: View {
    var onPick: (String, String?) -> Void
    @State private var q = ""
    private var store: ChatEmojiStore { .shared }

    private static let columns = [GridItem(.adaptive(minimum: 44), spacing: 0)]

    var body: some View {
        ChatTallSheet(detents: [.fraction(0.62), .large]) {
            Field($q, "Search emoji", icon: Ph.magnifyingGlass).padding(.horizontal, 16).padding(.bottom, 8)
            ScrollView {
                let words = q.trimmingCharacters(in: .whitespacesAndNewlines)
                if let set = store.set {
                    if words.isEmpty {
                        LazyVStack(alignment: .leading, spacing: 0) {
                            if !store.own.isEmpty {
                                head("Yours")
                                LazyVGrid(columns: Self.columns, spacing: 0) { ForEach(store.own, id: \.self) { own($0) } }
                            }
                            ForEach(set.byCategory, id: \.name) { cat in
                                head(cat.name)
                                LazyVGrid(columns: Self.columns, spacing: 0) { ForEach(cat.items) { key($0) } }
                            }
                        }
                        .padding(.horizontal, 10).padding(.bottom, 12)
                    } else {
                        let found = set.search(words)
                        let mine = store.mine(words)
                        if found.isEmpty && mine.isEmpty {
                            note("No emoji for “\(words)”.")
                        } else {
                            LazyVGrid(columns: Self.columns, spacing: 0) {
                                ForEach(mine, id: \.self) { own($0) }
                                ForEach(found) { key($0) }
                            }
                            .padding(.horizontal, 10).padding(.bottom, 12)
                        }
                    }
                } else if store.failed {
                    note("The emoji could not be loaded. Close this and try again.")
                } else {
                    Dots().padding(.top, 40).frame(maxWidth: .infinity)
                }
            }
            .scrollDismissesKeyboard(.immediately)
        }
        .task { await store.load() }
    }

    private func head(_ text: String) -> some View {
        Text(verbatim: text).type(Txt.tiny.color(Ui.faint)).padding(.horizontal, 6).padding(.top, 12).padding(.bottom, 4)
            .accessibilityAddTraits(.isHeader)
    }

    private func note(_ text: String) -> some View {
        Text(verbatim: text).type(Txt.small).padding(24).frame(maxWidth: .infinity)
    }

    private func key(_ item: EmojiItem) -> some View {
        Button { Feel.tick(); onPick(item.emoji, nil) } label: {
            Text(verbatim: item.emoji).font(.system(size: 29)).frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(RoundPress())
        .accessibilityLabel(item.spoken)
    }

    private func own(_ c: CustomEmoji) -> some View {
        Button { Feel.tick(); onPick(c.emoji, c.image) } label: {
            RemoteImage(c.image, pixels: 96, fit: true) { Color.clear }.frame(width: 30, height: 30)
                .frame(width: 44, height: 44).contentShape(Rectangle())
        }
        .buttonStyle(RoundPress())
        .accessibilityLabel(c.name.replacingOccurrences(of: "_", with: " "))
    }
}

/// "Reactions": who gave a message what, each with their face. One of the carbon's own is taken
/// back with a tap (web/tab/tab.js reactionsCard).
struct ChatReactionsSheet: View {
    var reactions: [Reaction]
    var takeBack: (Reaction) -> Void

    private struct Row: Identifiable {
        var id: String
        var who: Who
        var reaction: Reaction
    }

    private var rows: [Row] {
        reactions.flatMap { r in r.people.enumerated().map { i, w in Row(id: "\(r.emoji)#\(w.id.isEmpty ? w.name : w.id)#\(i)", who: w, reaction: r) } }
    }

    var body: some View {
        ChatSheetTitle("Reactions")
        if rows.isEmpty { Text("No reactions now.").type(Txt.small).padding(20) }
        ForEach(rows) { row in
            if row.who.me {
                Button { Feel.tick(); takeBack(row.reaction) } label: { line(row) }
                    .buttonStyle(.plain)
                    .accessibilityLabel("You, \(row.reaction.spoken)")
                    .accessibilityHint("Takes it back")
            } else {
                line(row).accessibilityElement(children: .combine).accessibilityLabel("\(row.who.label), \(row.reaction.spoken)")
            }
        }
    }

    private func line(_ row: Row) -> some View {
        HStack(spacing: 12) {
            Avatar(row.who, size: 34)
            VStack(alignment: .leading, spacing: 1) {
                Text(verbatim: row.who.me ? "You" : row.who.label).type(Txt.label).lineLimit(1)
                if row.who.me { Text("Take back").type(Txt.tiny.color(Ui.accent)) }
            }
            Spacer(minLength: 12)
            if let image = row.reaction.image {
                RemoteImage(image, pixels: 84, fit: true) { Color.clear }.frame(width: 26, height: 26)
            } else {
                Text(verbatim: row.reaction.emoji).font(.system(size: 24))
            }
        }
        .padding(.horizontal, 20).padding(.vertical, 7)
        .contentShape(Rectangle())
    }
}

// ---------- the model a silicon answers with ----------

struct ChatModelsSheet: View {
    var m: ChatModel
    var done: () -> Void

    var body: some View {
        let ms = m.models()
        ChatSheetTitle("Model")
        ForEach(ms.names, id: \.self) { n in
            SheetItem(n == (m.model ?? ms.def) ? Ph.checkCircle : Ph.circle, n, detail: n == ms.def ? "Default" : nil) {
                Feel.tick()
                m.model = n
                done()
            }
        }
    }
}

// ---------- passing messages on ----------

/// "Forward": the chats to pass messages on to. They go as copies; each says it was forwarded.
/// `handle` or `cid` say which chat they are in, `codes` which messages.
struct ChatForwardSheet: View {
    var handle: String?
    var cid: String?
    var codes: [String]
    var onDone: (Bool) -> Void

    @State private var q = ""
    @State private var picked: Set<String> = []
    @State private var busy = false
    @State private var stamp = String(Int(Date().timeIntervalSince1970 * 1000), radix: 36) + "-" + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased().prefix(8)

    var body: some View {
        let all = ChatActs.forwardTargets(Beetle.repo.items)
        let shown = ChatActs.forwardTargets(Beetle.repo.items, q: q)
        ChatTallSheet {
            ChatSheetTitle(codes.count > 1 ? "Forward \(codes.count) messages" : "Forward")
            if all.count > 8 { Field($q, "Search", icon: Ph.magnifyingGlass).padding(.horizontal, 16).padding(.bottom, 6) }
            ScrollView {
                if shown.isEmpty {
                    Text(all.isEmpty ? "No chats yet." : "No chat by that name.").type(Txt.small).frame(maxWidth: .infinity).padding(24)
                }
                LazyVStack(spacing: 0) {
                    ForEach(shown) { item in
                        let on = picked.contains(item.key)
                        Button {
                            Feel.tick()
                            if on { picked.remove(item.key) } else { picked.insert(item.key) }
                        } label: {
                            HStack(spacing: 12) {
                                Avatar(item.who, size: 36, group: item.isGroup)
                                Text(verbatim: item.name).type(Txt.label).lineLimit(1)
                                Spacer(minLength: 0)
                                ChatCheck(on: on)
                            }
                            .padding(.horizontal, 20).padding(.vertical, 8)
                        }
                        .buttonStyle(RowPress())
                        .accessibilityAddTraits(on ? .isSelected : [])
                    }
                }
            }
            .scrollDismissesKeyboard(.immediately)
            Btn("Forward", look: .accent, icon: Ph.arrowBendUpRight, busy: busy, big: true, stretch: true) { send(all) }
                .disabled(picked.isEmpty || busy)
                .opacity(picked.isEmpty ? 0.45 : 1)
                .padding(.horizontal, 20).padding(.top, 10).padding(.bottom, 8)
        }
        // Closed while it is being sent: it still goes, and says how it went.
        .interactiveDismissDisabled(busy)
    }

    private func send(_ all: [RailItem]) {
        let to = all.filter { picked.contains($0.key) }
        guard !to.isEmpty, !busy else { return }
        busy = true
        // Done as far as the carbon is concerned the moment it is pressed: the sheet goes, and
        // what Beetle says of it (also that it could not) comes as a line at the bottom.
        let body = ChatActs.forwardBody(handle: handle, cid: cid, codes: codes, to: to, stamp: stamp)
        Feel.tap()
        onDone(true)
        Task {
            do {
                let got = try await Beetle.api.post("/api/chat/forward", body)
                let sent = got.io("sent") ?? to.count
                let problem = got["failed"].array.first?.so("message")
                Toast.show(ChatActs.forwardSaying(sent: sent, asked: to.count, problem: problem))
                if sent >= to.count {
                    Feel.success()
                    // A forward into a chat that listed itself keeps it, as writing there does.
                    for item in to { Beetle.repo.wrote(in: item.key) }
                } else { Feel.warn() }
            } catch {
                Feel.warn()
                Toast.show("Not forwarded. \(error.saying)")
            }
        }
    }
}

// ---------- about one message ----------

/// "Info": when it was sent, and for one of the carbon's own whether it has arrived and been read.
struct ChatInfoSheet: View {
    var e: Entry
    var from: String

    var body: some View {
        ForEach(Array(ChatActs.infoRows(e, from: from).enumerated()), id: \.offset) { _, row in
            HStack(alignment: .firstTextBaseline) {
                Text(verbatim: row.0).type(Txt.body.color(Ui.textMuted))
                Spacer(minLength: 12)
                Text(verbatim: row.1).type(Txt.label).multilineTextAlignment(.trailing)
            }
            .padding(.horizontal, 20).padding(.vertical, 9)
            .accessibilityElement(children: .combine)
        }
    }
}

/// "Inspect": one message with everything Beetle and Silicon DM know of it, for finding out why
/// something went the way it did. `base` is the chat's own part of the API.
struct ChatInspectSheet: View {
    var base: String
    var e: Entry
    @State private var got: JSON?
    @State private var problem: String?
    @State private var reading = false

    private var code: String? { e.id.hasPrefix("dm-") ? e.code.flatMap { $0.isBlank ? nil : $0 } : nil }

    var body: some View {
        let shown = e.chatJSON
        let text = ChatActs.inspectJSON(shown: shown, got: got)
        ChatTallSheet {
            ChatSheetTitle("Inspect message")
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    if let problem { Text(verbatim: "Silicon DM did not hand this message over: \(problem)").type(Txt.small).padding(.bottom, 8) }
                    ForEach(Array(ChatActs.inspectFacts(shown: shown, got: got).enumerated()), id: \.offset) { _, row in
                        HStack(alignment: .top, spacing: 0) {
                            Text(verbatim: row.0).type(Txt.small).frame(width: 104, alignment: .leading)
                            Text(verbatim: row.1).type(Txt.small.color(Ui.ink)).frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .padding(.vertical, 4)
                    }
                    if reading { Dots().padding(.vertical, 8) }
                    Text(verbatim: text).type(Txt.mono.size(12))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(12)
                        .background(Ui.muted, in: Shapes.container)
                        .padding(.top, 10)
                }
                .padding(.horizontal, 20)
                .textSelection(.enabled)
            }
            Btn("Copy JSON", look: .secondary, icon: Ph.copy, stretch: true) {
                UIPasteboard.general.string = text
                Feel.tap()
                Toast.show("Copied")
            }
            .padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 8)
        }
        .task(id: e.id) {
            guard let code else { return }
            reading = true
            do { got = try await Beetle.api.get("\(base)/chat/messages/\(code.enc)") } catch { problem = error.saying }
            reading = false
        }
    }
}

/// What an edited message said before: every version, the newest first (it is what the message says now).
struct ChatEdits {
    struct Version: Identifiable, Hashable {
        var id: Int
        var text: String
        var at: String?
        var files: Int
    }

    /// Beetle's answer (`{ versions: [{ text, at, attachments }] }`, oldest first) as rows, newest first.
    static func versions(_ j: JSON) -> [Version] {
        return j["versions"].array.enumerated().map { i, v in Version(id: i, text: v.s("text"), at: v.so("at"), files: v["attachments"].int ?? 0) }.reversed()
    }

    #if DEBUG
    /// A development Beetle has no Silicon DM, so nothing there is ever edited: `-beetle_edits 1`
    /// marks the carbon's own worded messages as edited and stands in for Beetle's answer (two made-up
    /// earlier versions, then what the message says now), so the sheet can be opened.
    static var standsIn: Bool { UserDefaults.standard.bool(forKey: "beetle_edits") }
    static func standIn(_ e: Entry) -> JSON {
        func v(_ text: String, _ at: String, _ files: Double) -> JSON { .object(["text": .string(text), "at": .string(at), "attachments": .number(files)]) }
        return .object(["versions": .array([v("The first way it was put", "2026-12-12T15:55:20.000Z", 0), v("", "2026-12-12T15:56:02.000Z", 2),
                                            v(e.text, "2026-12-12T15:57:41.000Z", 0)])])
    }
    #endif

    /// What stands in for a version with no words: "2 files", "No words".
    static func blank(_ files: Int) -> String { files == 0 ? "No words" : files == 1 ? "1 file" : "\(files) files" }
}

struct ChatEditsSheet: View {
    var base: String
    var e: Entry

    @State private var versions: [ChatEdits.Version] = []
    @State private var reading = true
    @State private var problem: String?

    var body: some View {
        ChatSheetTitle("Edits")
        VStack(alignment: .leading, spacing: 10) {
            // What it says now is known already: shown at once, the earlier ones under it as they come.
            let rows = versions.isEmpty ? [ChatEdits.Version(id: -1, text: e.text, at: e.editedAt, files: e.attachments.count)] : versions
            ForEach(Array(rows.enumerated()), id: \.element.id) { i, v in
                VStack(alignment: .leading, spacing: 3) {
                    Text(verbatim: i == 0 ? "Now\(When.exact(v.at).map { " · \($0)" } ?? "")" : (When.exact(v.at) ?? "Earlier")).type(Txt.tiny)
                    Text(verbatim: v.text.isBlank ? ChatEdits.blank(v.files) : v.text)
                        .type(v.text.isBlank ? Txt.body.color(Ui.textMuted) : Txt.body)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .textSelection(.enabled)
                    if !v.text.isBlank && v.files > 0 { Text(verbatim: ChatEdits.blank(v.files)).type(Txt.tiny) }
                }
                .padding(12)
                .background(i == 0 ? Ui.muted : Ui.background, in: Shapes.container)
                .overlay { if i != 0 { Shapes.container.strokeBorder(Ui.border, lineWidth: 1) } }
            }
            if reading { Dots().frame(maxWidth: .infinity).padding(.vertical, 6) }
            if let problem { Text(verbatim: problem).type(Txt.small.color(Ui.danger)) }
        }
        .padding(.horizontal, 20).padding(.bottom, 8)
        .task(id: e.id) {
            #if DEBUG
            if ChatEdits.standsIn {
                try? await Task.sleep(nanoseconds: 400_000_000)
                withAnimation(.snappy(duration: 0.2)) { versions = ChatEdits.versions(ChatEdits.standIn(e)); reading = false }
                return
            }
            #endif
            guard let code = e.code else { reading = false; return }
            do {
                let got = ChatEdits.versions(try await Beetle.api.get("\(base)/chat/messages/\(code.enc)/edits"))
                withAnimation(.snappy(duration: 0.2)) { versions = got; reading = false }
            } catch {
                reading = false
                problem = error.saying
            }
        }
    }
}

/// Messages picked with "Select": what can be done with them all takes the composer's place.
struct ChatSelectBar: View {
    var count: Int
    var acts: ChatActs.Picked
    var onCancel: () -> Void
    var onCopy: () -> Void
    var onForward: () -> Void
    var onDelete: () -> Void

    var body: some View {
        HStack(spacing: 0) {
            ChatBoxButton(icon: Ph.x, label: "Cancel", action: onCancel)
            Text("\(count) selected").type(Txt.label).padding(.leading, 6).contentTransition(.numericText())
            Spacer(minLength: 0)
            ChatBoxButton(icon: Ph.copy, label: "Copy", action: onCopy).disabled(!acts.copy)
            if acts.forwards { ChatBoxButton(icon: Ph.arrowBendUpRight, label: "Forward", action: onForward).disabled(!acts.forward) }
            if acts.deletes { ChatBoxButton(icon: Ph.trash, label: "Delete", tint: Ui.danger, action: onDelete).disabled(!acts.delete) }
        }
        .padding(.horizontal, 6).padding(.vertical, 8)
        .animation(.snappy(duration: 0.2), value: count)
    }
}

// ---------- sharing a silicon ----------

/// Sharing a silicon: its invite link, through the phone's own share sheet.
struct ChatShareSiliconSheet: View {
    var handle: String
    var name: String
    @State private var link: String?
    @State private var problem: String?

    var body: some View {
        ChatSheetTitle("Share \(name)")
        Text(verbatim: "Anyone with this link can talk to \(name). They get a chat of their own; you see who joined.")
            .type(Txt.small).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20)
        Group {
            if let link {
                Text(verbatim: link).type(Txt.small.color(Ui.ink)).textSelection(.enabled)
                    .frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.vertical, 12)
                SheetItem(Ph.copy, "Copy link") {
                    UIPasteboard.general.string = link
                    Feel.tap()
                    Toast.show("Link copied")
                }
                ShareLink(item: "Talk to \(name) on Beetle: \(link)") {
                    HStack(spacing: 16) {
                        PhIcon(Ph.shareNetwork, size: 22)
                        Text("Share…").type(Txt.body)
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal, 20).padding(.vertical, 13)
                }
                .buttonStyle(RowPress())
            } else if let problem {
                Text(verbatim: problem).type(Txt.small.color(Ui.danger)).padding(20)
            } else {
                Dots().padding(24)
            }
        }
        .task {
            do {
                let got = try await Beetle.api.post("/api/silicons/\(handle.enc)/share", .of(["action": "link"]))
                link = got.so("link")
                if link == nil { problem = "Beetle gave no link." }
            } catch { problem = error.saying }
        }
    }
}
