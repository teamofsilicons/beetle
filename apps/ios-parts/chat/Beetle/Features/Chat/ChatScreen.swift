import SwiftUI
import PhotosUI
import QuickLook
import UniformTypeIdentifiers

/// One chat. `sheet` when it is shown over something else (Ask), not as a page of the app.
struct ChatScreen: View {
    var key: String
    var sheet = false
    /// Words to put in the composer as it opens (Ask, with what was selected or said).
    var prefill: String? = nil

    var body: some View {
        ChatPage(m: ChatModel.of(key), sheet: sheet, prefill: prefill).id(key)
    }
}

/// What the thread draws, oldest first: days, messages, sends on their way, work, and who is busy.
private enum ChatItem: Identifiable {
    case day(String, String)
    case divider(String, String)
    case msg(String, Entry, first: Bool, last: Bool, receipt: String?)
    case work(Entry)
    case pending(Outgoing)
    case busy
    case typing([String])

    var id: String {
        switch self {
        case .day(let id, _), .divider(let id, _): return id
        case .msg(let id, _, _, _, _): return id
        case .work(let e): return "w-\(e.id)"
        case .pending(let o): return "o-\(o.nonce)"
        case .busy: return "live"
        case .typing: return "typing"
        }
    }

    private static func sameRun(_ a: Entry, _ b: Entry) -> Bool {
        a.role == b.role && (a.from?.id ?? "") == (b.from?.id ?? "") && When.sameDay(a.at, b.at) && When.minutesApart(a.at, b.at) < 5
    }

    @MainActor
    static func build(_ m: ChatModel) -> [ChatItem] {
        var out: [ChatItem] = []
        let list = m.entries.filter { $0.bubbly || $0.role == "divider" || ($0.role == "silicon" && (!$0.steps.isEmpty || $0.errorText != nil)) }
        let lastMine = list.last { $0.mine && $0.bubbly }?.id
        var prevAt: String?
        var used = Set<String>()
        out.reserveCapacity(list.count + 8)
        for (i, e) in list.enumerated() {
            if prevAt == nil || !When.sameDay(prevAt, e.at) { out.append(.day("day-\(e.id)", When.dayLine(e.at))) }
            prevAt = e.at ?? prevAt
            if e.role == "divider" { out.append(.divider("dv-\(e.id)", e.text.isBlank ? "New session" : e.text)); continue }      // /new-session, say
            if !e.bubbly { out.append(.work(e)); continue }
            let before = i > 0 && list[i - 1].bubbly ? list[i - 1] : nil
            let after = i + 1 < list.count && list[i + 1].bubbly ? list[i + 1] : nil
            var receipt: String?
            if e.id == lastMine {
                switch e.status { case "read": receipt = "Read"; case "delivered": receipt = "Delivered"; case "sent": receipt = "Sent"; default: break }
            }
            // A send keeps its place in the list when Beetle has it: the same row, no longer on its way.
            var id = e.mine ? e.nonce.map { "o-\($0)" } ?? e.id : e.id
            if !used.insert(id).inserted { id = e.id; used.insert(id) }
            out.append(.msg(id, e, first: before.map { !sameRun($0, e) } ?? true, last: after.map { !sameRun(e, $0) } ?? true, receipt: receipt))
        }
        for o in m.outbox where !used.contains("o-\(o.nonce)") { out.append(.pending(o)) }
        if m.live != nil { out.append(.busy) }
        if !m.typing.isEmpty { out.append(.typing(m.typing.map(\.name))) }
        return out
    }
}

private struct ChatViewing: Identifiable {
    let a: Attachment
    var id: String { a.url }
}

private struct ChatPage: View {
    var m: ChatModel
    var sheet: Bool
    var prefill: String?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var on = ChatHandlers()
    @State private var focus = ChatFocus()
    @State private var recorder = ChatRecorder()
    @State private var shown: ChatSheet?
    @State private var sel: Set<String> = []
    @State private var deleting: [String]?
    @State private var viewing: ChatViewing?
    @State private var sharing: ChatShareItem?
    @State private var looking: URL?
    @State private var photos = false
    @State private var photoItems: [PhotosPickerItem] = []
    @State private var files = false
    @State private var camera = false
    @State private var keyboard: CGFloat = 0
    @State private var barHeight: CGFloat = 56
    @State private var column: CGFloat = 0
    @State private var atBottom = true
    /// Where the thread is: its end by default, and wherever "to the end" is asked for (rows not yet drawn included).
    @State private var place = ScrollPosition(edge: .bottom)
    @State private var prefilled = false

