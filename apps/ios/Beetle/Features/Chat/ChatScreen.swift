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
    /// In a window of its own (iPad): its other pages open in the main one.
    var window = false

    var body: some View {
        ChatPage(m: ChatModel.of(key), sheet: sheet, window: window, prefill: prefill).id(key)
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
    /// The silicon can't think: said where "Thinking…" would be.
    case stuck(Blocked)
    case typing([String])

    var id: String {
        switch self {
        case .day(let id, _), .divider(let id, _): return id
        case .msg(let id, _, _, _, _): return id
        case .work(let e): return "w-\(e.id)"
        case .pending(let o): return "o-\(o.nonce)"
        case .busy: return "live"
        case .stuck: return "stuck"
        case .typing: return "typing"
        }
    }

    private static func sameRun(_ a: Entry, _ b: Entry) -> Bool {
        a.role == b.role && (a.from?.id ?? "") == (b.from?.id ?? "") && When.sameDay(a.at, b.at) && When.minutesApart(a.at, b.at) < 5
    }

    /// A message's row. A send keeps its place in the list when Beetle has it: the same row, no longer on its way.
    static func rowId(_ e: Entry) -> String { e.mine ? e.nonce.map { "o-\($0)" } ?? e.id : e.id }

    @MainActor
    static func build(_ m: ChatModel) -> [ChatItem] {
        var out: [ChatItem] = []
        let quiet = m.standard.hides("activity")
        // A silicon that can't think says so in one line: the turns that failed for it are not each drawn too.
        let over = m.silicon ? ChatStuck.over(m.entries, sending: m.outbox.contains { !$0.failed }, blocked: m.blocked, live: m.live != nil) : nil
        let list = m.entries.filter { e in
            if let over, over.contains(e.id) { return false }
            return e.bubbly || e.role == "divider" || (e.role == "silicon" && (!e.steps.isEmpty && !quiet || e.errorText != nil))
        }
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
            var id = rowId(e)
            if !used.insert(id).inserted { id = e.id; used.insert(id) }
            out.append(.msg(id, e, first: before.map { !sameRun($0, e) } ?? true, last: after.map { !sameRun(e, $0) } ?? true, receipt: receipt))
        }
        for o in m.outbox where !used.contains("o-\(o.nonce)") { out.append(.pending(o)) }
        if m.live != nil { out.append(.busy) } else if over != nil, let b = m.blocked { out.append(.stuck(b)) }
        let typers = m.typing.shown(silicon: m.silicon, working: m.live != nil)
        if !typers.isEmpty { out.append(.typing(typers)) }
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
    var window: Bool
    var prefill: String?

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var phase
    @State private var mark = ChatPageMark()
    @State private var on = ChatHandlers()
    @State private var focus = ChatFocus()
    /// The composer had the keyboard when a message was lifted off the thread.
    @State private var refocus = false
    @State private var opened = false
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
    @State private var camera: CameraFor?
    @State private var drawing = false
    @State private var keyboard: CGFloat = 0
    @State private var barHeight: CGFloat = 56
    @State private var atBottom = true
    @State private var nearTop = false
    @State private var positioned = false
    /// Asked to show the thread's end (rows not yet drawn included): each change of it takes the thread there.
    @State private var jump = ChatJump()
    /// The thread's scroll view as UIKit has it, used only before iOS 18 (see ChatFollow).
    @State private var probe = ChatProbe()
    @State private var prefilled = false
    /// The message just gone to, for the moment it stands out.
    @State private var flash: String?

    /// The messages and the composer keep to a readable column on a wide window.
    private static let most: CGFloat = 760
    /// A silicon's sidebar beside them.
    private static let column: CGFloat = 320
    @Environment(\.verticalSizeClass) private var tall

    private var features: Features { Beetle.repo.features }

    /// At work, for this chat or anywhere else.
    private var doing: Doing? { m.silicon ? AtWork.shared.doing(m.handle, m.state) : nil }

    private var subtitle: String? {
        if m.live != nil { return "Working…" }
        if !m.typing.isEmpty { return "typing…" }
        if m.silicon {
            switch m.state {
            case "running": return doing?.say ?? "Active"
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
            StandardBanners(s: m.standard, run: does)
            HStack(spacing: 0) {
                messages(items, picked: picked)
                if !m.standard.columns.isEmpty { StandardColumn(s: m.standard, run: does).frame(width: Self.column).transition(.move(edge: .trailing)) }
            }
            .animation(.snappy(duration: 0.25), value: m.standard.columns.isEmpty)
        }
        // A silicon's sidebar stands beside the messages where both have room; else it is a sheet.
        .onGeometryChange(for: Bool.self) { $0.size.width >= Self.column + 480 } action: { m.standard.room($0 && tall == .regular && !sheet) }
        .padding(.bottom, keyboard)
        .environment(\.chatTheme, m.standard.theme)
        .tint(m.standard.theme.tint)
        .background {
            (m.standard.theme.bg ?? Ui.background).ignoresSafeArea()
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
            // (A shortcut inside a menu that was never opened is not heard.)
            if features.search { Button("Search") { page(.search(m.key)) }.keyboardShortcut("f").opacity(0).accessibilityHidden(true) }
            Color.clear.sheet(item: $sharing) { ChatShare(items: [$0.url]).presentationDetents([.medium, .large]) }
            Color.clear.fullScreenCover(item: $camera) { what in
                ChatCamera(video: what == .video) { url in
                    camera = nil
                    if let url { m.attach(file: url) }
                }
                .ignoresSafeArea()
            }
            Color.clear.fullScreenCover(isPresented: $drawing) {
                ChatSketch { url in
                    drawing = false
                    if let url { m.attach(file: url) }
                }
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
        .photosPicker(isPresented: $photos, selection: $photoItems, maxSelectionCount: 100, matching: .any(of: [.images, .videos]), preferredItemEncoding: .compatible)
        .fileImporter(isPresented: $files, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            guard case .success(let urls) = result else { return }
            for url in urls {
                if let file = ChatFiles.copy(url) { m.attach(file: file, name: url.lastPathComponent) } else { Toast.show("That file can’t be read.") }
            }
            focus.focus()
        }
        .quickLookPreview($looking)
        .onChange(of: photoItems) { _, items in
            guard !items.isEmpty else { return }
            photoItems = []
            take(items)
        }
        .onChange(of: m.offerNotifications, initial: true) { _, offer in
            if offer && shown == nil { shown = .notify }
        }
        .onChange(of: phase) { _, now in
            if now == .active { m.resumed(mark) } else if now == .background { m.hid(mark) }
        }
        .animation(.snappy(duration: 0.25), value: m.asked)
        .animation(.snappy(duration: 0.25), value: m.pins.isEmpty)
        .onChange(of: m.goal, initial: true) { _, goal in
            guard let goal else { return }
            m.goal = nil
            Task { await go(to: goal) }
        }
        .task(id: "\(m.entries.first?.id ?? "")|\(m.entries.last?.id ?? "")|\(m.pins.first?.id ?? "")") { m.nameMentions() }
        .task(id: m.key) { await Beetle.calls.askVideo(m.key) }
        .onChange(of: m.standard.now, initial: true) { _, now in dress(now) }
        // Removed from Beetle, here or on another device: its page goes.
        .onChange(of: m.gone) { _, gone in
            guard gone else { return }
            focus.blur()
            if sheet || window { dismiss() } else { Beetle.nav.close(.chat(m.key)) }
        }
        .onAppear(perform: appeared)
        .onDisappear {
            finishRecording(.save)
            ChatPlayer.shared.stop()
            m.stop(mark)
            if !m.visible { m.onCommand = nil }
        }
    }

    private func messages(_ items: [ChatItem], picked: [Entry]) -> some View {
        VStack(spacing: 0) {
            if features.pins, !m.pins.isEmpty {
                ChatPinsBar(pins: m.pins, names: { m.name($0) }, goTo: { m.goal = ChatGoal(id: $0.id, entry: $0) }, all: { shown = nil; page(.pins(m.key)) }, unpin: { m.pin($0, false) })
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
            GeometryReader { room in thread(items, room: room.size) }
            if m.disconnected || m.needsRefresh {
                Button { Task { await m.load(looking: true) } } label: {
                    Label("Connection unstable. There may be newer messages.", systemImage: "wifi.exclamationmark")
                        .type(Txt.tiny.color(Ui.warning)).padding(.horizontal, 14).padding(.vertical, 6)
                        .frame(maxWidth: .infinity).background(Ui.amber.tint)
                }
                .accessibilityHint("Check for new messages")
            } else if let problem = m.problem, !m.entries.isEmpty {
                Text(verbatim: problem).type(Txt.small.color(Ui.warning))
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, 14).padding(.vertical, 8)
                    .background(Ui.amber.tint)
            }
            if m.asked && sel.isEmpty && !recorder.recording {
                ChatAskedBar(name: m.title, busy: m.answering, onRemove: { m.removeChat() }, onKeep: { m.keepChat() })
                    .frame(maxWidth: Self.most)
                    .transition(.opacity.combined(with: .move(edge: .bottom)))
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
                    ChatComposer(m: m, recorder: recorder, focus: focus, onPlus: plus, onPhotos: take, onRecorded: finishRecording, onAction: { press($0) })
                    .transition(.opacity)
                }
            }
            .frame(maxWidth: Self.most)
            .frame(maxWidth: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { barHeight = $0 }
        }
        .takesDrops { m.attach(file: $0); focus.focus() }
    }

    // ---------- the thread ----------

    private func thread(_ items: [ChatItem], room: CGSize) -> some View {
        // How wide a bubble may be: three quarters of the column, more of a narrow one, never past a readable line.
        let col = min(room.width, Self.most)
        let wide = max(180, min(520, max(col * 0.75, min(col - 64, 300))))
        let names = ChatNames(stamp: ((m.info?.members.count ?? 0) &* 31 &+ Beetle.repo.items.count) &* 31 &+ Mentions.shared.stamp, of: { [m] id in m.name(id) })
        let siliconWho = m.silicon ? m.who : nil
        let dm = features.dm, pins = features.pins
        return ScrollViewReader { proxy in
            ScrollView {
                // Rows are made as they come near: a long chat has mixed heights, from a single emoji to several
                // screens of text, so how tall the part not reached yet is, is a guess until then.
                LazyVStack(spacing: 0) {
                    // More of the chat before this: fetched when the reader gets here.
                    if m.hasOlder { ChatOlderMark(m: m) }
                    ForEach(items) { item in
                        switch item {
                        case .day(_, let text): ChatDayLine(text: text)
                        case .divider(_, let text): ChatDividerLine(text: text)
                        case .msg(_, let e, let first, let last, let receipt):
                            ChatMessageRow(
                                e: e, first: first, last: last, group: m.group, silicon: siliconWho, names: names, receipt: receipt,
                                selecting: !sel.isEmpty, picked: sel.contains(e.id), acts: ChatActs.acts(for: e, dm: dm, pins: pins), wide: wide, on: on
                            )
                            .equatable()
                            .modifier(ChatFlash(on: flash == e.id))
                            .modifier(ChatArrive(at: e.at, on: !e.mine))
                        case .work(let e): ChatWorkLine(e: e)
                        case .pending(let o): ChatPendingRow(o: o, m: m, names: names, wide: wide, on: on, retry: { m.retry(o) }, discard: { withAnimation(.snappy(duration: 0.22)) { m.discard(o) } })
                        case .busy: ChatLiveRow(m: m, wide: wide)
                        case .stuck(let b): ChatStuckRow(blocked: b).transition(.opacity)
                        case .typing(let who): ChatTypingRow(names: who)
                        }
                    }
                    Color.clear.frame(height: 5).id("end")
                }
                .padding(.horizontal, 12).padding(.top, 10)
                .frame(maxWidth: Self.most)
                // iOS 17 has only one anchor for both alignment and resizing. Align short
                // threads here so new content can't pull a reader back to the bottom.
                .frame(maxWidth: .infinity, minHeight: ChatProbe.needed ? room.height : nil, alignment: .bottom)
                .modifier(ChatProbed(probe: probe))
                // Where each message is, for holding one down, is measured on this column.
                .background { ChatHoldGround(holds: on.holds) }
                .coordinateSpace(.named(ChatHolds.space))
            }
            .scrollDismissesKeyboard(.interactively)
            // While the newest is in sight it stays in sight, and `jump` takes the thread to its end.
            .modifier(ChatFollow(probe: probe, atBottom: $atBottom, nearTop: $nearTop, jump: jump, calm: { [m] in m.live?.text.isEmpty ?? true },
                                 toEnd: { proxy.scrollTo("end", anchor: .bottom) }, toRow: { proxy.scrollTo($0, anchor: .center) }))
            // Include the composer's safe area after the first layout, even for a cached page.
            .onChange(of: items.isEmpty, initial: true) { _, empty in
                guard !empty, !positioned else { return }
                positioned = true
                DispatchQueue.main.async { jump.go() }
            }
            // Near its top, with more of the chat before it: the page before is fetched, and the
            // next one if that still leaves the top near.
            .task(id: ChatOlderAsk(near: nearTop && m.hasOlder, from: m.older, again: m.olderTry)) {
                guard nearTop, m.hasOlder else { return }
                // (A thread being laid out for the first time passes its top on the way to its end.)
                try? await Task.sleep(nanoseconds: 200_000_000)
                if !Task.isCancelled, nearTop { await m.loadOlder() }
            }
            // What the carbon sends is always seen.
            .onChange(of: m.outbox.count) { old, new in
                guard new > old else { return }
                DispatchQueue.main.async { jump.go(ChatJump.glide) }
            }
            .overlay { blank(items) }
            .contentShape(Rectangle())
            .simultaneousGesture(TapGesture().onEnded { focus.blur() })
            .overlay(alignment: .bottomTrailing) {
                if !atBottom && !items.isEmpty {
                    Button {
                        Feel.tick()
                        jump.go(.spring(response: 0.4, dampingFraction: 0.9))
                    } label: {
                        PhIcon(Ph.arrowDown, size: 18, tint: Ui.secondary)
                            .frame(width: 40, height: 40)
                            .background(Ui.background, in: ChatBox.shape)
                            .overlay { ChatBox.shape.strokeBorder(Ui.border, lineWidth: 1) }
                            .shadow(color: .black.opacity(0.08), radius: 8, y: 2)
                            .contentShape(ChatBox.shape)
                            .hoverEffect(.lift)
                    }
                    .buttonStyle(.plain)
                    .padding(.trailing, 14).padding(.bottom, 10)
                    .transition(.scale(scale: 0.6).combined(with: .opacity))
                    .accessibilityLabel("Newest messages")
                }
            }
            .animation(.snappy(duration: 0.2), value: atBottom)
            .overlay(alignment: .top) {
                if m.reaching {
                    Text("Finding it…").type(Txt.small.color(Ui.secondary)).padding(.horizontal, 14).padding(.vertical, 8)
                        .background(Ui.background, in: Shapes.avatar).overlay { Shapes.avatar.strokeBorder(Ui.border, lineWidth: 1) }
                        .padding(.top, 10).transition(.opacity)
                }
            }
            .animation(.snappy(duration: 0.2), value: m.reaching)
        }
    }

    /// Goes to one message: read back to when it is further up than what is held, and shown on its
    /// own when that is too far.
    private func go(to goal: ChatGoal) async {
        focus.blur()
        for _ in 0..<30 where !positioned { try? await Task.sleep(nanoseconds: 50_000_000) }
        guard await m.reach(goal.id), let e = m.entries.first(where: { $0.id == goal.id }) else {
            if let e = goal.entry { shown = .found(e) } else { Toast.show("That message is no longer here.") }
            return
        }
        try? await Task.sleep(nanoseconds: 120_000_000)       // its row is laid out first
        jump.go(to: ChatItem.rowId(e))
        flash = e.id
        try? await Task.sleep(nanoseconds: 1_700_000_000)
        if flash == e.id { flash = nil }
    }

    /// One of the chat's own pages, over the app when this chat is in a sheet.
    private func page(_ s: Screen) {
        if sheet { let key = m.key; dismiss(); Beetle.nav.openChat(key) }
        if window { Beetle.nav.openChat(m.key); Windows.front() }
        Beetle.nav.go(s)
    }

    @ViewBuilder private func blank(_ items: [ChatItem]) -> some View {
        if m.loading && m.entries.isEmpty && m.outbox.isEmpty {
            Dots(color: Ui.faint)
        } else if let problem = m.problem, m.entries.isEmpty {
            Empty(Ph.warningCircle, "This chat can’t be read right now", problem) { Btn("Try again", look: .secondary) { Task { await m.load(looking: true) } } }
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
            if !m.standard.hides("avatar") { Avatar(m.who, size: 32, group: m.group) }
            VStack(alignment: .leading, spacing: 0) {
                Text(verbatim: m.title).type(Txt.label.weight(600)).lineLimit(1)
                if let subtitle, !m.standard.hides("status") {
                    HStack(spacing: 5) {
                        if m.live != nil || m.typing.isEmpty && doing != nil { WorkingDot(size: 7) }
                        Text(verbatim: subtitle).type(Txt.tiny.color(m.live != nil ? Ui.accent : Ui.textMuted)).lineLimit(1)
                    }
                    // At once: while it faded, the bar showed the new dot over the old words.
                    .transaction { $0.animation = nil }
                }
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityLabel(subtitle.map { "\(m.title), \($0)" } ?? m.title)
    }

    @ToolbarContentBuilder private var bar: some ToolbarContent {
        ToolbarItem(placement: .principal) {
            Button { page(.info(m.key)) } label: { who }
                .buttonStyle(.plain)
                .accessibilityHint("Opens info")
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            if m.silicon && m.live != nil {
                Button { m.stopReply() } label: { ChatStopMark() }.accessibilityLabel("Stop the reply")
            }
            if Access.shared.offers("ring"), !m.standard.hides("call") {
                if Beetle.calls.videoChats.contains(m.key) { Button { call(video: true) } label: { PhIcon(Ph.videoCamera, size: 22) }.accessibilityLabel("Video call") }
                Button { call() } label: { PhIcon(Ph.phone, size: 21) }.accessibilityLabel("Call")
            }
            let models = m.silicon && !m.guest && m.models().names.count > 1 && !m.standard.hides("model")
            let added = m.standard.buttons("header")
            // On a phone the bar has room for one of a silicon's own beside the chat's.
            if !added.isEmpty { StandardButtons(list: added, fits: UIDevice.current.userInterfaceIdiom == .pad ? 4 : 1, size: 34) { press($0) } }
            if features.search || features.shared || !m.pins.isEmpty || models {
                Menu {
                    if features.search {
                        Button { page(.search(m.key)) } label: { Label { Text("Search") } icon: { ChatGlyph.image(Ph.magnifyingGlass) } }
                    }
                    if features.shared { Button { page(.shared(m.key)) } label: { Label { Text("Shared files") } icon: { ChatGlyph.image(Ph.images) } } }
                    if !m.pins.isEmpty { Button { page(.pins(m.key)) } label: { Label { Text("Pinned messages") } icon: { ChatGlyph.image(Ph.pushPin) } } }
                    // (The name at the top opens it too, whatever a silicon hid: that is the way back.)
                    Divider()
                    if let item = Beetle.repo.item(m.key), !item.request {
                        Button { Feel.tap(); Beetle.repo.mute(m.key, !item.muted) } label: { Label { Text(item.muted ? "Unmute" : "Mute") } icon: { ChatGlyph.image(item.muted ? Ph.bell : Ph.bellSlash) } }
                    }
                    if !m.standard.hides("settings") { Button { page(.info(m.key)) } label: { Label { Text("Chat info") } icon: { ChatGlyph.image(Ph.info) } } }
                    if models {
                        Divider()
                        Button { shown = .models } label: { Label { Text("Model: \(m.model ?? m.models().def ?? "default")") } icon: { ChatGlyph.image(Ph.brain) } }
                    }
                } label: { PhIcon(Ph.dotsThree, size: 23) }
                .accessibilityLabel("More")
            }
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
            // A file that came through Beetle opens in the sheet, where Beetle previews it; one
            // still on this phone (not sent yet) is looked at as before.
            if let what = OpenWhat.media(a, base: Beetle.api.base) {
                focus.blur()
                OpenSheet.show(what)
                return
            }
            Task {
                do { looking = try await ChatFiles.local(a) } catch { Toast.show((error as? ApiError)?.saying ?? "That file can’t be opened right now.") }
            }
        }
        on.react = { e, r in m.react(e, r) }
        on.goTo = { id in m.goal = ChatGoal(id: id) }
        // Opened (not come back to from a page that was over it): from the newest page.
        if !opened { opened = true; m.opened() }
        // A message is lifted off the thread: the keyboard goes, and comes back when the message does.
        on.lift = { up in
            if up { refocus = focus.focused; focus.blur() } else if refocus { refocus = false; focus.focus() }
        }
        on.pick = { e in
            if sel.contains(e.id) { sel.remove(e.id) } else { sel.insert(e.id) }
        }
        m.onCommand = { cmd, words in run(cmd, words) }
        mark.behind = phase == .background
        m.start(mark)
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
        case .pin, .unpin:
            Feel.tap()
            m.pin(e, act == .pin)
        case .select:
            focus.blur()
            withAnimation(.snappy(duration: 0.22)) { sel = [e.id] }
        case .info: shown = .info(e)
        case .inspect: shown = .inspect(e)
        case .delete: deleting = [e.id]
        case .reactions:
            focus.blur()
            shown = .reactions(e.id)
        case .react:
            focus.blur()
            shown = .react(e)
        case .edits:
            focus.blur()
            shown = .edits(e)
        }
    }

    // ---------- what a silicon added ----------

    /// What of its interface is drawn outside this page: a message's menu, and the lifted message.
    private func dress(_ now: Standard) {
        on.theme = m.standard.theme
        on.extra = m.standard.buttons("message").map { ChatActItem(id: "iface-\($0.id)", title: $0.label, icon: Ph.named($0.icon) ?? Ph.squaresFour, iface: $0.id) }
        on.iface = { id, e in if let a = m.standard.now.actions.first(where: { $0.id == id }) { press(a, on: e) } }
        // A panel that is gone closes; so does one that stands beside the messages now.
        if case .panel(let id) = shown, now.panel(id) == nil || m.standard.columns.contains(where: { $0.id == id }) { shown = nil }
    }

    private func press(_ a: StandardAction, on e: Entry? = nil) {
        if let id = a.opens { does(.opens(id)) } else if let words = a.sends { does(.sends(words)) } else {
            m.standard.tell(m.standard.now.tapped(a, message: e?.id), from: "action/\(a.id)")
        }
    }

    private func does(_ what: StandardDoes) {
        switch what {
        case .opens(let id):
            // (One that stands beside the messages is open already.)
            guard m.standard.now.panel(id) != nil, !m.standard.columns.contains(where: { $0.id == id }) else { return }
            focus.blur()
            shown = .panel(id)
        case .sends(let words): m.say(words)
        case .link(let u): Open.link(u)
        case .closes: if case .panel = shown { shown = nil }
        }
    }

    private func escape() {
        if !sel.isEmpty { withAnimation(.snappy(duration: 0.22)) { sel = [] } } else if m.editing != nil { m.endEdit() } else if m.reply != nil { m.cancelReply() }
    }

    private func call(video: Bool = false) {
        Feel.tap()
        Access.shared.with("ring") { Beetle.calls.place(key: m.key, title: m.title, who: m.who, group: m.group, video: video) }
    }

    enum CameraFor: String, Identifiable { case photo, video; var id: String { rawValue } }

    private func finishRecording(_ action: VoiceAction) {
        if let (file, ms) = recorder.end(keep: action != .discard) { m.voice(file, durationMs: ms, send: action == .send) }
    }

    private func mic() {
        Task {
            _ = await recorder.begin(m.key, interrupted: { finishRecording(.save) })
        }
    }

    /// Pictures and videos from the library, in the order they were picked.
    private func take(_ items: [PhotosPickerItem]) {
        Task {
            for item in items {
                if let f = try? await item.loadTransferable(type: ChatPickedFile.self) { m.attach(file: f.url) } else { Toast.show("That one couldn’t be read.") }
            }
        }
        focus.focus()
    }

    private func plus(_ p: ChatPlus) {
        switch p {
        case .photos: photos = true
        case .camera, .video: Task { if await ChatCameraAccess.ok(video: p == .video) { camera = p == .video ? .video : .photo } }
        case .file: files = true
        case .briefcase: briefcase()
        case .gif: shown = .gifs("")
        case .draw: drawing = true
        case .sticker: shown = .stickers
        case .voice: mic()
        case .model: shown = .models
        }
    }

    /// "Attach from Briefcase": Briefcase comes up to choose from, and the file's link goes into the message.
    private func briefcase() {
        focus.blur()
        Access.shared.with("briefcase") {
            OpenSheet.show(.browse(pick: true)) { link, _ in
                m.insertLink(link)
                focus.focus()
            }
        }
    }

    private func info() {
        let key = m.key
        if sheet { dismiss() }
        if window { Windows.front() }
        Beetle.nav.go(.info(key))
    }

    private func run(_ cmd: ChatCommand, _ words: String) {
        switch cmd.name {
        case "new-session": shown = .fresh
        case "sticker": shown = .stickers
        case "call": call()
        case "stop": m.stopReply()
        case "model":
            if m.models().names.contains(words) { m.model = words; Toast.show("Replies use \(words) now.") } else { shown = .models }
        case "gif": shown = .gifs(words)
        case "emoji": shown = .emoji
        case "attach": files = true
        case "briefcase": briefcase()
        case "voice": mic()
        case "settings", "info": info()
        case "share": shown = .share
        default: break
        }
    }

    @ViewBuilder private func sheetView(_ s: ChatSheet) -> some View {
        switch s {
        case .panel(let id):
            StandardSheet(id: id, s: m.standard, run: does).presentationDetents([.medium, .large])
        case .gifs(let q): ChatAddPicker(m: m, start: .gif, words: q) { shown = nil }
        case .stickers: ChatAddPicker(m: m, start: .sticker) { shown = nil }
        case .fresh:
            SheetBody {
                AskSheet(icon: Ph.notePencil, title: "Start fresh?", text: "\(m.title) starts over with a clear head. The messages stay here.", yes: "Start fresh", onYes: { shown = nil; m.fresh() }, onNo: { shown = nil })
            }
        case .emoji: ChatAddPicker(m: m, start: .emoji) { shown = nil }
        case .react(let e):
            // A pick gives it, beside any given before, and closes.
            ChatEmojiPicker { emoji, image in
                shown = nil
                m.react(e, ChatReact(emoji: emoji, image: image))
            }
        case .reactions(let id):
            SheetBody {
                ChatReactionsSheet(reactions: m.entries.first { $0.id == id }?.reactions ?? []) { r in
                    shown = nil
                    if let e = m.entries.first(where: { $0.id == id }) { m.react(e, ChatReact(emoji: r.emoji, remove: true)) }
                }
            }
        case .edits(let e):
            SheetBody { ChatEditsSheet(base: m.base, e: m.entries.first { $0.id == e.id } ?? e) }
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
        case .found(let e):
            SheetBody { ChatFoundSheet(e: e, m: m) }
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
    @State private var fresh = false

    func body(content: Content) -> some View {
        content
            .opacity(shown || !fresh ? 1 : 0)
            .offset(y: shown || !fresh ? 0 : 14)
            .scaleEffect(shown || !fresh ? 1 : 0.94, anchor: .bottomLeading)
            .onAppear {
                guard on, !fresh, let date = When.parse(at), abs(Date().timeIntervalSince(date)) < 2.5 else { return }
                fresh = true
                withAnimation(.spring(response: 0.36, dampingFraction: 0.76)) { shown = true }
            }
    }
}

/// What asking for the page before depends on: asked again when any of it changes.
private struct ChatOlderAsk: Hashable {
    var near: Bool
    var from: String?
    var again: Int
}

/// At the thread's top while there is more of the chat before it: quiet dots while that is fetched.
private struct ChatOlderMark: View {
    var m: ChatModel

    var body: some View {
        ZStack {
            if m.loadingOlder { Dots(color: Ui.faint, dot: 4).accessibilityLabel("Loading earlier messages") }
        }
        .frame(maxWidth: .infinity).frame(height: 28)
    }
}

/// Stop: a small filled square (the icon font has no filled one).
private struct ChatStopMark: View {
    var body: some View {
        RoundedRectangle(cornerRadius: 3.5, style: .continuous).fill(Ui.danger).frame(width: 14, height: 14).frame(width: 22, height: 22)
    }
}

/// How much room the thread has, and how far its end is from sight.
struct ChatFit: Equatable {
    var height: CGFloat
    var content: CGFloat
    var gap: CGFloat

    /// Near enough to the end to count as looking at the newest.
    static let near: CGFloat = 140
    /// Near enough to the top for the messages before to be fetched: before the reader gets there.
    static let far: CGFloat = 1600
    /// Skip a long animated trip through history.
    static let glide: CGFloat = 2400

    /// What a change in how the thread fits asks for: nothing (nil), or its end again, at once or eased.
    /// While the newest is in sight it stays in sight: when more arrives (a message, a step, the next
    /// words of an answer) and when the thread gets shorter (the keyboard, a reply, the "/" list).
    /// `calm`: no answer is being written out right now.
    static func move(from old: ChatFit, to new: ChatFit, calm: Bool) -> ChatMove? {
        let grew = new.content - old.content
        // Much less to show than before (messages deleted, a shorter history), or more room (the keyboard
        // went): never left looking past the end.
        if new.gap < -0.5 && (grew < -0.5 || new.height > old.height) { return .jump }
        // The newest button has a generous threshold. Following needs the actual bottom:
        // a reader who just started scrolling up mustn't get pulled back by a streaming reply.
        guard old.gap <= 1, new.gap > 1 else { return nil }
        guard grew > 0.5 || new.height < old.height - 1 else { return nil }
        return grew > 30 && calm && old.content > 1 ? .glide : .jump
    }

    /// How far the thread's end is below what is seen: nothing at the end.
    static func gap(content: CGFloat, offset: CGFloat, room: CGFloat, top: CGFloat) -> CGFloat {
        content - offset - room - top
    }

    /// `containerSize` is the room left between the insets (the bar the thread runs under at the
    /// top), and the offset counts from the scroll view's own top, so the top inset comes off too:
    /// without it the end read as an inset away, and little more than a line's growth as not there.
    @available(iOS 18.0, *)
    static func gap(_ g: ScrollGeometry) -> CGFloat {
        gap(content: g.contentSize.height, offset: g.contentOffset.y, room: g.containerSize.height, top: g.contentInsets.top)
    }
}

// Only a reader scrolling away cancels following. A second layout during a glide, a
// reconnect or an older-page insert can temporarily put the end well outside the viewport.
struct ChatFollowing {
    var enabled = true

    // Cached messages can briefly report the top before the first bottom alignment.
    // A scrollable page needs a reader moving back through history, even during a reflow.
    func wantsOlder(_ fit: ChatFit) -> Bool {
        guard fit.height > 0, fit.content > 0 else { return false }
        if fit.content <= fit.height + 1 { return true }
        return !enabled && fit.gap > 1 && fit.content - fit.height - fit.gap < ChatFit.far
    }

    mutating func move(from old: ChatFit, to new: ChatFit, reading: Bool, calm: Bool) -> ChatMove? {
        if new.gap <= 1 { enabled = true }
        if reading {
            enabled = new.gap <= 1
            return nil
        }
        guard enabled else { return nil }
        if old.gap > 1 && new.gap > 1 && (old.content != new.content || old.height != new.height) { return .jump }
        return ChatFit.move(from: old, to: new, calm: calm)
    }
}

enum ChatMove {
    case jump, glide
    var animation: Animation? { self == .glide ? ChatJump.glide : nil }
}

/// A request to show the thread's end: `n` counts them, `animation` is how to get there (nil: at once).
struct ChatJump: Equatable {
    var n = 0
    var animation: Animation?
    /// A row to go to, instead of the end.
    var to: String?
    static let glide = Animation.spring(response: 0.36, dampingFraction: 0.86)
    mutating func go(_ animation: Animation? = nil) { self = ChatJump(n: n &+ 1, animation: animation) }
    mutating func go(to row: String) { self = ChatJump(n: n &+ 1, animation: Self.glide, to: row) }
}

/// The thread's scroll view as UIKit has it, for iOS 17: there SwiftUI neither tells a view of its
/// scrolling nor takes it to its end dependably. Watches where the thread is and takes it to its end,
/// with the same sums the scroll view does itself from iOS 18 (ChatFollowScroll).
@MainActor @Observable
final class ChatProbe {
    /// The newest is in sight.
    private(set) var atBottom = true
    /// The thread's top is not far above what is in sight.
    private(set) var nearTop = false
    /// No answer is being written out right now.
    @ObservationIgnored var calm: () -> Bool = { true }
    @ObservationIgnored private weak var scroll: UIScrollView?
    @ObservationIgnored private var watching: [NSKeyValueObservation] = []
    @ObservationIgnored private var follow = ChatFollowing()
    @ObservationIgnored private var fit = ChatFit(height: 0, content: 0, gap: 0)

    /// iOS 18 on needs none of this.
    static var needed: Bool {
        if #available(iOS 18.0, *) { return OldOS.pretend }
        return true
    }

    func watch(_ s: UIScrollView) {
        guard s !== scroll else { return }
        scroll = s
        let look: () -> Void = { [weak self] in MainActor.assumeIsolated { self?.look() } }
        watching = [
            s.observe(\.contentOffset) { _, _ in look() },
            s.observe(\.contentSize) { _, _ in look() },
            s.observe(\.bounds) { _, _ in look() },
        ]
        self.look()
    }

    private func look() {
        guard let s = scroll, s.bounds.height > 0 else { return }
        let new = ChatFit(height: s.bounds.height - s.adjustedContentInset.top - s.adjustedContentInset.bottom, content: s.contentSize.height,
                          gap: s.contentSize.height + s.adjustedContentInset.bottom - s.contentOffset.y - s.bounds.height)
        let old = fit
        guard new != old else { return }
        fit = new
        let near = new.gap <= ChatFit.near
        if near != atBottom { atBottom = near }
        let move = follow.move(from: old, to: new, reading: s.isDragging || s.isDecelerating, calm: calm())
        let top = follow.wantsOlder(new)
        if top != nearTop { nearTop = top }
        guard old.height > 0, let move else { return }
        DispatchQueue.main.async { [weak self] in
            guard let self, follow.enabled, scroll?.isDragging == false else { return }
            end(animated: move == .glide)
        }
    }

    /// The thread is taken to one of its messages: it no longer follows its end.
    func leave() { follow.enabled = false }

    /// To the thread's end. A thread shorter than its room is there already.
    func end(animated: Bool) {
        guard let s = scroll else { return }
        follow.enabled = true
        let y = max(-s.adjustedContentInset.top, s.contentSize.height + s.adjustedContentInset.bottom - s.bounds.height)
        guard abs(fit.gap) > 0.5, abs(y - s.contentOffset.y) > 0.5 else { return }
        s.setContentOffset(CGPoint(x: s.contentOffset.x, y: y), animated: animated && fit.gap <= ChatFit.glide)
    }
}

/// On the thread's content: finds the scroll view it is in, where that is needed.
private struct ChatProbed: ViewModifier {
    let probe: ChatProbe
    func body(content: Content) -> some View {
        if ChatProbe.needed {
            content.background { ChatScrollFinder { probe.watch($0) } }
        } else {
            content
        }
    }
}

private struct ChatScrollFinder: UIViewRepresentable {
    var found: (UIScrollView) -> Void
    func makeUIView(context: Context) -> Finder {
        let v = Finder()
        v.found = found
        v.isUserInteractionEnabled = false
        return v
    }
    func updateUIView(_ v: Finder, context: Context) { v.found = found }

    final class Finder: UIView {
        var found: ((UIScrollView) -> Void)?
        override func didMoveToWindow() {
            super.didMoveToWindow()
            guard window != nil else { return }
            var up = superview
            while let v = up {
                if let s = v as? UIScrollView { found?(s); return }
                up = v.superview
            }
        }
    }
}

/// On the thread's scroll view: says whether the newest is in sight, keeps it in sight while it is,
/// and goes to the end when asked. iOS 18 on, from the scroll view's own geometry; before it, through
/// the probe.
private struct ChatFollow: ViewModifier {
    let probe: ChatProbe
    @Binding var atBottom: Bool
    @Binding var nearTop: Bool
    var jump: ChatJump
    var calm: () -> Bool
    /// To the thread's last row, at once.
    var toEnd: () -> Void
    /// To one of its rows.
    var toRow: (String) -> Void

    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), !ChatProbe.needed {
            content.modifier(ChatFollowScroll(atBottom: $atBottom, nearTop: $nearTop, jump: jump, calm: calm, toEnd: toEnd, toRow: toRow))
        } else {
            content
                .onAppear { probe.calm = calm }
                .onChange(of: probe.atBottom) { _, now in if now != atBottom { atBottom = now } }
                .onChange(of: probe.nearTop, initial: true) { _, now in if now != nearTop { nearTop = now } }
                .onChange(of: jump) { _, j in
                    if let row = j.to { probe.leave(); withAnimation(j.animation) { toRow(row) } } else { probe.end(animated: j.animation != nil) }
                }
        }
    }
}

@available(iOS 18.0, *)
private struct ChatFollowScroll: ViewModifier {
    @Binding var atBottom: Bool
    @Binding var nearTop: Bool
    var jump: ChatJump
    var calm: () -> Bool
    var toEnd: () -> Void
    var toRow: (String) -> Void
    /// How far its end is from sight, as last told.
    @State private var gap = ChatGap()

    func body(content: Content) -> some View {
        content
            .defaultScrollAnchor(.bottom, for: .initialOffset)
            .defaultScrollAnchor(.bottom, for: .alignment)
            .onScrollPhaseChange { _, phase in
                gap.reading = phase == .interacting || phase == .decelerating
                if gap.reading && gap.now > 1 { gap.follow.enabled = false }
            }
            // Read after the layout, from where the thread was before it changed.
            .onScrollGeometryChange(for: ChatFit.self) { g in
                ChatFit(height: g.containerSize.height, content: g.contentSize.height, gap: ChatFit.gap(g))
            } action: { old, new in
                gap.now = new.gap
                let move = gap.follow.move(from: old, to: new, reading: gap.reading, calm: calm())
                let near = new.gap <= ChatFit.near
                let top = gap.follow.wantsOlder(new)
                if near != atBottom { atBottom = near }
                if top != nearTop { nearTop = top }
                guard let move else { return }
                DispatchQueue.main.async {
                    if gap.follow.enabled && !gap.reading { end(move.animation) }
                }
            }
            .onChange(of: jump) { _, j in
                guard let row = j.to else { end(j.animation, told: true); return }
                gap.follow.enabled = false
                withAnimation(j.animation) { toRow(row) }
            }
    }

    /// `told`: the carbon asked for it (the arrow, a send), rather than the thread following its own end.
    private func end(_ animation: Animation?, told: Bool = false) {
        if told { gap.follow.enabled = true }
        if let animation, gap.now <= ChatFit.glide {
            withAnimation(animation) { toEnd() }
        } else {
            toEnd()
        }
    }
}

/// Kept without the view being drawn again each time it changes.
private final class ChatGap {
    var now: CGFloat = 0
    var reading = false
    var follow = ChatFollowing()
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
