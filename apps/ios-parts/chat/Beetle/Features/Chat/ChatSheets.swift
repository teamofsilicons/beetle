import SwiftUI

/// What can open over a chat, one at a time.
enum ChatSheet: Identifiable, Hashable {
    case gifs(String)
    case emoji
    case models
    case forward([String])
    case info(Entry)
    case inspect(Entry)
    case share
    case notify

    var id: String {
        switch self {
        case .gifs: return "gifs"
        case .emoji: return "emoji"
        case .models: return "models"
        case .forward(let codes): return "forward-\(codes.joined(separator: ","))"
        case .info(let e): return "info-\(e.id)"
        case .inspect(let e): return "inspect-\(e.id)"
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
private struct ChatTallSheet<Content: View>: View {
    var detents: Set<PresentationDetent> = [.medium, .large]
    @ViewBuilder var content: () -> Content

    var body: some View {
        VStack(spacing: 0) { content() }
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
                Text("GIFs come from Silicon DM").type(Txt.tiny).frame(maxWidth: .infinity).padding(.vertical, 10)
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

private let chatEmoji: [String] = [
    "😀", "😂", "🥹", "😊", "😍", "🥰", "😘", "😎", "🤩", "🥳", "🙂", "😉", "😌", "🤔", "🤨", "😐", "😏", "🙄", "😬", "😮‍💨",
    "😴", "🤤", "😪", "😷", "🤒", "🤯", "😱", "😳", "🥺", "😢", "😭", "😤", "😡", "🤬", "😈", "💀", "🤡", "👻", "👽", "🤖",
    "👍", "👎", "👌", "✌️", "🤞", "🤟", "🤙", "👋", "👏", "🙌", "🙏", "💪", "🫶", "🤝", "✍️", "👀", "🧠", "🫡", "🤷", "🤦",
    "❤️", "🧡", "💛", "💚", "💙", "💜", "🖤", "🤍", "💔", "❤️‍🔥", "💯", "✨", "🔥", "⭐", "🌟", "⚡", "💥", "🎉", "🎊", "🎈",
    "☀️", "🌙", "🌈", "☁️", "🌧️", "❄️", "🌊", "🌸", "🌻", "🍀", "🐞", "🪲", "🐝", "🦋", "🐶", "🐱", "🦊", "🐼", "🐸", "🐢",
    "☕", "🍵", "🍕", "🍔", "🍟", "🌮", "🍣", "🍜", "🍩", "🍪", "🎂", "🍎", "🥑", "🍫", "🍿", "🥂", "🍻", "🧋", "🥤", "🍷",
    "✅", "❌", "⚠️", "❓", "❗", "💡", "📌", "📎", "📝", "📅", "⏰", "📍", "🏠", "🏢", "🚗", "✈️", "🚀", "💻", "📱", "🎧",
]

struct ChatEmojiSheet: View {
    var onPick: (String) -> Void

    var body: some View {
        ChatSheetTitle("Emoji")
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 46), spacing: 0)], spacing: 0) {
            ForEach(chatEmoji, id: \.self) { e in
                Button { Feel.tick(); onPick(e) } label: {
                    Text(verbatim: e).font(.system(size: 28)).frame(width: 46, height: 46).contentShape(Rectangle())
                }
                .buttonStyle(RoundPress())
            }
        }
        .padding(.horizontal, 10)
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
        Task {
            do {
                let got = try await Beetle.api.post("/api/chat/forward", ChatActs.forwardBody(handle: handle, cid: cid, codes: codes, to: to, stamp: stamp))
                let sent = got.io("sent") ?? to.count
                let problem = got["failed"].array.first?.so("message")
                Toast.show(ChatActs.forwardSaying(sent: sent, asked: to.count, problem: problem))
                if sent >= to.count { Feel.success() } else { Feel.warn() }
                onDone(true)
            } catch {
                Toast.show(error.saying)
                busy = false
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
            IconBtn(Ph.x, "Cancel", action: onCancel)
            Text("\(count) selected").type(Txt.label).padding(.leading, 6).contentTransition(.numericText())
            Spacer(minLength: 0)
            IconBtn(Ph.copy, "Copy", action: onCopy).disabled(!acts.copy).opacity(acts.copy ? 1 : 0.35)
            if acts.forwards { IconBtn(Ph.arrowBendUpRight, "Forward", action: onForward).disabled(!acts.forward).opacity(acts.forward ? 1 : 0.35) }
            if acts.deletes { IconBtn(Ph.trash, "Delete", tint: Ui.danger, action: onDelete).disabled(!acts.delete).opacity(acts.delete ? 1 : 0.35) }
        }
        .padding(.horizontal, 6).padding(.vertical, 6)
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