    /// The messages and the composer keep to a readable column on a wide window.
    private static let most: CGFloat = 760

    private var features: Features { Beetle.repo.features }

    private var subtitle: String? {
        if m.live != nil { return "Working…" }
        if !m.typing.isEmpty { return "typing…" }
        if m.silicon {
            switch m.state {
            case "running": return "Active"
            case "starting": return "Starting…"
            case "paused": return "Paused"
            case "stopped": return "Stopped"
            case "crashed", "error", "failed": return "Stopped working"
            case nil: return nil
            case let s?: return s.prefix(1).uppercased() + s.dropFirst()
            }
        }
        if m.group, let n = m.info?.members.filter({ !$0.pending && !$0.deleted }).count { return "\(n) people" }
        return nil
    }

    var body: some View {
        let items = ChatItem.build(m)
        let picked = m.entries.filter { sel.contains($0.id) }
        VStack(spacing: 0) {
            if sheet { sheetHeader }
            thread(items)
            if let problem = m.problem, !m.entries.isEmpty {
                Text(verbatim: problem).type(Txt.small.color(Ui.warning))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14).padding(.vertical, 8)
                    .background(Ui.amber.tint)
            }
            Group {
                if !sel.isEmpty && !recorder.recording {
                    ChatSelectBar(
                        count: picked.count, acts: ChatActs.picked(picked, dm: features.dm),
                        onCancel: { withAnimation(.snappy(duration: 0.22)) { sel = [] } },
                        onCopy: {
                            UIPasteboard.general.string = ChatActs.copyAll(picked)
                            Feel.tap()
                            withAnimation(.snappy(duration: 0.22)) { sel = [] }
                        },
                        onForward: { shown = .forward(picked.compactMap(\.code)) },
                        onDelete: { deleting = picked.map(\.id) }
                    )
                    .transition(.opacity)
                } else {
                    ChatComposer(m: m, recorder: recorder, focus: focus, onPlus: plus) { send in
                        let got = recorder.end(keep: send)
                        if let got { m.sendVoice(got.0, durationMs: got.1) }
                    }
                    .transition(.opacity)
                }
            }
            .frame(maxWidth: Self.most)
            .frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { barHeight = $0 }
        }
        .padding(.bottom, keyboard)
        .background {
            Ui.background.ignoresSafeArea()
            ChatKeyboardProbe(dismissPadding: barHeight) { inset, animated in
                guard abs(inset - keyboard) > 0.5 else { return }
                if animated {
                    withAnimation(.interpolatingSpring(mass: 3, stiffness: 1000, damping: 500, initialVelocity: 0)) { keyboard = inset }
                } else {
                    keyboard = inset
                }
            }
            .ignoresSafeArea()
            // Esc on a real keyboard, with nothing being written: the picked messages are let go.
            Button("Cancel") { escape() }.keyboardShortcut(.cancelAction).opacity(0).accessibilityHidden(true)
            Color.clear.sheet(item: $sharing) { ChatShare(items: [$0.url]).presentationDetents([.medium, .large]) }
            Color.clear.fullScreenCover(isPresented: $camera) {
                ChatCamera { url in
                    camera = false
                    if let url { m.attach(file: url) }
                }
                .ignoresSafeArea()
            }
        }
        .fullScreenCover(item: $viewing) { ChatViewer(a: $0.a) }
        .ignoresSafeArea(.all, edges: .bottom)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { if !sheet { bar } }
        .toolbar(sheet ? .hidden : .visible, for: .navigationBar)
        .sheet(item: $shown) { sheetView($0) }
        .confirmationDialog(
            (deleting?.count ?? 0) > 1 ? "Delete \(deleting?.count ?? 0) messages?" : "Delete this message?",
            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                if let ids = deleting { m.remove(ids); Feel.tap() }
                deleting = nil
                withAnimation(.snappy(duration: 0.22)) { sel = [] }
            }
            Button("Cancel", role: .cancel) { deleting = nil }
        } message: {
            Text("For everyone in this chat.")
        }
        .photosPicker(isPresented: $photos, selection: $photoItems, maxSelectionCount: 10, matching: .any(of: [.images, .videos]), preferredItemEncoding: .compatible)
        .fileImporter(isPresented: $files, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            for url in urls.prefix(10) {
                if let file = ChatFiles.copy(url) { m.attach(file: file, name: url.lastPathComponent) } else { Toast.show("That file can’t be read.") }
            }
            focus.focus()
        }
        .quickLookPreview($looking)
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            for item in items {
                Task {
                    if let f = try? await item.loadTransferable(type: ChatPickedFile.self) { m.attach(file: f.url) } else { Toast.show("That one couldn’t be read.") }
                }
            }
            focus.focus()
        }
        .onChange(of: m.offerNotifications, initial: true) { _, offer in
            if offer && shown == nil { shown = .notify }
        }
        .onChange(of: phase) { _, now in
            if now == .active { m.resumed() } else if now == .background { if recorder.recording { recorder.end(keep: false) } }
        }
        .onAppear(perform: appeared)
        .onDisappear {
            recorder.end(keep: false)
            ChatPlayer.shared.stop()
            m.onCommand = nil
            m.stop()
        }
    }

    // ---------- the thread ----------

    private func thread(_ items: [ChatItem]) -> some View {
        // How wide a bubble may be: three quarters of the column, more of a narrow one, never past a readable line.
        let col = min(column, Self.most)
        let wide = max(180, min(520, max(col * 0.75, min(col - 64, 300))))
        let names = ChatNames(stamp: (m.info?.members.count ?? 0) &* 31 &+ Beetle.repo.items.count, of: { [m] id in m.name(id) })
        let siliconWho = m.silicon ? m.who : nil
        let dm = features.dm
        return ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(items) { item in
                        switch item {
                        case .day(_, let text): ChatDayLine(text: text)
                        case .divider(_, let text): ChatDividerLine(text: text)
                        case .msg(_, let e, let first, let last, let receipt):
                            ChatMessageRow(
                                e: e, first: first, last: last, group: m.group, silicon: siliconWho, names: names, receipt: receipt,
                                selecting: !sel.isEmpty, picked: sel.contains(e.id), acts: ChatActs.acts(for: e, dm: dm), wide: wide, on: on
                            )
                            .equatable()
                            .modifier(ChatArrive(at: e.at, on: !e.mine))
                        case .work(let e): ChatWorkLine(e: e)
                        case .pending(let o): ChatPendingRow(o: o, names: names, wide: wide, on: on, retry: { m.retry(o) }, discard: { withAnimation(.snappy(duration: 0.22)) { m.discard(o) } })
                        case .busy: ChatLiveRow(m: m, wide: wide)
                        case .typing(let who): ChatTypingRow(names: who)
                        }
                    }
                    Color.clear.frame(height: 1).id("end")
                }
                .padding(.horizontal, 12).padding(.top, 10).padding(.bottom, 4)
                .frame(maxWidth: Self.most)
                .frame(maxWidth: .infinity)
            }
            .scrollPosition($place)
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .onScrollGeometryChange(for: Bool.self) { g in
                g.contentOffset.y + g.containerSize.height >= g.contentSize.height + g.contentInsets.bottom - 140
            } action: { _, now in
                if now != atBottom { atBottom = now }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { column = $0 }
            // What the carbon sends is always seen.
            .onChange(of: m.outbox.count) { old, new in
                guard new > old else { return }
                DispatchQueue.main.async { withAnimation(.spring(response: 0.36, dampingFraction: 0.86)) { place.scrollTo(edge: .bottom) } }
            }
            // While the newest is in sight it stays in sight: when more arrives (a message, a step, the next
            // words of an answer) and when the thread gets shorter (the keyboard, a reply, the "/" list).
            // Read after the layout, from where the thread was before it changed.
            .onScrollGeometryChange(for: ChatFit.self) { g in
                ChatFit(height: g.containerSize.height, content: g.contentSize.height,
                        gap: g.contentSize.height + g.contentInsets.bottom - g.contentOffset.y - g.containerSize.height)
            } action: { old, new in
                let grew = new.content - old.content
                // Much less to show than before (messages deleted, a shorter history): never left looking past the end.
                if grew < -0.5 && new.gap < -0.5 { DispatchQueue.main.async { place.scrollTo(edge: .bottom) }; return }
                guard old.gap < 140, new.gap > 1 else { return }
                guard grew > 0.5 || new.height < old.height - 1 else { return }
                let smooth = grew > 30 && (m.live?.text.isEmpty ?? true) && old.content > 1
                DispatchQueue.main.async {
                    if smooth {
                        withAnimation(.spring(response: 0.36, dampingFraction: 0.86)) { place.scrollTo(edge: .bottom) }
                    } else {
                        place.scrollTo(edge: .bottom)
                    }
                }
            }
            .overlay { blank(items) }
            .overlay(alignment: .bottomTrailing) {
                if !atBottom && !items.isEmpty {
                    Button {
                        Feel.tick()
                        withAnimation(.spring(response: 0.4, dampingFraction: 0.9)) { place.scrollTo(edge: .bottom) }
                    } label: {
                        PhIcon(Ph.arrowDown, size: 18, tint: Ui.secondary)
                            .frame(width: 38, height: 38)
                            .background(Ui.background, in: Circle())
                            .overlay { Circle().strokeBorder(Ui.border, lineWidth: 1) }
                            .shadow(color: .black.opacity(0.08), radius: 8, y: 2)
                            .contentShape(Circle())
                            .hoverEffect(.lift)
                    }
                    .buttonStyle(RoundPress())
                    .padding(.trailing, 14).padding(.bottom, 10)
                    .transition(.scale(scale: 0.6).combined(with: .opacity))
                    .accessibilityLabel("Newest messages")
                }
            }
            .animation(.snappy(duration: 0.2), value: atBottom)
        }
    }

    @ViewBuilder private func blank(_ items: [ChatItem]) -> some View {
        if m.loading && m.entries.isEmpty && m.outbox.isEmpty {
            Dots(color: Ui.faint)
        } else if let problem = m.problem, m.entries.isEmpty {
            Empty(Ph.warningCircle, "This chat can’t be read right now", problem) { Btn("Try again", look: .secondary) { Task { await m.load() } } }
        } else if items.isEmpty {
            VStack(spacing: 0) {
                Avatar(m.who, size: 72, group: m.group)
                Text(verbatim: m.title).type(Txt.heading).multilineTextAlignment(.center).padding(.top, 12)
                Text(m.silicon ? "Say hello." : "No messages yet.").type(Txt.small).padding(.top, 4)
            }
            .padding(24)
            .accessibilityElement(children: .combine)
        }
    }

    // ---------- the top ----------

    private var who: some View {
        HStack(spacing: 9) {
            Avatar(m.who, size: 32, group: m.group)
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: m.title).type(Txt.label.weight(600)).lineLimit(1)
                if let subtitle {
                    Text(verbatim: subtitle).type(Txt.tiny.color(m.live != nil ? Ui.accent : Ui.textMuted)).lineLimit(1)
                        .contentTransition(.opacity)
                }
            }
            .animation(.easeOut(duration: 0.2), value: subtitle)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel(subtitle.map { "\(m.title), \($0)" } ?? m.title)
    }

    @ToolbarContentBuilder private var bar: some ToolbarContent {
        ToolbarItem(placement: .principal) {
            Button { Beetle.nav.go(.info(m.key)) } label: { who }
                .buttonStyle(.plain)
                .accessibilityHint("Opens info")
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            if m.silicon && m.live != nil {
                Button { m.stopReply() } label: { ChatStopMark() }.accessibilityLabel("Stop the reply")
            }
            Button { call() } label: { PhIcon(Ph.phone, size: 21) }.accessibilityLabel("Call")
        }
    }

    /// Over another page (Ask): its own top, with a way into the whole app.
    private var sheetHeader: some View {
        HStack(spacing: 4) {
            who.padding(.leading, 16)
            Spacer(minLength: 0)
            if m.silicon && m.live != nil { Button { m.stopReply() } label: { ChatStopMark().frame(width: 40, height: 40).contentShape(Rectangle()) }.buttonStyle(RoundPress()).accessibilityLabel("Stop the reply") }
            IconBtn(Ph.arrowsOut, "Open in Beetle") {
                let key = m.key
                dismiss()
                Beetle.nav.openChat(key)
            }
        }
        .padding(.trailing, 8).padding(.top, 14).padding(.bottom, 6)
    }

    // ---------- what happens ----------

    private func appeared() {
        on.act = { act, e in self.act(act, e) }
        on.share = { a in Task { sharing = await ChatShareItem.of(a) } }
        on.open = { a in focus.blur(); viewing = ChatViewing(a: a) }
        on.look = { a in
            Task {
                do { looking = try await ChatFiles.local(a) } catch { Toast.show((error as? ApiError)?.saying ?? "That file can’t be opened right now.") }
            }
        }
        on.pick = { e in
            if sel.contains(e.id) { sel.remove(e.id) } else { sel.insert(e.id) }
        }
        m.onCommand = { cmd, words in run(cmd, words) }
        m.start()
        // What another app shared for this chat: into the composer, to send when the carbon is ready.
        if let s = Sharing.shared.take(m.key) { m.takeShared(s) }
        if !prefilled {
            prefilled = true
            if let prefill, !prefill.isBlank, m.input.isBlank { m.put(prefill) }
            if sheet { focus.focus() }
        }
    }

    private func act(_ act: ChatAct, _ e: Entry) {
        switch act {
        case .reply:
            Feel.tick()
            m.startReply(e)
            focus.focus()
        case .copy:
            // A silicon's words are copied as they read in the bubble, so they read the same pasted anywhere.
            UIPasteboard.general.string = ChatActs.copyable(e)
            Feel.tap()
        case .forward:
            if let code = e.code { shown = .forward([code]) }
        case .edit:
            m.startEdit(e)
            focus.focus()
        case .select:
            focus.blur()
            withAnimation(.snappy(duration: 0.22)) { sel = [e.id] }
        case .info: shown = .info(e)
        case .inspect: shown = .inspect(e)
        case .delete: deleting = [e.id]
        }
    }

    private func escape() {
        if !sel.isEmpty { withAnimation(.snappy(duration: 0.22)) { sel = [] } } else if m.editing != nil { m.endEdit() } else if m.reply != nil { m.cancelReply() }
    }

    private func call() {
        Feel.tap()
        Beetle.calls.place(key: m.key, title: m.title, who: m.who, group: m.group)
    }

    private func mic() {
        Task { if await recorder.begin() { Feel.tap() } }
    }

    private func plus(_ p: ChatPlus) {
        switch p {
        case .photos: photos = true
        case .camera: camera = true
        case .file: files = true
        case .gif: shown = .gifs("")
        case .voice: mic()
        case .model: shown = .models
        }
    }

    private func info() {
        let key = m.key
        if sheet { dismiss() }
        Beetle.nav.go(.info(key))
    }

    private func run(_ cmd: ChatCommand, _ words: String) {
        switch cmd.name {
        case "new-session": m.fresh()
        case "call": call()
        case "stop": m.stopReply()
        case "model":
            if m.models().names.contains(words) { m.model = words; Toast.show("Replies use \(words) now.") } else { shown = .models }
        case "gif": shown = .gifs(words)
        case "emoji": shown = .emoji
        case "attach": files = true
        case "voice": mic()
        case "settings", "info": info()
        case "share": shown = .share
        default: break
        }
    }

    @ViewBuilder private func sheetView(_ s: ChatSheet) -> some View {
        switch s {
        case .gifs(let q):
            ChatGifSheet(start: q) { g in shown = nil; m.sendGif(g) }
        case .emoji:
            ScrollView { VStack(spacing: 0) { ChatEmojiSheet { m.insertText($0) } }.padding(.top, 22).padding(.bottom, 12) }
                .presentationDetents([.medium, .large])
                .presentationDragIndicator(.visible)
                .presentationBackground(Ui.background)
                .presentationCornerRadius(28)
        case .models:
            SheetBody { ChatModelsSheet(m: m) { shown = nil } }
        case .forward(let codes):
            ChatForwardSheet(handle: m.handle, cid: m.silicon ? nil : m.cid, codes: codes) { sent in
                shown = nil
                if sent { withAnimation(.snappy(duration: 0.22)) { sel = [] } }
            }
        case .info(let e):
            SheetBody { ChatInfoSheet(e: e, from: e.role == "silicon" ? m.title : (e.from?.label).flatMap { $0.isBlank ? nil : $0 } ?? "Someone") }
        case .inspect(let e):
            ChatInspectSheet(base: m.base, e: e)
        case .share:
            SheetBody { ChatShareSiliconSheet(handle: m.handle ?? "", name: m.title) }
        case .notify:
            SheetBody {
                AskSheet(icon: Ph.bellRinging, title: "Get notified?", text: "When silicons or carbons message or call you, even with Beetle closed.", yes: "Notify me", fill: true) {
                    m.offerNotifications = false
                    Beetle.prefs.notifyAsked = true
                    shown = nil
                    Task { _ = await Beetle.notifier.ask() }
                } onNo: {
                    m.offerNotifications = false
                    Beetle.prefs.notifyAsked = true
                    shown = nil
                }
            }
            .onDisappear { if m.offerNotifications { m.offerNotifications = false; Beetle.prefs.notifyAsked = true } }
        }
    }
}

/// A message that came this very moment rises into place; everything else is simply there.
private struct ChatArrive: ViewModifier {
    var at: String?
    var on: Bool
    @State private var shown = false
    @State private var fresh: Bool?

    func body(content: Content) -> some View {
        let isFresh = fresh ?? false
        content
            .opacity(shown || !isFresh ? 1 : 0)
            .offset(y: shown || !isFresh ? 0 : 14)
            .scaleEffect(shown || !isFresh ? 1 : 0.94, anchor: .bottomLeading)
            .onAppear {
                guard fresh == nil else { return }
                let f = on && (When.parse(at).map { abs(Date().timeIntervalSince($0)) < 2.5 } ?? false)
                fresh = f
                if f { withAnimation(.spring(response: 0.36, dampingFraction: 0.76)) { shown = true } } else { shown = true }
            }
    }
}

/// Stop: a small filled square (the icon font has no filled one).
private struct ChatStopMark: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 3.5, style: .continuous).fill(Ui.danger).frame(width: 14, height: 14).frame(width: 22, height: 22)
    }
}

/// How much room the thread has, and how far its end is from sight.
private struct ChatFit: Equatable {
    var height: CGFloat
    var content: CGFloat
    var gap: CGFloat
}

// ---------- the keyboard ----------

/// Where the keyboard is, every frame it moves: also while it is dragged down with the thread, so
/// the composer rides on it like the system's own.
private struct ChatKeyboardProbe: UIViewRepresentable {
    /// How far above the keyboard a drag already starts taking it down: the composer's height.
    var dismissPadding: CGFloat
    var onChange: (CGFloat, Bool) -> Void

    func makeUIView(context: Context) -> Probe {
        let v = Probe()
        v.onChange = onChange
        v.dismissPadding = dismissPadding
        return v
    }

    func updateUIView(_ v: Probe, context: Context) {
        v.onChange = onChange
        if v.dismissPadding != dismissPadding { v.dismissPadding = dismissPadding; v.pad() }
    }

    final class Probe: UIView {
        var onChange: ((CGFloat, Bool) -> Void)?
        var dismissPadding: CGFloat = 0
        private let marker = UIView()
        private var last: CGFloat = -1

        override init(frame: CGRect) {
            super.init(frame: frame)
            isUserInteractionEnabled = false
            backgroundColor = .clear
            marker.isHidden = true
            marker.translatesAutoresizingMaskIntoConstraints = false
            addSubview(marker)
            keyboardLayoutGuide.usesBottomSafeArea = false
            NSLayoutConstraint.activate([
                marker.topAnchor.constraint(equalTo: keyboardLayoutGuide.topAnchor),
                marker.leadingAnchor.constraint(equalTo: leadingAnchor),
                marker.widthAnchor.constraint(equalToConstant: 1),
                marker.heightAnchor.constraint(equalToConstant: 1),
            ])
        }

        required init?(coder: NSCoder) { fatalError("init(coder:) has not been implemented") }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            pad()
            setNeedsLayout()
        }

        func pad() {
            var r: UIResponder? = next
            while let x = r {
                if let vc = x as? UIViewController { vc.view.keyboardLayoutGuide.keyboardDismissPadding = dismissPadding; break }
                r = x.next
            }
            keyboardLayoutGuide.keyboardDismissPadding = dismissPadding
        }

        override func safeAreaInsetsDidChange() {
            super.safeAreaInsetsDidChange()
            setNeedsLayout()
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            guard let window else { return }
            // Under the composer: the keyboard where it is up, else the room the home bar needs.
            let floor = window.safeAreaInsets.bottom
            let below = window.bounds.maxY - convert(CGPoint(x: 0, y: bounds.maxY), to: window).y
            let over = bounds.maxY - keyboardLayoutGuide.layoutFrame.minY
            let inset = max(over, max(0, floor - below))
            guard abs(inset - last) > 0.5 else { return }
            last = inset
            let animated = UIView.inheritedAnimationDuration > 0
            let report = onChange
            if animated { report?(inset, true) } else { report?(inset, false) }
        }
    }
}
